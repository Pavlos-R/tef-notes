// lib/photos.js: the key a note's photos are kept under.
import { describe, expect, test } from "bun:test";
const lib = require("../pb_hooks/lib/photos.js");

describe("keyOf", () => {
  test("the id in a note's path, none for the agent's files", () => {
    expect(lib.keyOf("notes/abc123.md")).toBe("abc123");
    expect(lib.keyOf("abc123.md")).toBe("abc123");
    expect(lib.keyOf("agent/memory.md")).toBe("");
  });
});

describe("photosOf", () => {
  test("finds by the path's key, and asks nothing for a path with none", () => {
    const asked = [];
    const app = { findRecordsByFilter: (c, f, s, l, o, params) => { asked.push([c, f, params]); return ["photo"]; } };
    expect(lib.photosOf(app, "notes/abc123.md")).toEqual(["photo"]);
    expect(asked).toEqual([["attachments", "note = {:note}", { note: "abc123" }]]);
    expect(lib.photosOf(app, "agent/memory.md")).toEqual([]);
    expect(asked).toHaveLength(1);
  });
});
