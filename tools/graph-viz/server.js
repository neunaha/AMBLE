'use strict';
const http = require('http');
const fs = require('fs');
const fsp = require('fs').promises;
const path = require('path');
const { execFile } = require('child_process');
const os = require('os');

const PORT = 7700;
const INDEX_HTML = path.join(__dirname, 'index.html');
const PROJECTS_FILE = path.join(os.homedir(), '.amble', 'projects.json');
const DIST_DIR = path.resolve(__dirname, '../../packages/amble/dist');

// ── In-memory cache ────────────────────────────────────────────────────────
// Keyed by project name. Invalidated when any fragment.json is newer than cachedAt.
const graphCache = new Map(); // name → { graph, cachedAt }

function isCacheValid(cached, latestMtime) {
  return cached && cached.cachedAt >= latestMtime;
}

// ── Helpers ────────────────────────────────────────────────────────────────

function sendJson(res, data, status = 200) {
  const body = JSON.stringify(data);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.writeHead(status);
  res.end(body);
}

function parseUrl(raw) {
  try {
    const u = new URL(raw, 'http://localhost');
    return { pathname: u.pathname, params: u.searchParams };
  } catch (_) {
    const [pathname, qs = ''] = raw.split('?');
    return { pathname, params: new URLSearchParams(qs) };
  }
}

// ── Projects ───────────────────────────────────────────────────────────────

function readProjects() {
  try {
    return JSON.parse(fs.readFileSync(PROJECTS_FILE, 'utf8')).projects || [];
  } catch (_) { return []; }
}

function getProject(name) {
  const all = readProjects();
  return name ? (all.find(p => p.name === name) || null) : (all[0] || null);
}

// ── Fragment Walker (async) ────────────────────────────────────────────────

async function walkForFragments(dir, results = []) {
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); }
  catch (_) { return results; }
  const subs = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) subs.push(walkForFragments(full, results));
    else if (e.name === 'fragment.json') results.push(full);
  }
  await Promise.all(subs);
  return results;
}

async function findFeatureFile(dir) {
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); }
  catch (_) { return null; }
  for (const e of entries) {
    if (e.isFile() && e.name.endsWith('.feature')) return path.join(dir, e.name);
  }
  return null;
}

// ── Graph Builder (async, specText stripped from main payload) ──────────────

async function buildGraph(projectPath) {
  const specsDir = path.join(projectPath, 'specs');
  const fragmentPaths = await walkForFragments(specsDir);

  // Parallel reads of all fragments + their mtimes
  const reads = await Promise.all(fragmentPaths.map(async fp => {
    try {
      const [raw, stat] = await Promise.all([
        fsp.readFile(fp, 'utf8'),
        fsp.stat(fp),
      ]);
      return { fp, raw, mtime: stat.mtimeMs };
    } catch (_) { return null; }
  }));

  const nodesMap = new Map();
  const edgesMap = new Map();
  const features = [];
  // Map featureName → specText for the /api/graph/spec endpoint
  const specTexts = new Map();
  let latestMtime = 0;

  for (const entry of reads) {
    if (!entry) continue;
    const { fp, raw, mtime } = entry;
    if (mtime > latestMtime) latestMtime = mtime;

    let frag;
    try { frag = JSON.parse(raw); }
    catch (err) {
      console.warn(`[graph-viz] Skipping malformed fragment: ${fp} — ${err.message}`);
      continue;
    }

    const featureDir = path.dirname(path.dirname(fp));

    // Load spec text (kept server-side only; served on-demand via /api/graph/spec)
    let specText = '';
    const featureFile = await findFeatureFile(featureDir);
    if (featureFile) {
      try { specText = await fsp.readFile(featureFile, 'utf8'); } catch (_) {}
    }

    const fragNodes = frag.nodes || [];
    const featureNode = fragNodes.find(n => n.type === 'feature');
    if (featureNode && specText) specTexts.set(frag.feature, specText);

    for (const node of fragNodes) {
      if (!nodesMap.has(node.id)) {
        // Do NOT embed specText in the graph payload — served on-demand
        nodesMap.set(node.id, { ...node });
      }
    }
    for (const edge of (frag.edges || [])) {
      if (!edgesMap.has(edge.id)) edgesMap.set(edge.id, edge);
    }
    for (const edge of (frag.cross_refs || [])) {
      if (!edgesMap.has(edge.id)) edgesMap.set(edge.id, edge);
    }

    const allTags = new Set();
    for (const n of fragNodes) for (const t of (n.tags || [])) allTags.add(t);

    let lastGenerated = null;
    try { lastGenerated = new Date(mtime).toISOString(); } catch (_) {}

    features.push({
      name: frag.feature,
      featureId: featureNode ? featureNode.id : null,
      displayName: featureNode ? featureNode.name : frag.feature,
      scenarioCount: fragNodes.filter(n => n.type === 'scenario').length,
      entityCount: fragNodes.filter(n => n.type === 'entity').length,
      constraintCount: fragNodes.filter(n => n.type === 'constraint').length,
      tags: [...allTags].sort(),
      lastGenerated,
      hasFragment: true,
      nodeIds: fragNodes.map(n => n.id),
      hasSpec: !!specText,
    });
  }

  features.sort((a, b) => a.displayName.localeCompare(b.displayName));

  return {
    graph: {
      nodes: [...nodesMap.values()],
      edges: [...edgesMap.values()],
      features,
      nodeCount: nodesMap.size,
      edgeCount: edgesMap.size,
      featureCount: features.length,
      lastRebuilt: latestMtime ? new Date(latestMtime).toISOString() : new Date().toISOString(),
    },
    specTexts,
    latestMtime,
  };
}

// ── Cached graph loader ────────────────────────────────────────────────────

async function getCachedGraph(projectName, projectPath) {
  const cached = graphCache.get(projectName);

  // Quick mtime check: stat all fragment files to find the latest
  const specsDir = path.join(projectPath, 'specs');
  const fragmentPaths = await walkForFragments(specsDir);
  let latestMtime = 0;
  await Promise.all(fragmentPaths.map(async fp => {
    try {
      const s = await fsp.stat(fp);
      if (s.mtimeMs > latestMtime) latestMtime = s.mtimeMs;
    } catch (_) {}
  }));

  if (isCacheValid(cached, latestMtime)) {
    return cached;
  }

  // Cache miss or stale — rebuild
  const built = await buildGraph(projectPath);
  const entry = { ...built, cachedAt: latestMtime };
  graphCache.set(projectName, entry);
  return entry;
}

// ── Impact (in-process BFS, reuses cached graph) ───────────────────────────

function computeImpact(graph, nodeId) {
  const nodeMap = new Map(graph.nodes.map(n => [n.id, n]));
  if (!nodeMap.has(nodeId)) throw new Error(`Node '${nodeId}' not found`);

  const inEdges = new Map();
  for (const e of graph.edges) {
    if (!inEdges.has(e.target)) inEdges.set(e.target, []);
    inEdges.get(e.target).push(e);
  }

  const visited = new Set([nodeId]);
  const queue = [nodeId];
  const predEdge = new Map();

  let i = 0;
  while (i < queue.length) {
    const cur = queue[i++];
    for (const edge of (inEdges.get(cur) || [])) {
      if (!visited.has(edge.source)) {
        visited.add(edge.source);
        predEdge.set(edge.source, edge);
        queue.push(edge.source);
      }
    }
  }

  const affected = [...visited].filter(id => id !== nodeId)
    .map(id => nodeMap.get(id)).filter(Boolean);

  const paths = affected.map(aff => {
    const p = [];
    let cur = aff.id;
    while (cur !== nodeId && predEdge.has(cur)) {
      const e = predEdge.get(cur);
      p.push(e);
      cur = e.target;
    }
    return p.reverse();
  }).filter(p => p.length > 0);

  return { rootNodeId: nodeId, affected, paths };
}

// ── HTTP Server ────────────────────────────────────────────────────────────

http.createServer(async (req, res) => {
  const { pathname, params } = parseUrl(req.url);

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.writeHead(204);
    return res.end();
  }

  if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
    fs.readFile(INDEX_HTML, (err, data) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(data);
    });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/projects') {
    return sendJson(res, { projects: readProjects() });
  }

  // Main graph endpoint — returns structure only (no specText embedded)
  if (req.method === 'GET' && pathname === '/api/graph') {
    const proj = getProject(params.get('project'));
    if (!proj) return sendJson(res, { error: 'Project not found', nodes: [], edges: [], features: [] }, 404);
    try {
      const cached = await getCachedGraph(proj.name, proj.path);
      const payload = { ...cached.graph, project: proj.name };
      return sendJson(res, payload);
    } catch (err) {
      console.error('[graph-viz] buildGraph:', err.message);
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // On-demand spec text for a single feature — called only when user selects a feature node
  if (req.method === 'GET' && pathname === '/api/graph/spec') {
    const proj = getProject(params.get('project'));
    const featureName = params.get('feature');
    if (!proj) return sendJson(res, { error: 'Project not found' }, 404);
    if (!featureName) return sendJson(res, { error: 'feature is required' }, 400);
    try {
      const cached = await getCachedGraph(proj.name, proj.path);
      const text = cached.specTexts.get(featureName) || '';
      return sendJson(res, { feature: featureName, specText: text });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // Impact analysis — reuses cached graph, no re-read
  if (req.method === 'GET' && pathname === '/api/impact') {
    const proj = getProject(params.get('project'));
    const nodeId = params.get('nodeId');
    if (!proj) return sendJson(res, { error: 'Project not found' }, 404);
    if (!nodeId) return sendJson(res, { error: 'nodeId is required' }, 400);
    try {
      const cached = await getCachedGraph(proj.name, proj.path);
      return sendJson(res, computeImpact(cached.graph, nodeId));
    } catch (err) {
      return sendJson(res, { error: err.message }, 400);
    }
  }

  if (req.method === 'GET' && pathname === '/api/contradictions') {
    if (!fs.existsSync(DIST_DIR)) {
      return sendJson(res, { error: 'Run npx tsc in packages/amble first', code: 'NO_DIST' }, 501);
    }
    return sendJson(res, { contradictions: [] });
  }

  if (req.method === 'POST' && pathname === '/api/rebuild') {
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
      const proj = getProject(params.get('project'));
      if (!proj) return sendJson(res, { error: 'Project not found' }, 404);
      const cliPath = path.join(DIST_DIR, 'cli', 'index.js');
      if (!fs.existsSync(cliPath)) {
        return sendJson(res, { error: 'Run npx tsc in packages/amble first', code: 'NO_DIST' }, 501);
      }
      execFile('node', [cliPath, 'graph', 'rebuild', '--dir', proj.path], { timeout: 60000 },
        (err, stdout, stderr) => {
          if (err) return sendJson(res, { error: err.message, stderr }, 500);
          // Bust the cache so next /api/graph reflects the rebuild
          graphCache.delete(proj.name);
          sendJson(res, { success: true, stdout });
        });
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');

}).listen(PORT, () => {
  console.log(`\n  AMBLE Graph Visualizer  →  http://localhost:${PORT}\n`);
  console.log(`  Graph cache: enabled (mtime-based invalidation)`);
  console.log(`  Spec text: served on-demand via /api/graph/spec\n`);
});
