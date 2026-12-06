import { describe, expect, it, test } from "bun:test";
import { serializeNote, type Color } from "../src/notes";
import { tags as tagCalls, type RecordTransport } from "../src/record-protocol";
import { absorbTags, allTagNames, dropTyping, GUESS_DELAY, liveTags, movedTag, noteColor, reorderTags, tagDescription, tagGuesser, matchesTask, parseTagQuery, suggestTags, typingTag, undefinedTags, type TagDef } from "../src/tags";
import { newTask } from "../src/todo";

const def = (name: string, color?: Color): TagDef => ({ rec: name, name, color, description: "" });

describe("parseTagQuery", () => {
  it("splits #tags from the words, and ignores a lone #", () => {
    expect(parseTagQuery("#home keys # #Ωραία")).toEqual({ tags: ["home", "Ωραία"], text: "keys" });
  });
});

describe("tag being typed", () => {
  it("is the trailing #word, until a space finishes it", () => {
    expect(typingTag("keys #ho")).toBe("ho");
    expect(typingTag("#")).toBe("");
    expect(typingTag("keys #home ")).toBeNull();
    expect(typingTag("keys")).toBeNull();
    expect(typingTag("a#b")).toBeNull();
  });
  it("is dropped from the text when picked", () => {
    expect(dropTyping("keys #ho")).toBe("keys ");
    expect(dropTyping("#")).toBe("");
    expect(dropTyping("keys")).toBe("keys");
  });
  it("turns finished #words into chips and leaves the one being typed", () => {
    expect(absorbTags("#home keys #ke")).toEqual({ done: ["home"], text: "keys #ke" });
    expect(absorbTags("a #home #work b ")).toEqual({ done: ["home", "work"], text: "a b " });
    expect(absorbTags("keys #ho")).toEqual({ done: [], text: "keys #ho" });
    expect(absorbTags("# keys")).toEqual({ done: [], text: "# keys" });
  });
});

describe("allTagNames", () => {
  it("lists definitions first, then others in use, one per name ignoring case and tonos", () => {
    expect(allTagNames([def("work"), def("Σπίτι")], [["σπιτι", "zeta"], ["Work", "alpha"], []])).toEqual(["work", "Σπίτι", "alpha", "zeta"]);
  });
});

describe("suggestTags", () => {
  const names = ["home", "work", "photos", "Ωραία"];
  it("puts prefix matches before substrings, folded", () => {
    expect(suggestTags(["photos", "work", "ox"], "#o")).toEqual(["ox", "photos", "work"]);
    expect(suggestTags(names, "ωραια")).toEqual(["Ωραία"]);
    expect(suggestTags(names, "ho")).toEqual(["home", "photos"]);
  });
  it("leaves out names already on the note, and caps", () => {
    expect(suggestTags(names, "", ["HOME"])).toEqual(["work", "photos", "Ωραία"]);
    expect(suggestTags(names, "", [], 2)).toEqual(["home", "work"]);
  });
});

describe("matchesTask", () => {
  it("folds Greek tonos and combines all words with tag prefixes, including completed tasks", () => {
    const task = newTask("task1", { title: "Αγορά καφέ", notes: "From the corner shop", tags: ["errands"], done: "2026-01-01" });
    expect(matchesTask("καφε corner #err")(task)).toBe(true);
    expect(matchesTask("καφε missing")(task)).toBe(false);
    expect(matchesTask("#home")(task)).toBe(false);
    expect(matchesTask("")(task)).toBe(true);
  });
});

describe("undefinedTags", () => {
  it("lists the tags in use with no definition, counted once per item, ignoring case and tonos", () => {
    expect(undefinedTags([def("work")], [["Work", "zeta", "Zeta"], ["ζήτα", "zeta"], ["alpha"], []]))
      .toEqual([{ name: "alpha", count: 1 }, { name: "zeta", count: 2 }, { name: "ζήτα", count: 1 }]);
  });
});

describe("tagDescription", () => {
  const defs: TagDef[] = [
    { rec: "1", name: "Work", description: "  Projects and meetings  " },
    { rec: "2", name: "Σπίτι", description: "Things around the house" },
    { rec: "3", name: "empty", description: "   " },
  ];
  it("looks up and trims a tag's description, ignoring case and tonos, and returns empty for unknown or bare tags", () => {
    expect(tagDescription(defs, "work")).toBe("Projects and meetings");
    expect(tagDescription(defs, "σπιτι")).toBe("Things around the house");
    expect(tagDescription(defs, "empty")).toBe("");
    expect(tagDescription(defs, "missing")).toBe("");
    expect(tagDescription(defs, "")).toBe("");
  });
});

describe("tags guessed while a task is typed", () => {
  test("liveTags keeps hand-added tags, swaps the old guess for the new, never brings back a dismissed one", () => {
    expect(liveTags([], [], ["work"], [])).toEqual(["work"]);
    expect(liveTags(["home", "work"], ["work"], ["chores"], [])).toEqual(["home", "chores"]);
    expect(liveTags(["Home"], [], ["home", "work"], [])).toEqual(["Home", "work"]);
    expect(liveTags([], ["work"], ["work", "coding"], ["Work"])).toEqual(["coding"]);
  });

  test("tagGuesser asks once, after the typing stops, and drops a stale answer", async () => {
    const calls: string[] = [];
    let tags: string[] = ["mine"];
    const io: RecordTransport = {
      async request(_path, r = {}) { calls.push((r.body as { title: string }).title); return { tags: ["work"] }; },
      answer: () => undefined,
    };
    {
      const g = tagGuesser((d, signal) => tagCalls.guess(io, d, signal), (f) => { tags = f(tags); });
      g.update("ab", "");                     // too short
      g.update("Email", ""); g.update("Email the client", "");
      await new Promise((r) => setTimeout(r, GUESS_DELAY + 100));
      g.update("Email the client ", "");       // same draft once trimmed: not asked again
      await new Promise((r) => setTimeout(r, GUESS_DELAY + 100));
      expect(calls).toEqual(["Email the client"]);
      expect(tags).toEqual(["mine", "work"]);
      g.dismiss("work");
      g.update("Email the boss", "");
      await new Promise((r) => setTimeout(r, GUESS_DELAY + 100));
      expect(tags).toEqual(["mine"]);
      g.update("Call mum", ""); g.stop();
      await new Promise((r) => setTimeout(r, GUESS_DELAY + 100));
      expect(calls).toHaveLength(2);
    }
  });
});

describe("noteColor", () => {
  const defs = [def("work", "blue"), def("clients", "teal"), def("urgent", "red"), def("Σπίτι", "green"), def("plain"), def("muted", "gray")];

  it("uses the first coloured tag in order, skipping uncoloured or undefined tags", () => {
    expect(noteColor([], defs)).toBeUndefined();
    expect(noteColor(["plain", "unknown"], defs)).toBeUndefined();
    expect(noteColor(["plain", "unknown", "urgent", "work"], defs)).toBe("red");
    expect(noteColor(["work", "urgent"], defs)).toBe("blue");
    expect(noteColor(["σπιτι"], defs)).toBe("green");
    expect(noteColor(["muted", "work"], defs)).toBe("gray");
  });

  it("prefers a coloured tag from the active lens, falling back to the note's first coloured tag", () => {
    const work = { tags: ["work"] };
    const both = { tags: ["work", "clients"] };
    const plain = { tags: ["plain"] };
    const excludeOnly = { tags: [] };
    expect(noteColor(["urgent", "work"], defs, work)).toBe("blue");
    expect(noteColor(["urgent", "clients", "work"], defs, both)).toBe("teal");
    expect(noteColor(["urgent", "work", "clients"], defs, both)).toBe("blue");
    expect(noteColor(["plain", "urgent"], defs, plain)).toBe("red");
    expect(noteColor(["urgent", "work"], defs, excludeOnly)).toBe("red");
    expect(noteColor(["urgent", "WORK"], defs, work)).toBe("blue");
  });
});

describe("movedTag and reorderTags", () => {
  it("moves a tag before or after another, case and tonos folded", () => {
    expect(movedTag(["a", "b", "c"], "c", "a", false)).toEqual(["c", "a", "b"]);
    expect(movedTag(["a", "b", "c"], "a", "c", true)).toEqual(["b", "c", "a"]);
    expect(movedTag(["a", "b", "c"], "a", "b", true)).toEqual(["b", "a", "c"]);
    expect(movedTag(["Σπίτι", "work"], "work", "σπιτι", false)).toEqual(["work", "Σπίτι"]);
    expect(movedTag(["a", "b"], "a", "a", false)).toEqual(["a", "b"]);
    expect(movedTag(["a", "b"], "missing", "a", false)).toEqual(["a", "b"]);
  });

  it("rewrites frontmatter tags in place and returns text unchanged on no-op", () => {
    const p = "notes/20261005-a.md";
    const md = serializeNote({ title: "A", created: "2026-10-05", tags: ["a", "b", "c"] }, "body\n");
    expect(reorderTags(p, md, "c", "a", false)).toBe(serializeNote({ title: "A", created: "2026-10-05", tags: ["c", "a", "b"] }, "body\n"));
    expect(reorderTags(p, md, "a", "b", false)).toBe(md);
  });
});
