import { describe, expect, it } from "bun:test";
import { activeLens, contextFilter, inheritTags, inLens, lensAllowedTags, lensColumns, lensAccent, lensFilter, lensOf, lensProblem, lensTag, tagAllowedInLens, type Lens } from "../src/lens";

const work: Lens = { rec: "w", name: "Work", tags: ["work", "Clients"], exclude: [], accent: null, theme: null };

describe("lensOf", () => {
  it("reads a record, cleaning its tags", () => {
    expect(lensOf({ id: "a", name: " Work ", tags: ["work", "#Work", " ", 3, "clients"] })).toEqual({ rec: "a", name: "Work", tags: ["work", "clients"], exclude: [], accent: null, theme: null });
  });
  it("is empty where a column has the wrong shape", () => {
    expect(lensOf({ id: "a", name: 5, tags: "work" })).toEqual({ rec: "a", name: "", tags: [], exclude: [], accent: null, theme: null });
    expect(lensOf(null)).toEqual({ rec: "", name: "", tags: [], exclude: [], accent: null, theme: null });
  });
  it("writes trimmed columns", () => {
    expect(lensColumns({ name: " Work ", tags: ["a", "A", "b"], exclude: ["x", "X"], accent: null, theme: null })).toEqual({ name: "Work", tags: ["a", "b"], exclude: ["x"], accent: "", theme: "" });
  });
});

describe("lens accent", () => {
  it("reads a known accent, else none", () => {
    expect(lensOf({ id: "a", name: "W", accent: "teal" }).accent).toBe("teal");
    expect(lensOf({ id: "a", name: "W", accent: "theme" }).accent).toBeNull();
    expect(lensOf({ id: "a", name: "W", accent: "neon" }).accent).toBeNull();
  });
  it("overrides the device's pick only while set", () => {
    expect(lensAccent({ ...work, accent: "rose" }, "blue")).toBe("rose");
    expect(lensAccent(work, "blue")).toBe("blue");
    expect(lensAccent(null, "blue")).toBe("blue");
  });
});

describe("lensProblem", () => {
  it("wants a name and a tag", () => {
    expect(lensProblem({ name: " ", tags: ["a"], exclude: [] })).toBeTruthy();
    expect(lensProblem({ name: "Work", tags: [], exclude: [] })).toBeTruthy();
    expect(lensProblem({ name: "x".repeat(41), tags: ["a"], exclude: [] })).toBeTruthy();
    expect(lensProblem({ name: "Work", tags: ["a"], exclude: [] })).toBeNull();
    expect(lensProblem({ name: "Not done", tags: [], exclude: ["done"] })).toBeNull();
    expect(lensProblem({ name: "W", tags: ["a"], exclude: ["A"] })).toBeTruthy();
  });
});

describe("inLens", () => {
  it("takes an item with any of the tags, ignoring case and tonos", () => {
    expect(inLens(work, { tags: ["Work"] })).toBe(true);
    expect(inLens(work, { tags: ["home", "clients"] })).toBe(true);
    expect(inLens(work, { tags: ["home"] })).toBe(false);
    expect(inLens(work, { tags: [] })).toBe(false);
    expect(inLens({ rec: "g", name: "G", tags: ["δουλειά"], exclude: [], accent: null, theme: null }, { tags: ["ΔΟΥΛΕΙΑ"] })).toBe(true);
  });
  it("is no filter without a lens", () => {
    expect(inLens(null, { tags: [] })).toBe(true);
  });
  it("leaves out anything with an excluded tag", () => {
    const hide: Lens = { rec: "h", name: "H", tags: [], exclude: ["archive"], accent: null, theme: null };
    expect(inLens(hide, { tags: [] })).toBe(true);
    expect(inLens(hide, { tags: ["work", "Archive"] })).toBe(false);
    const both: Lens = { ...work, exclude: ["done"], accent: null, theme: null };
    expect(inLens(both, { tags: ["work"] })).toBe(true);
    expect(inLens(both, { tags: ["work", "done"] })).toBe(false);
    expect(lensFilter(both)).toBe("lens: Work (tags: work, Clients; not: done)");
    expect(lensFilter(hide)).toBe("lens: H (not: archive)");
    expect(lensTag(hide)).toBeUndefined();
  });
});

describe("a lens that is on", () => {
  it("is found by its record, or none when it is gone", () => {
    expect(activeLens([work], "w")).toBe(work);
    expect(activeLens([work], "x")).toBeNull();
    expect(activeLens([work], null)).toBeNull();
  });
  it("gives new items the minimal lens tag needed", () => {
    expect(lensTag(work)).toBe("work");
    expect(inheritTags(work, ["home"])).toEqual(["home", "work"]);
    expect(inheritTags(work, ["WORK"])).toEqual(["WORK"]);
    expect(inheritTags(work, ["clients"])).toEqual(["clients"]);
    expect(inheritTags(work)).toEqual(["work"]);
    expect(inheritTags({ rec: "h", name: "H", tags: [], exclude: ["archive"], accent: null, theme: null })).toEqual([]);
    expect(inheritTags(null, ["home"])).toEqual(["home"]);
  });
  it("scopes available tags to the active lens", () => {
    const both: Lens = { ...work, exclude: ["archive"] };
    const hide: Lens = { rec: "h", name: "H", tags: [], exclude: ["archive"], accent: null, theme: null };
    expect(tagAllowedInLens(null, "anything")).toBe(true);
    expect(tagAllowedInLens(both, "work")).toBe(true);
    expect(tagAllowedInLens(both, "CLIENTS")).toBe(true);
    expect(tagAllowedInLens(both, "home")).toBe(false);
    expect(tagAllowedInLens(both, "archive")).toBe(false);
    expect(tagAllowedInLens(hide, "home")).toBe(true);
    expect(tagAllowedInLens(hide, "Archive")).toBe(false);
    expect(lensAllowedTags(both, ["home", "Work", "clients", "archive"])).toEqual(["Work", "clients"]);
    expect(lensAllowedTags(hide, [{ name: "home" }, { name: "archive" }])).toEqual([{ name: "home" }]);
    expect(lensAllowedTags(null, ["home", "work"])).toEqual(["home", "work"]);
  });
  it("is told to the assistant, before the list's own filter", () => {
    expect(lensFilter(work)).toBe("lens: Work (tags: work, Clients)");
    expect(contextFilter(work, "milk")).toBe("lens: Work (tags: work, Clients) · milk");
    expect(contextFilter(null, "milk")).toBe("milk");
    expect(contextFilter(null, "")).toBeUndefined();
  });
});
