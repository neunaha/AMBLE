import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  createRegistry,
  type ProjectRegistry,
  type RegisteredProject,
} from "../src/core/registry/registry.js";

describe("project registry", () => {
  let testHome: string;
  let registry: ProjectRegistry;

  beforeEach(() => {
    testHome = mkdtempSync(join(tmpdir(), "amble-registry-"));
    registry = createRegistry(testHome);
  });

  afterEach(() => {
    rmSync(testHome, { recursive: true, force: true });
  });

  // --- Registration ---

  it("registers a new project", () => {
    registry.register("my-app", "/path/to/my-app");
    const projects = registry.list();
    expect(projects).toHaveLength(1);
    expect(projects[0]?.name).toBe("my-app");
    expect(projects[0]?.path).toBe("/path/to/my-app");
  });

  it("persists to disk", () => {
    registry.register("my-app", "/path/to/my-app");
    const filePath = join(testHome, ".amble", "projects.json");
    expect(existsSync(filePath)).toBe(true);

    const data = JSON.parse(readFileSync(filePath, "utf-8"));
    expect(data.projects).toHaveLength(1);
  });

  it("registers multiple projects", () => {
    registry.register("app-one", "/path/one");
    registry.register("app-two", "/path/two");
    registry.register("app-three", "/path/three");
    expect(registry.list()).toHaveLength(3);
  });

  it("includes created timestamp", () => {
    registry.register("my-app", "/path/to/my-app");
    const project = registry.get("my-app");
    expect(project?.created).toBeDefined();
    expect(typeof project?.created).toBe("string");
  });

  // --- Lookup ---

  it("gets project by name", () => {
    registry.register("my-app", "/path/to/my-app");
    const project = registry.get("my-app");
    expect(project).toBeDefined();
    expect(project?.name).toBe("my-app");
  });

  it("returns undefined for unknown project", () => {
    expect(registry.get("nonexistent")).toBeUndefined();
  });

  // --- Duplicate handling ---

  it("rejects duplicate project name", () => {
    registry.register("my-app", "/path/one");
    expect(() => registry.register("my-app", "/path/two")).toThrow("already exists");
  });

  it("allows same path with different names", () => {
    registry.register("name-one", "/same/path");
    registry.register("name-two", "/same/path");
    expect(registry.list()).toHaveLength(2);
  });

  // --- Removal ---

  it("removes a project by name", () => {
    registry.register("my-app", "/path/to/my-app");
    registry.remove("my-app");
    expect(registry.list()).toHaveLength(0);
    expect(registry.get("my-app")).toBeUndefined();
  });

  it("removing nonexistent project does not throw", () => {
    expect(() => registry.remove("nonexistent")).not.toThrow();
  });

  // --- Empty state ---

  it("list returns empty array when no projects", () => {
    expect(registry.list()).toHaveLength(0);
  });

  it("creates .amble directory if it doesn't exist", () => {
    registry.register("test", "/path");
    expect(existsSync(join(testHome, ".amble"))).toBe(true);
  });

  // --- Persistence across instances ---

  it("new registry instance reads existing projects", () => {
    registry.register("my-app", "/path/to/my-app");

    const registry2 = createRegistry(testHome);
    const projects = registry2.list();
    expect(projects).toHaveLength(1);
    expect(projects[0]?.name).toBe("my-app");
  });

  // --- Name validation ---

  it("rejects empty project name", () => {
    expect(() => registry.register("", "/path")).toThrow();
  });

  it("rejects project name with special characters", () => {
    expect(() => registry.register("my app!", "/path")).toThrow();
  });

  it("accepts hyphenated names", () => {
    registry.register("my-cool-app", "/path");
    expect(registry.get("my-cool-app")).toBeDefined();
  });

  it("accepts names with numbers", () => {
    registry.register("app2", "/path");
    expect(registry.get("app2")).toBeDefined();
  });

  // --- Rename ---

  it("renames a project", () => {
    registry.register("old-name", "/path/to/app");
    registry.rename("old-name", "new-name");
    expect(registry.get("old-name")).toBeUndefined();
    expect(registry.get("new-name")).toBeDefined();
    expect(registry.get("new-name")?.path).toBe("/path/to/app");
  });

  it("rename preserves created timestamp", () => {
    registry.register("original", "/path");
    const created = registry.get("original")?.created;
    registry.rename("original", "renamed");
    expect(registry.get("renamed")?.created).toBe(created);
  });

  it("rename throws for nonexistent source", () => {
    expect(() => registry.rename("nonexistent", "new-name")).toThrow("not found");
  });

  it("rename throws if target name already exists", () => {
    registry.register("project-a", "/path-a");
    registry.register("project-b", "/path-b");
    expect(() => registry.rename("project-a", "project-b")).toThrow("already exists");
  });

  it("rename validates new name format", () => {
    registry.register("valid-name", "/path");
    expect(() => registry.rename("valid-name", "INVALID NAME!")).toThrow();
  });

  // --- Update path ---

  it("updates project path", () => {
    registry.register("my-app", "/old/path");
    registry.updatePath("my-app", "/new/path");
    expect(registry.get("my-app")?.path).toBe("/new/path");
  });

  it("updatePath throws for nonexistent project", () => {
    expect(() => registry.updatePath("nonexistent", "/path")).toThrow("not found");
  });
});
