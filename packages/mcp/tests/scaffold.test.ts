import { describe, it, expect } from "vitest";
import { VERSION } from "../src/index.js";

describe("mcp scaffold", () => {
  it("exports version", () => {
    expect(VERSION).toBe("0.1.0");
  });
});
