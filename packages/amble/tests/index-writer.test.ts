import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { writeIndex, readIndex } from "../src/storage/index-writer.js";

describe("index-writer", () => {
  let testDir: string;
  let specsDir: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "amble-index-test-"));
    specsDir = join(testDir, "specs");
    mkdirSync(specsDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  describe("writeIndex + readIndex", () => {
    it("writes and reads back the feature list", () => {
      writeIndex(specsDir, ["auth-login", "payment-checkout"]);
      const features = readIndex(specsDir);
      expect(features).toContain("auth-login");
      expect(features).toContain("payment-checkout");
      expect(features).toHaveLength(2);
    });

    it("writes empty feature list", () => {
      writeIndex(specsDir, []);
      const features = readIndex(specsDir);
      expect(features).toHaveLength(0);
    });

    it("overwrites existing index", () => {
      writeIndex(specsDir, ["auth-login", "payment-checkout"]);
      writeIndex(specsDir, ["orders"]);
      const features = readIndex(specsDir);
      expect(features).toHaveLength(1);
      expect(features).toContain("orders");
      expect(features).not.toContain("auth-login");
    });

    it("preserves feature names exactly", () => {
      const names = ["auth-login", "payment-stripe-checkout", "orders-v2"];
      writeIndex(specsDir, names);
      const result = readIndex(specsDir);
      for (const name of names) {
        expect(result).toContain(name);
      }
    });

    it("creates specs/.amble/ directory if missing", () => {
      const { existsSync } = require("node:fs") as typeof import("node:fs");
      expect(existsSync(join(specsDir, ".amble"))).toBe(false);
      writeIndex(specsDir, ["feat-a"]);
      expect(existsSync(join(specsDir, ".amble", "index.json"))).toBe(true);
    });
  });

  describe("index.json schema", () => {
    it("written file has schema_version: 1", () => {
      const { readFileSync } = require("node:fs") as typeof import("node:fs");
      writeIndex(specsDir, ["auth-login"]);
      const raw = JSON.parse(readFileSync(join(specsDir, ".amble", "index.json"), "utf-8")) as Record<string, unknown>;
      expect(raw["schema_version"]).toBe(1);
    });

    it("written file has updatedAt ISO string", () => {
      const { readFileSync } = require("node:fs") as typeof import("node:fs");
      writeIndex(specsDir, ["auth-login"]);
      const raw = JSON.parse(readFileSync(join(specsDir, ".amble", "index.json"), "utf-8")) as Record<string, unknown>;
      expect(typeof raw["updatedAt"]).toBe("string");
      expect(new Date(raw["updatedAt"] as string).getFullYear()).toBeGreaterThan(2020);
    });

    it("written file has features array", () => {
      const { readFileSync } = require("node:fs") as typeof import("node:fs");
      writeIndex(specsDir, ["auth-login", "payments"]);
      const raw = JSON.parse(readFileSync(join(specsDir, ".amble", "index.json"), "utf-8")) as Record<string, unknown>;
      expect(Array.isArray(raw["features"])).toBe(true);
      expect(raw["features"]).toHaveLength(2);
    });
  });

  describe("readIndex", () => {
    it("returns empty array when no index.json exists", () => {
      const result = readIndex(specsDir);
      expect(result).toHaveLength(0);
    });

    it("returns empty array when specs dir does not exist", () => {
      const result = readIndex(join(testDir, "nonexistent"));
      expect(result).toHaveLength(0);
    });
  });
});
