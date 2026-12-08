// The auto-tagger's lib (pb_hooks/lib/autotag.js): what it asks JEV and does with the answers. The `tags:` line it writes
// is core withFlags's (the hooks' bundle, lib/core.js).
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import lib from "../pb_hooks/lib/autotag.js";
import { fold } from "../pb_hooks/lib/core.js";

describe("names", () => {
  test("folded: case and Greek tonos", () => {
    expect(fold("ΈΡΓΟ")).toBe("εργο");
    expect(lib.without(["Home", "Work", "work", "Έργο"], ["home", "εργο"])).toEqual(["Work"]);
  });
  test("definitions' hash moves with a name or the owner's description, not with their order", () => {
    const a = { name: "Food", description: "recipes", own: true }, b = { name: "Work", description: "", own: true };
    expect(lib.defsHash([a, b])).toBe(lib.defsHash([b, a]));
    expect(lib.defsHash([a, b])).not.toBe(lib.defsHash([a, { ...b, description: "jobs" }]));
    expect(lib.defsHash([a, b])).not.toBe(lib.defsHash([a]));
    expect(lib.defsHash([a])).toMatch(/^[0-9a-f]{8}$/);
  });
  test("a description the server wrote sends no note back to be asked", () => {
    const a = { name: "Food", description: "recipes", own: false };
    expect(lib.defsHash([a])).toBe(lib.defsHash([{ ...a, description: "cooking and recipes" }]));
    expect(lib.defsHash([a])).not.toBe(lib.defsHash([{ ...a, own: true }]));
  });
  test("the evaluated state: rev, definitions, text", () => {
    expect(lib.taggedKey(3, "ab12cd34", "0badcafe")).toBe("3:ab12cd34:0badcafe");
    expect(lib.contentKey({ title: "A", body: "b" })).toBe(lib.contentKey({ title: "A", body: "b" }));
    expect(lib.contentKey({ title: "A", body: "b" })).not.toBe(lib.contentKey({ title: "A", body: "c" }));
  });
  test("fresh: same definitions and text need no question, whatever the rev; the old key counts at its rev", () => {
    expect(lib.fresh("3:h:c", 4, "h", "c")).toBe(true);           // a tag taken off: rev moved, nothing asked
    expect(lib.fresh("3:h:c", 4, "h", "d")).toBe(false);          // the text changed
    expect(lib.fresh("3:h:c", 3, "g", "c")).toBe(false);          // the definitions changed
    expect(lib.fresh("3:h", 3, "g", "c")).toBe(true);             // evaluated before this key: no sweep on deploy
    expect(lib.fresh("3:h", 4, "g", "c")).toBe(false);
    for (const t of ["", null, undefined, "x"]) expect(lib.fresh(t, 1, "h", "c")).toBe(false);
  });
});

describe("notes JEV keeps refusing", () => {
  const H = "h1", NOW = 1_000_000_000;
  test("failed: counted in the same state, from one again in a new one, each wait twice the last", () => {
    const one = lib.failed(null, 4, H, NOW);
    expect(one).toEqual({ rev: 4, hash: H, n: 1, next: NOW + lib.BACKOFF_MS });
    const two = lib.failed(one, 4, H, NOW);
    expect(two).toEqual({ rev: 4, hash: H, n: 2, next: NOW + 2 * lib.BACKOFF_MS });
    expect(lib.failed(two, 5, H, NOW).n).toBe(1);                 // edited since
    expect(lib.failed(two, 4, "h2", NOW).n).toBe(1);              // new definitions
    for (const junk of ["x", 3, { rev: 4, hash: H, n: "2" }]) expect(lib.failed(junk, 4, H, NOW).n).toBe(1);
  });

  // NOTES_SQL against SQLite itself, as PocketBase runs it ({:name} bound by name)
  const pick = (rows) => {
    const db = new Database(":memory:");
    db.run("CREATE TABLE notes (id TEXT, path TEXT, rev NUMERIC, tagged TEXT, tagFailed JSON, updated TEXT, profile TEXT)");
    const add = db.prepare("INSERT INTO notes VALUES ($id, $path, $rev, $tagged, $tagFailed, $updated, $profile)");
    for (const r of rows) add.run({ $path: `notes/${r.id}.md`, $tagged: "", $tagFailed: null, $profile: "owner", ...Object.fromEntries(Object.entries(r).map(([k, v]) => [`$${k}`, v])) });
    const sql = lib.NOTES_SQL.replace(/\{:(\w+)\}/g, "$$$1");
    return db.query(sql).all({ $owner: "owner", $hash: H, $now: NOW, $cap: lib.FAIL_CAP, $n: lib.BATCH }).map((r) => r.id);
  };
  const failedAt = (rev, n, next, hash = H) => JSON.stringify({ rev, hash, n, next });

  test("the never-tried first, newest first; those due again after them; the waiting and the capped not at all", () => {
    expect(pick([
      { id: "old", rev: 1, updated: "2026-01-01" },
      { id: "poison", rev: 2, updated: "2026-11-20", tagFailed: failedAt(2, 2, NOW - 1) },        // due again
      { id: "new", rev: 1, updated: "2026-11-19" },
      { id: "waiting", rev: 3, updated: "2026-11-21", tagFailed: failedAt(3, 1, NOW + 1) },
      { id: "capped", rev: 3, updated: "2026-11-21", tagFailed: failedAt(3, lib.FAIL_CAP, NOW - 1) },
      { id: "done", rev: 2, updated: "2026-11-21", tagged: `2:${H}:abc` },
      { id: "edited", rev: 4, updated: "2026-11-18", tagFailed: failedAt(3, lib.FAIL_CAP, NOW + 99) },  // a stale failure: never tried in this state
      { id: "redefined", rev: 1, updated: "2026-11-17", tagFailed: failedAt(1, lib.FAIL_CAP, NOW + 99, "h0") },
      { id: "junk", rev: 1, updated: "2026-11-16", tagFailed: "not json" },
    ])).toEqual(["new", "edited", "redefined", "junk", "old", "poison"]);
  });
  test("another profile's notes are not this profile's run's", () => {
    expect(pick([{ id: "mine", rev: 1, updated: "2026-11-21" }, { id: "theirs", rev: 1, updated: "2026-11-21", profile: "kid0001" }])).toEqual(["mine"]);
  });
  test("past the cap, a note waits for an edit or new definitions however long ago it failed", () => {
    expect(pick([{ id: "capped", rev: 1, updated: "2026-11-21", tagFailed: failedAt(1, lib.FAIL_CAP, 0) }])).toEqual([]);
    expect(pick([{ id: "below", rev: 1, updated: "2026-11-21", tagFailed: failedAt(1, lib.FAIL_CAP - 1, 0) }])).toEqual(["below"]);
  });
});

describe("asking", () => {
  const defs = Array.from({ length: 45 }, (_, i) => ({ name: `T${i}`, description: i === 0 ? " the zeroth " : "" }));
  const note = { title: "Garage door codes", body: "x".repeat(20000) };
  test("20 questions to a request, the body capped, the shape documented at docs.typesafe.ai", () => {
    const rs = lib.requests(note, defs);
    expect(rs.map((r) => Object.keys(r.body.questions).length)).toEqual([20, 20, 5]);
    expect(rs[0].body.model).toBe("jev-1.13.0");
    expect(rs[0].body.state.text.length).toBe(12000);
    expect(rs[0].body.state.title).toBe("Garage door codes");
    expect(rs[0].body.questions.t0).toEqual({
      type: "noul",
      instructions: 'Should this note carry the tag "T0"? The tag means: the zeroth',
      criteria: { true: 'The note belongs under "T0".', false: 'The note does not belong under "T0".' },
    });
    expect(rs[2].body.questions.t4.instructions).toContain('"T44"');
  });
  test("answers are matched to their question; a missing or malformed one is dropped", () => {
    const [r] = lib.requests(note, defs.slice(0, 3));
    expect(lib.probabilities(r.defs, { answers: { t0: { noul: 0.9 }, t1: { noul: "x" }, t2: { noul: 0 } } })).toEqual([{ name: "T0", p: 0.9 }, { name: "T2", p: 0 }]);
    expect(lib.probabilities(r.defs, {})).toEqual([]);
  });
  test("each tag's cut and up adds, likeliest first, at most `room`", () => {
    const ps = [{ name: "a", p: 0.7 }, { name: "b", p: 0.85 }, { name: "c", p: 0.8499 }, { name: "d", p: 0.6999 }, { name: "e", p: 1 }];
    expect(lib.AUTO).toBe(0.7);
    expect(lib.decide(ps, [], 9)).toEqual(["e", "b", "c", "a"]);
    expect(lib.decide(ps)).toEqual(["e", "b", "c"]);
    expect(lib.decide(ps, [], 0)).toEqual([]);
    expect(lib.decide(ps, [{ name: "B", cut: 0.9 }], 9)).toEqual(["e", "c", "a"]);
  });
});

describe("what the owner taught it", () => {
  const rows = [
    { id: "n1", title: "Old flat lease", tags: ["Home"], auto: [], updated: "2026-01-01" },
    { id: "n2", title: "Boiler service", tags: ["home", "chores"], auto: ["chores"], updated: "2026-03-01" },
    { id: "n3", title: "Sprint notes", tags: ["work"], auto: ["home"], updated: "2026-04-01" },
    { id: "n4", title: "Rent", tags: ["Σπίτι", "home"], auto: [], updated: "2026-05-01" },
  ];
  const ps = lib.profile(rows);
  test("hand-tagged notes are yes, ones the tag was taken off are no, newest first", () => {
    expect(ps.get("home")).toEqual({ yes: [{ id: "n4", title: "Rent" }, { id: "n2", title: "Boiler service" }, { id: "n1", title: "Old flat lease" }], no: [{ id: "n3", title: "Sprint notes" }], added: 1, removed: 1 });
    expect(ps.get("chores")).toEqual({ yes: [], no: [], added: 1, removed: 0 });
    expect(ps.get("σπιτι").yes.map((n) => n.id)).toEqual(["n4"]);
  });
  test("a tag taken off often needs a likelier answer, never above CEIL", () => {
    expect(lib.cutOf(undefined)).toBe(lib.AUTO);
    expect(lib.cutOf({ added: 9, removed: 0 })).toBe(lib.AUTO);
    expect(lib.cutOf({ added: 1, removed: 1 })).toBeCloseTo(0.775);
    expect(lib.cutOf({ added: 28, removed: 21 })).toBeCloseTo(0.903);
    expect(lib.cutOf({ added: 1000, removed: 1000 })).toBe(lib.CEIL);
  });
  test("definitions: the owner's description marked, examples and cut attached", () => {
    const [h, w] = lib.definitions([{ name: " home ", description: "the house", describedBy: "owner" }, { name: "work", description: "", describedBy: "auto" }, { name: "  ", description: "" }], ps);
    expect(h).toMatchObject({ name: "home", own: true, cut: lib.cutOf(ps.get("home")) });
    expect(h.yes.length).toBe(3);
    expect(w).toMatchObject({ name: "work", own: false, yes: [{ id: "n3", title: "Sprint notes" }], no: [], cut: lib.AUTO });
  });
  test("the question names the owner's examples, never the note asked about, quotes made safe", () => {
    const [d] = lib.definitions([{ name: "home", description: "the house", describedBy: "owner" }], lib.profile([...rows, { id: "n5", title: 'The "big" move', tags: ["home"], auto: [], updated: "2026-06-01" }]));
    const q = lib.requests({ title: "Rent", body: "b" }, [d], [], "n4")[0].body.questions.t0.instructions;
    expect(q).toBe(`Should this note carry the tag "home"? The tag means: the house Notes the owner filed under it: "The 'big' move"; "Boiler service"; "Old flat lease". Notes the owner took it off, as not fitting: "Sprint notes". Say yes only if this note is about the same thing as the notes filed under it.`);
  });
});

describe("tasks", () => {
  const defs = [{ name: "Home", description: "the house" }];
  test("a task is its title and, as the text, its notes", () => {
    expect(lib.taskItem({ title: "Fix tap", notes: " Call Nikos " })).toEqual({ kind: "task", title: "Fix tap", body: "Call Nikos" });
    expect(lib.taskItem({ title: "Loose" })).toEqual({ kind: "task", title: "Loose", body: "" });
  });
  test("a guess body is a title and optional notes, cut to GUESS_CHARS together", () => {
    expect(lib.guessInput({ title: " Buy milk ", notes: "2L" })).toEqual({ title: "Buy milk", notes: "2L" });
    expect(lib.guessInput({ title: "x" })).toEqual({ title: "x", notes: "" });
    expect(lib.guessInput({ title: 3 })).toBeNull();
    expect(lib.guessInput({ title: "x", notes: 3 })).toBeNull();
    expect(lib.guessInput(null)).toBeNull();
    const big = lib.guessInput({ title: "t".repeat(3000), notes: "n".repeat(3000) });
    expect(big.title.length + big.notes.length).toBe(lib.GUESS_CHARS);
  });
  test("the questions say task, in the same shape; a note's are unchanged", () => {
    const [r] = lib.requests(lib.taskItem({ title: "Fix tap", notes: "n" }), defs);
    expect(r.body.state).toEqual({ title: "Fix tap", text: "n" });
    expect(r.body.questions.t0).toEqual({
      type: "noul",
      instructions: 'Should this task carry the tag "Home"? The tag means: the house',
      criteria: { true: 'The task belongs under "Home".', false: 'The task does not belong under "Home".' },
    });
    expect(lib.requests({ title: "N", body: "b" }, defs)[0].body.questions.t0.instructions).toStartWith('Should this note carry');
  });
});

describe("photos", () => {
  const defs = Array.from({ length: 25 }, (_, i) => ({ name: `T${i}`, description: "" }));
  const note = { title: "Receipt", body: "Lunch\n\n![till](../attachments/n/a.jpg)" };
  const photos = [
    { ref: "photo-aaa", format: "jpg", data: "QUJD", caption: "till" },
    { ref: "photo-bbb", format: "png", data: "REVG", caption: "" },
  ];
  test("a note without photos asks exactly what it always did", () => {
    const plain = lib.requests(note, defs.slice(0, 2));
    expect(plain).toEqual(lib.requests(note, defs.slice(0, 2), []));
    expect(JSON.stringify(plain[0].body)).toBe(JSON.stringify({
      model: "jev-1.13.0",
      state: { title: "Receipt", text: note.body },
      questions: {
        t0: { type: "noul", instructions: 'Should this note carry the tag "T0"?', criteria: { true: 'The note belongs under "T0".', false: 'The note does not belong under "T0".' } },
        t1: { type: "noul", instructions: 'Should this note carry the tag "T1"?', criteria: { true: 'The note belongs under "T1".', false: 'The note does not belong under "T1".' } },
      },
    }));
    expect(plain[0].body.assets).toBeUndefined();
  });
  test("photos: refs in the state, the images as assets, in every request", () => {
    const rs = lib.requests(note, defs, photos);
    expect(rs.length).toBe(2);
    for (const r of rs) {
      expect(r.body.state.photos).toEqual([{ picture: "photo-aaa", caption: "till" }, { picture: "photo-bbb" }]);
      expect(r.body.assets).toEqual({
        "photo-aaa": { type: "image", format: "jpg", data_base64: "QUJD" },
        "photo-bbb": { type: "image", format: "png", data_base64: "REVG" },
      });
      expect(r.body.questions.t0.instructions).toContain("The note's photos are part of it.");
      expect(r.body.state.text).toBe(note.body);
    }
  });
  test("every asset is referenced from the state, as TypeSafe requires", () => {
    const [r] = lib.requests(note, defs, photos), state = JSON.stringify(r.body.state);
    for (const ref of Object.keys(r.body.assets)) expect(state).toContain(ref);
  });
  test("at most three photos are the hook's to send", () => expect(lib.PHOTOS).toBe(3));
});
