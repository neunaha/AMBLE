/**
 * Project Registry — tracks AMBLE projects at ~/.amble/projects.json
 * Each project has: name, path, created timestamp
 */

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export interface RegisteredProject {
  readonly name: string;
  readonly path: string;
  readonly created: string;
}

interface RegistryData {
  projects: RegisteredProject[];
}

export interface ProjectRegistry {
  register(name: string, path: string): void;
  remove(name: string): void;
  rename(oldName: string, newName: string): void;
  updatePath(name: string, newPath: string): void;
  get(name: string): RegisteredProject | undefined;
  list(): readonly RegisteredProject[];
}

const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

export function createRegistry(homeDir: string): ProjectRegistry {
  const ambleDir = join(homeDir, ".amble");
  const filePath = join(ambleDir, "projects.json");

  function load(): RegistryData {
    if (!existsSync(filePath)) {
      return { projects: [] };
    }
    try {
      const raw = readFileSync(filePath, "utf-8");
      const data = JSON.parse(raw) as RegistryData;
      return { projects: Array.isArray(data.projects) ? data.projects : [] };
    } catch {
      return { projects: [] };
    }
  }

  function save(data: RegistryData): void {
    mkdirSync(ambleDir, { recursive: true });
    writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
  }

  return {
    register(name: string, path: string): void {
      if (!name || !NAME_PATTERN.test(name)) {
        throw new Error(
          `Invalid project name "${name}". Use lowercase letters, numbers, and hyphens (e.g., my-app).`,
        );
      }

      const data = load();
      const existing = data.projects.find((p) => p.name === name);
      if (existing) {
        throw new Error(
          `Project "${name}" already exists at ${existing.path}. Choose a different name.`,
        );
      }

      data.projects.push({
        name,
        path,
        created: new Date().toISOString(),
      });
      save(data);
    },

    remove(name: string): void {
      const data = load();
      data.projects = data.projects.filter((p) => p.name !== name);
      save(data);
    },

    rename(oldName: string, newName: string): void {
      if (!newName || !NAME_PATTERN.test(newName)) {
        throw new Error(
          `Invalid project name "${newName}". Use lowercase letters, numbers, and hyphens.`,
        );
      }

      const data = load();
      const project = data.projects.find((p) => p.name === oldName);
      if (!project) {
        throw new Error(`Project "${oldName}" not found.`);
      }

      const conflict = data.projects.find((p) => p.name === newName);
      if (conflict) {
        throw new Error(`Project "${newName}" already exists.`);
      }

      data.projects = data.projects.map((p) =>
        p.name === oldName ? { ...p, name: newName } : p,
      );
      save(data);
    },

    updatePath(name: string, newPath: string): void {
      const data = load();
      const project = data.projects.find((p) => p.name === name);
      if (!project) {
        throw new Error(`Project "${name}" not found.`);
      }

      data.projects = data.projects.map((p) =>
        p.name === name ? { ...p, path: newPath } : p,
      );
      save(data);
    },

    get(name: string): RegisteredProject | undefined {
      return load().projects.find((p) => p.name === name);
    },

    list(): readonly RegisteredProject[] {
      return load().projects;
    },
  };
}
