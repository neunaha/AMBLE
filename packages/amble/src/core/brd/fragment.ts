import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { BRDFragmentSchema, type BRDFragment } from "./schema.js";

export function writeFragment(brdDir: string, fragment: BRDFragment): void {
  BRDFragmentSchema.parse(fragment);
  const ambleDir = join(brdDir, ".amble");
  mkdirSync(ambleDir, { recursive: true });
  writeFileSync(
    join(ambleDir, "fragment.json"),
    JSON.stringify(fragment, null, 2),
    "utf-8",
  );
}

export function readFragment(brdDir: string): BRDFragment {
  const fragmentPath = join(brdDir, ".amble", "fragment.json");
  const raw = readFileSync(fragmentPath, "utf-8");
  return BRDFragmentSchema.parse(JSON.parse(raw));
}

interface BRDIndexEntry {
  name: string;
  document_id: string;
  status: string;
  is_primary: boolean;
  created_at: string;
}

interface BRDIndex {
  schema_version: 1;
  amble_version: string;
  brds: BRDIndexEntry[];
  updated_at: string;
}

export function registerBRDInIndex(
  projectRoot: string,
  brdName: string,
  isPrimary: boolean,
): void {
  const brdAmbleDir = join(projectRoot, "brd", ".amble");
  mkdirSync(brdAmbleDir, { recursive: true });
  const indexPath = join(brdAmbleDir, "index.json");

  let index: BRDIndex;
  if (existsSync(indexPath)) {
    const raw = JSON.parse(readFileSync(indexPath, "utf-8")) as BRDIndex;
    index = raw;
    index.brds = index.brds.filter((b) => b.name !== brdName);
  } else {
    index = {
      schema_version: 1,
      amble_version: "0.5.0",
      brds: [],
      updated_at: new Date().toISOString(),
    };
  }

  const fragmentPath = join(
    projectRoot,
    "brd",
    brdName,
    ".amble",
    "fragment.json",
  );
  let document_id = `BRD-${brdName.toUpperCase().replace(/[^A-Z0-9]/g, "-")}-001`;
  let status = "draft";
  if (existsSync(fragmentPath)) {
    try {
      const frag = JSON.parse(readFileSync(fragmentPath, "utf-8")) as {
        document?: { document_id?: string; status?: string };
      };
      document_id = frag.document?.document_id ?? document_id;
      status = frag.document?.status ?? status;
    } catch {
      // use defaults
    }
  }

  index.brds.push({
    name: brdName,
    document_id,
    status,
    is_primary: isPrimary,
    created_at: new Date().toISOString(),
  });
  index.updated_at = new Date().toISOString();

  writeFileSync(indexPath, JSON.stringify(index, null, 2), "utf-8");
}
