import { expect, test } from "bun:test";
import { recordId } from "../../packages/core/src/client/ids";
import * as pb from "../../packages/core/src/client/pocketbase";
import { DEFAULT_PREFS } from "../../packages/core/src/prefs";
import { patchPrefs, prefsRemote } from "../../packages/core/src/prefs-sync";
import { type Remote, Conflict, lit, noteColumns, Refused, Gone } from "../../packages/core/src/record-contracts";
import { newTask } from "../../packages/core/src/todo";
import { linkRecord, newLink } from "../../packages/core/src/record-links";
import { readChatHistory, serializeChatHistory } from "../../packages/core/src/chat-history";
import { photoUrl } from "../../packages/core/src/server-urls";
import { profiles } from "../../packages/core/src/profiles";

const url = process.env.TEF_CONTRACT_URL;
if (!url || !/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw new Error("Run bun --no-env-file server/integration/run.ts");
const s = { url };
let serial = 0;
const id = () => `contract${String(++serial).padStart(7, "0")}`;
const note = () => pb.create(s, recordId(), `notes/${id()}.md`, "# Contract\n");
const task = () => pb.tasks.create(s, newTask(id(), { title: "Contract task" }));
const record = (collection: string, id: string) => `collections/${collection}/records/${id}`;
const raw = (path: string, method: string, body?: unknown) => fetch(`${url}/api/${path}`, body === undefined ? { method } : pb.json(method, body));

test("chat history: additive version preserves legacy messages and opaque historical tool results", async () => {
  const messages = [{ id: "old-message", role: "assistant" as const, parts: [{
    type: "tool-retired_tool", toolCallId: "old-call", state: "output-available",
    input: { oldField: "original input" }, output: { card: { title: "Original card", custom: [1, true] } },
  }] }];
  const created = await pb.call(s, "collections/chats/records", pb.json("POST", { title: "Legacy chat", messages }));
  expect(created.historyVersion).toBe(0);
  expect(readChatHistory(created)).toEqual(messages);
  const path = record("chats", created.id);
  expect(created.rev).toBe(1);
  expect((await raw(path, "PATCH", serializeChatHistory(readChatHistory(created)))).status).toBe(400);   // a chat's save names its rev
  await pb.call(s, path, pb.json("PATCH", { ...serializeChatHistory(readChatHistory(created)), rev: 1 }));
  const updated = await pb.call(s, path);
  expect(updated).toMatchObject({ rev: 2, historyVersion: 1, messages });
  expect(readChatHistory(updated)).toEqual(messages);
  expect((await raw(path, "PATCH", { rev: 1, title: "Stale" })).status).toBe(409);
  await pb.call(s, path, pb.json("PATCH", { historyVersion: 2, rev: 2 }));
  const future = await pb.call(s, path);
  expect(() => readChatHistory(future)).toThrow("Unsupported chat history version");
  expect(await pb.call(s, path)).toEqual(future);
});

for (const collection of ["notes", "tasks"] as const) {
  test(`${collection}: create, CAS update/delete, missing rev and stale refusal preserve data`, async () => {
    const initial = collection === "notes" ? await note() : await task();
    const rec = "rec" in initial ? initial.rec : initial.id;
    const path = record(collection, rec);
    expect(initial.rev).toBe(1);
    expect((await raw(path, "PATCH", { title: "Missing rev" })).status).toBe(400);
    expect((await raw(path, "DELETE")).status).toBe(400);
    const changed = collection === "notes"
      ? await pb.update(s, initial as Remote, "# Changed\n")
      : await pb.tasks.update(s, rec, initial.rev, { title: "Changed" });
    expect(changed?.rev).toBe(2);
    const before = await pb.call(s, path);
    expect((await raw(path, "PATCH", { rev: 1, title: "Stale" })).status).toBe(409);
    expect((await raw(`${path}?rev=1`, "DELETE")).status).toBe(409);
    await expect(collection === "notes" ? pb.update(s, initial as Remote, "stale") : pb.tasks.update(s, rec, 1, { title: "stale" })).rejects.toBeInstanceOf(Conflict);
    await expect(collection === "notes" ? pb.remove(s, { rec, rev: 1 }) : pb.tasks.remove(s, rec, 1)).rejects.toBeInstanceOf(Conflict);
    expect(await pb.call(s, path)).toEqual(before);
    if (collection === "notes") await pb.remove(s, { rec, rev: 2 });
    else await pb.tasks.remove(s, rec, 2);
    expect((await raw(path, "GET")).status).toBe(404);
    if (collection === "notes") {
      expect(await pb.get(s, rec)).toBeNull();
      await pb.remove(s, { rec, rev: 2 });
    } else {
      expect(await pb.tasks.get(s, rec)).toBeNull();
      await pb.tasks.remove(s, rec, 2);
    }
  });
}

test("keyset paging's filter: `id > last` sorted by id, beside a listing's own filter", async () => {
  const [a, b] = [await task(), await task()];
  const after = (last: string) => pb.call(s, `collections/tasks/records?fields=id&sort=id&perPage=500&skipTotal=1&filter=${encodeURIComponent(`(rev >= 1) && id > ${lit(last)}`)}`);
  const ids = (await after(a.id)).items.map((r: { id: string }) => r.id);
  expect(ids).toContain(b.id);
  expect(ids).not.toContain(a.id);
  expect(ids).toEqual([...ids].sort());
});

test("noteColumns survive HTTP create/update; path and kind are immutable", async () => {
  const path = `notes/${id()}.md`;
  const text = '---\ntitle: "Δοκιμή"\ncreated: 2026-11-14\npinned: true\narchived: true\ntags: [work, home]\n---\nBody\n';
  const rec = recordId(), n = await pb.create(s, rec, path, text);
  expect(n.rec).toBe(rec);                                   // the client's own record id, as tasks have theirs
  expect(await pb.call(s, record("notes", n.rec))).toMatchObject({ ...noteColumns(path, text), rev: 1, kind: "note" });
  await expect(pb.create(s, rec, `notes/${id()}.md`, text)).rejects.toBeInstanceOf(Conflict);   // its id taken: it landed before
  expect(noteColumns(path, text)).toMatchObject({ title: "Δοκιμή", day: "2026-11-14", pinned: true, archived: true, tags: ["work", "home"] });
  await expect(pb.create(s, recordId(), path, text)).rejects.toBeInstanceOf(Conflict);
  for (const patch of [{ path: "notes/moved.md" }, { kind: "capture" }]) {
    expect((await raw(record("notes", n.rec), "PATCH", { rev: n.rev, ...patch })).status).toBe(400);
  }
  await expect(pb.update(s, { ...n, path: "notes/moved.md" }, text)).rejects.toBeInstanceOf(Refused);
  expect(await pb.get(s, n.rec)).toEqual(n);
  const cleared = "# Plain\nNo frontmatter.\n";
  await pb.update(s, n, cleared);
  expect(await pb.call(s, record("notes", n.rec))).toMatchObject({ ...noteColumns(path, cleared), rev: 2, kind: "note" });
});

test("links: idempotent replay, unique ends/role, shape checks and cascades on either end", async () => {
  const n = await note(), t = await task();
  const l = newLink(id(), { type: "task", id: t.id }, { type: "note", id: n.rec }, "about");
  expect(await pb.links.add(s, l)).toEqual(l);
  expect(await pb.links.add(s, l)).toEqual(l);
  expect(await pb.links.add(s, { ...l, id: id() })).toEqual(l);
  const duplicate = await raw("collections/links/records", "POST", linkRecord({ ...l, id: id() }));
  expect(duplicate.status).toBe(400);
  expect(await pb.links.of(s, l.to)).toEqual([l]);
  const source = await pb.links.add(s, { ...l, id: id(), role: "source" });
  expect((await pb.links.of(s, l.to)).length).toBe(2);
  expect((await raw(record("links", l.id), "PATCH", { role: "source" })).status).toBe(403);
  await pb.links.remove(s, source.id);
  for (const fields of [
    { fromTask: t.id, toTask: t.id, role: "about" },
    { fromTask: t.id, fromNote: n.rec, toNote: n.rec, role: "about" },
    { fromTask: t.id, role: "about" },
    { fromTask: t.id, toNote: n.rec, role: "unknown" },
    { fromTask: t.id, toNote: "missing00000000", role: "about" },
  ]) expect((await raw("collections/links/records", "POST", fields)).status).toBe(400);
  expect((await pb.get(s, n.rec))?.rev).toBe(1);
  expect((await pb.tasks.get(s, t.id))?.rev).toBe(1);
  await pb.remove(s, n);
  expect(await pb.links.of(s, l.from)).toEqual([]);
  // A link to a note deleted meanwhile: what PocketBase answers, and the protocol's typed outcome for it (the sync drops it)
  const dangling = newLink(id(), l.from, { type: "note", id: n.rec }, "about");
  const refused = await raw("collections/links/records", "POST", linkRecord(dangling));
  expect(refused.status).toBe(400);
  expect((await refused.json()).data.toNote.code).toBe("validation_missing_rel_records");
  await expect(pb.links.add(s, dangling)).rejects.toBeInstanceOf(Gone);
  expect((await pb.tasks.get(s, t.id))?.rev).toBe(1);
  const n2 = await note();
  const l2 = await pb.links.add(s, { ...l, id: id(), to: { type: "note", id: n2.rec } });
  await pb.tasks.remove(s, t.id, t.rev);
  expect(await pb.links.of(s, l2.to)).toEqual([]);
  expect((await pb.get(s, n2.rec))?.rev).toBe(1);
  await pb.links.remove(s, l2.id);
  await pb.links.remove(s, l2.id);
});

test("attachments: multipart, exact download, name uniqueness and note deletion cleanup", async () => {
  const n = await note(), other = await note();
  const owner = n.path.slice(6, -3), otherOwner = other.path.slice(6, -3);
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5V8AAAAASUVORK5CYII=", "base64");
  const file = new Blob([bytes], { type: "image/png" });
  const photo = await pb.attachments.upload(s, owner, "pixel.png", file);
  expect(await pb.attachments.list(s, owner)).toEqual([photo]);
  const downloaded = await fetch(photoUrl(s, photo));
  expect(downloaded.status).toBe(200);
  expect(Buffer.from(await downloaded.arrayBuffer())).toEqual(bytes);
  await expect(pb.attachments.upload(s, owner, "pixel.png", file)).rejects.toBeInstanceOf(Conflict);
  const survivor = await pb.attachments.upload(s, otherOwner, "pixel.png", file);
  expect((await pb.get(s, n.rec))?.rev).toBe(1);
  await expect(pb.remove(s, { rec: n.rec, rev: 0 })).rejects.toBeInstanceOf(Conflict);
  expect(await pb.attachments.list(s, owner)).toEqual([photo]);
  await pb.remove(s, n);
  expect(await pb.attachments.list(s, owner)).toEqual([]);
  expect((await fetch(photoUrl(s, photo))).status).toBe(404);
  expect(await pb.attachments.list(s, otherOwner)).toEqual([survivor]);
  await pb.attachments.remove(s, survivor.rec);
  await pb.attachments.remove(s, survivor.rec);
  expect(await pb.attachments.list(s, otherOwner)).toEqual([]);
});

test("attachments: code and text files are taken by what their bytes are, a binary one under a code name refused", async () => {
  const n = await note(), owner = n.path.slice(6, -3);
  const files: Record<string, string> = {
    "app.ts": "export const a: number = 1;\n",
    "data.json": "{\"a\": [1, 2]}\n",
    "readme.md": "# Title\n\nText.\n",
    "run.py": "#!/usr/bin/env python3\nprint('hi')\n",
    "deploy.sh": "#!/bin/sh\necho hi\n",
    "page.html": "<!doctype html><html><body>hi</body></html>\n",
    "feed.xml": "<?xml version=\"1.0\"?><a><b/></a>\n",
    "rows.csv": "a,b,c\n1,2,3\n4,5,6\n",
    "dockerfile": "FROM alpine\nRUN echo hi\n",
    "ελληνικά.txt": "Γειά σου κόσμε\n",
  };
  for (const [name, text] of Object.entries(files)) {
    const up = await pb.attachments.upload(s, owner, name, new Blob([text]));
    const res = await fetch(photoUrl(s, up));
    expect(await res.text(), name).toBe(text);
    expect(res.headers.get("content-disposition"), name).toStartWith("attachment");
  }
  const binary = new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0xff, 0xfe, 0, 1])]);
  await expect(pb.attachments.upload(s, owner, "fake.ts", binary)).rejects.toThrow();
  await pb.remove(s, n);
});

test("search: a typed % or _ matches itself, not any text (PocketBase reads a bare % as a pattern)", async () => {
  const percent = await pb.create(s, recordId(), `notes/${id()}.md`, "# Hit\nzqprice 100% sure\n");
  const wild = await pb.create(s, recordId(), `notes/${id()}.md`, "# Miss\nzqprice 100 sure\n");
  const under = await pb.create(s, recordId(), `notes/${id()}.md`, "# Hit\nzq_name\n");
  const other = await pb.create(s, recordId(), `notes/${id()}.md`, "# Miss\nzqXname\n");
  const found = async (q: string) => (await pb.search(s, q)).map((n) => n.rec).sort();
  expect(await found("100%")).toEqual([percent.rec]);
  expect(await found("zqprice 100")).toEqual([percent.rec, wild.rec].sort());
  expect(await found("zq_name")).toEqual([under.rec]);
  expect(await found("zq")).toEqual([percent.rec, wild.rec, under.rec, other.rec].sort());
  for (const n of [percent, wild, under, other]) await pb.remove(s, n);
});

test("preferences: made at rev 1, saves are compare-and-swap, and a stale writer goes over the newer record", async () => {
  const remote = prefsRemote(pb.transport(s));
  expect(await remote.get()).toBeNull();
  const first = await remote.save(null, DEFAULT_PREFS);
  expect(first.rev).toBe(1);
  await expect(remote.save(null, DEFAULT_PREFS)).rejects.toBeInstanceOf(Conflict);
  const path = record("prefs", first.rec);
  expect((await raw(path, "PATCH", { data: {} })).status).toBe(400);
  const second = await patchPrefs(remote, { theme: "dawn" });
  expect(second.rev).toBe(2);
  const before = await pb.call(s, path);
  expect((await raw(path, "PATCH", { rev: 1, data: {} })).status).toBe(409);
  await expect(remote.save({ rec: first.rec, rev: 1 }, DEFAULT_PREFS)).rejects.toBeInstanceOf(Conflict);
  expect(await pb.call(s, path)).toEqual(before);
  // A writer that read rev 2 and lost to another's save redoes its path over the newer one
  const real = pb.transport(s);
  let raced = false;
  const stale = prefsRemote({
    answer: real.answer,
    async request(p, r) {
      const out = await real.request(p, r);
      if (!raced && r?.method === undefined) { raced = true; await patchPrefs(remote, { accent: "rose" }); }
      return out;
    },
  });
  const saved = await patchPrefs(stale, { lens: "work" });
  expect(saved.prefs).toMatchObject({ theme: "dawn", accent: "rose", lens: "work" });
});

test("tasks: a repeat takes a month's anchor on months and years only", async () => {
  const t = await pb.tasks.create(s, newTask(id(), { title: "Rent", when: "2027-02-28", every: "1m@30" }));
  expect(t.every).toBe("1m@30");
  await pb.tasks.create(s, newTask(id(), { title: "Birthday", when: "2029-02-28", every: "1y@29" }));
  for (const every of ["1w@30", "1m@28", "+1m@30", "1m@"]) {
    expect((await raw("collections/tasks/records", "POST", { ...newTask(id(), { title: "Bad" }), every })).status).toBe(400);
  }
});

test("profiles: each sees and changes its own records only; a request without one is the owner's; the PIN routes", async () => {
  const them = profiles(pb.transport(s));
  expect((await them.list()).map((p) => p.id)).toContain("owner");
  expect((await raw("tefnotes/profiles", "POST", { name: "" })).status).toBe(400);
  expect((await raw("tefnotes/profiles", "POST", { name: "Kid", pin: "12" })).status).toBe(400);
  const kid = await them.create("Kid", "4321");
  expect(kid).toMatchObject({ name: "Kid", locked: true });
  expect(await pb.call(s, record("profiles", kid.id))).not.toHaveProperty("pin");   // the PIN's field is hidden
  for (const p of (await pb.call(s, "collections/profiles/records")).items) expect(p).not.toHaveProperty("pin");
  const k = { url, profile: kid.id };

  // Records: a create is the request's profile's whatever the body says; the others can't see, change or delete it
  const mine = await note(), theirs = await pb.call(k, "collections/notes/records",
    pb.json("POST", { path: `notes/${id()}.md`, text: "# Kid's\n", profile: "owner" }));
  expect(theirs.profile).toBe(kid.id);
  expect((await pb.list(s)).map((n) => n.rec)).not.toContain(theirs.id);
  expect((await pb.list(k)).map((n) => n.rec)).toEqual([theirs.id]);
  expect(await pb.get(k, mine.rec)).toBeNull();
  expect((await raw(record("notes", theirs.id), "PATCH", { text: "# Mine now\n", rev: 1 })).status).toBe(404);
  expect((await raw(`${record("notes", theirs.id)}?rev=1`, "DELETE")).status).toBe(404);
  await pb.call(k, record("notes", theirs.id), pb.json("PATCH", { text: "# Kid's, still\n", rev: 1, profile: "owner" }));
  expect((await pb.call(k, record("notes", theirs.id))).profile).toBe(kid.id);   // and never moves
  // A note's path is the server's (its photos go by it); the agent's own files are each profile's
  await expect(pb.create(k, recordId(), mine.path, "# Same path\n")).rejects.toBeInstanceOf(Conflict);
  await pb.create(s, recordId(), "agent/memory.md", "# Owner's memory\n");
  await pb.create(k, recordId(), "agent/memory.md", "# Kid's memory\n");
  expect((await pb.read(k, "agent/memory.md"))?.text).toBe("# Kid's memory\n");
  // A tag's name is unique within a profile only; tasks too are each profile's
  await pb.call(s, "collections/tags/records", pb.json("POST", { name: "school" }));
  await pb.call(k, "collections/tags/records", pb.json("POST", { name: "school" }));
  const homework = await pb.tasks.create(k, newTask(id(), { title: "Homework" }));
  expect((await pb.call(s, `collections/tasks/records?filter=${encodeURIComponent(`id = '${homework.id}'`)}`)).items).toEqual([]);
  // Preferences: each profile's record is keyed by its id, and the owner's stays the owner's
  const prefs = prefsRemote(pb.transport(k), kid.id);
  expect(await prefs.get()).toBeNull();
  await patchPrefs(prefs, { theme: "dawn" });
  expect((await prefs.get())?.prefs.theme).toBe("dawn");
  expect((await pb.call(s, "collections/prefs/records")).items.map((r: { key: string }) => r.key)).not.toContain(kid.id);

  // The PIN: tried, changed only with it, taken off
  const wrong = await raw(`tefnotes/profiles/${kid.id}/unlock`, "POST", { pin: "0000" });
  expect([wrong.status, await wrong.json()]).toEqual([403, { error: "That PIN is not this profile's." }]);   // one reply, readable
  await them.unlock(kid.id, "4321");
  expect((await raw(`tefnotes/profiles/${kid.id}`, "POST", { name: "Anna" })).status).toBe(403);
  expect((await raw(`tefnotes/profiles/${kid.id}`, "POST", { name: "Anna", current: "0000" })).status).toBe(403);
  expect((await them.list()).find((p) => p.id === kid.id)?.name).not.toBe("Anna");   // a refused change is not saved
  expect(await them.change(kid.id, { name: "Anna", current: "4321" })).toMatchObject({ name: "Anna", locked: true });
  expect(await them.change(kid.id, { pin: "", current: "4321" })).toMatchObject({ locked: false });
  await them.unlock(kid.id, "anything");                     // no PIN: nothing to unlock
  // A colour and a picture, each taken off with ""
  const face = "data:image/jpeg;base64,/9j/AAAA";
  expect(await them.change(kid.id, { color: "teal", picture: face })).toMatchObject({ color: "teal", picture: face });
  expect((await them.list()).find((p) => p.id === kid.id)).toMatchObject({ color: "teal", picture: face });
  expect((await raw(`tefnotes/profiles/${kid.id}`, "POST", { picture: "https://example.com/a.jpg" })).status).toBe(400);
  expect(await them.change(kid.id, { color: "", picture: "" })).toMatchObject({ color: "", picture: "" });
  expect((await raw("tefnotes/profiles/nosuchprofile/unlock", "POST", { pin: "1234" })).status).toBe(404);
  // Too many wrong ones wait
  await them.change(kid.id, { pin: "1111" });
  for (let i = 0; i < 5; i++) expect((await raw(`tefnotes/profiles/${kid.id}/unlock`, "POST", { pin: "0000" })).status).toBe(403);
  expect((await raw(`tefnotes/profiles/${kid.id}/unlock`, "POST", { pin: "1111" })).status).toBe(429);
});

test("profiles: a push endpoint belongs to the profile that last subscribed it", async () => {
  const sister = await profiles(pb.transport(s)).create("Sister");
  const k = { url, profile: sister.id };
  const endpoint = `https://push.example.com/${id()}`, keys = { p256dh: "p", auth: "a" };
  const subscribe = (who: { url: string; profile?: string }) => pb.call(who, "collections/push_subscriptions/records", pb.json("POST", { endpoint, keys }));
  const has = async (who: { url: string; profile?: string }) =>
    (await pb.call(who, `collections/push_subscriptions/records?filter=${encodeURIComponent(`endpoint = ${lit(endpoint)}`)}`)).items.length;
  await subscribe(s);
  expect([await has(s), await has(k)]).toEqual([1, 0]);
  await subscribe(k);                                       // the other profile hands it over: the owner's copy goes
  expect([await has(s), await has(k)]).toEqual([0, 1]);
  await expect(subscribe({ url, profile: "nosuchprofile" })).rejects.toBeDefined();   // refused before anything is taken
  expect([await has(s), await has(k)]).toEqual([0, 1]);
  await subscribe(s);                                       // and back
  expect([await has(s), await has(k)]).toEqual([1, 0]);
  await expect(subscribe(s)).rejects.toBeDefined();         // the same profile twice is still one record: the agent patches
  expect(await has(s)).toBe(1);
});

// The owner's profile manages the others: a request acting as `who` (no header: the owner).
const manage = (who: string | undefined, path: string, body: unknown) => {
  const init = pb.json("POST", body);
  return fetch(`${url}/api/${path}`, who ? { ...init, headers: { ...(init.headers as Record<string, string>), "X-Tef-Profile": who } } : init);
};

test("profiles: names are one profile's, whatever the case, on create and on rename", async () => {
  const them = profiles(pb.transport(s));
  const first = await them.create("Twin");
  const dup = await raw("tefnotes/profiles", "POST", { name: " tWIN " });
  expect([dup.status, await dup.json()]).toEqual([400, { error: "There is already a profile called tWIN." }]);
  const other = await them.create("Twin Two");
  const rename = await raw(`tefnotes/profiles/${other.id}`, "POST", { name: "twin" });
  expect([rename.status, await rename.json()]).toEqual([400, { error: "There is already a profile called twin." }]);
  expect((await them.list()).find((p) => p.id === other.id)?.name).toBe("Twin Two");
  expect(await them.change(first.id, { name: "TWIN" })).toMatchObject({ name: "TWIN" });   // itself, by case
  expect(await them.change(first.id, { name: "Twin" })).toMatchObject({ name: "Twin" });
});

test("profiles: the owner's profile resets another's forgotten PIN, and only the owner's", async () => {
  const them = profiles(pb.transport(s));
  const kid = await them.create("Forgetful", "4321");
  const asKid = { url, profile: kid.id }, kidThem = profiles(pb.transport(asKid));
  // Not the owner, the owner as the target, nobody
  const notOwner = await manage(kid.id, `tefnotes/profiles/${kid.id}/reset`, { pin: "" });
  expect([notOwner.status, await notOwner.json()]).toEqual([403, { error: "Only the owner's profile can manage other profiles." }]);
  expect((await manage("owner", "tefnotes/profiles/owner/reset", { pin: "" })).status).toBe(400);
  expect((await manage(undefined, "tefnotes/profiles/owner/reset", { pin: "" })).status).toBe(400);
  expect((await manage(undefined, "tefnotes/profiles/nosuchprofile/reset", { pin: "" })).status).toBe(404);
  expect((await manage(kid.id, "tefnotes/profiles/nosuchprofile/reset", { pin: "" })).status).toBe(403);   // who asks comes first
  expect((await them.list()).find((p) => p.id === kid.id)?.locked).toBe(true);
  // The wrong PINs counted, then reset without knowing the PIN: it unlocks without one, the count is gone
  for (let i = 0; i < 5; i++) expect((await manage(undefined, `tefnotes/profiles/${kid.id}/unlock`, { pin: "0000" })).status).toBe(403);
  expect((await manage(undefined, `tefnotes/profiles/${kid.id}/unlock`, { pin: "4321" })).status).toBe(429);
  expect(await them.reset(kid.id)).toMatchObject({ id: kid.id, name: "Forgetful", locked: false });
  await kidThem.unlock(kid.id, "");
  expect((await them.list()).find((p) => p.id === kid.id)?.locked).toBe(false);
  await them.change(kid.id, { pin: "1111" });                 // a new PIN starts from a clean count
  await them.unlock(kid.id, "1111");
  expect((await manage(undefined, `tefnotes/profiles/${kid.id}/reset`, { pin: "" })).status).toBe(200);   // the owner has no PIN: none asked
  await them.remove(kid.id);
  expect((await them.list()).map((p) => p.id)).not.toContain(kid.id);
});

test("profiles: with the owner's profile locked, managing another needs the owner's PIN", async () => {
  const them = profiles(pb.transport(s));
  const kid = await them.create("Managed", "4321");
  await them.change("owner", { pin: "9876" });
  try {
    for (const op of ["reset", "delete"]) {
      for (const pin of [undefined, "0000"]) {
        const res = await manage(undefined, `tefnotes/profiles/${kid.id}/${op}`, pin === undefined ? {} : { pin });
        expect([op, res.status, await res.json()]).toEqual([op, 403, { error: "That PIN is not this profile's." }]);
      }
    }
    expect((await them.list()).find((p) => p.id === kid.id)).toMatchObject({ locked: true });
    expect(await them.reset(kid.id, "9876")).toMatchObject({ locked: false });   // the owner's PIN, not the kid's; a right one clears the count
    for (let i = 0; i < 5; i++) await manage(undefined, `tefnotes/profiles/${kid.id}/delete`, { pin: "0000" });
    const wait = await manage(undefined, `tefnotes/profiles/${kid.id}/delete`, { pin: "9876" });
    const { error } = await wait.json();
    expect([wait.status, error]).toEqual([429, expect.stringMatching(/^Too many wrong PINs\. Try again in \d+ seconds?\.$/)]);
    expect((await them.list()).map((p) => p.id)).toContain(kid.id);   // nothing was deleted
  } finally {
    // The owner's PIN comes off once its 30 second wait is over (lib/profiles.js WAIT), so the other tests find the owner open
    for (let waited = 0; waited < 40; waited++) {
      const res = await manage(undefined, "tefnotes/profiles/owner", { pin: "", current: "9876" });
      if (res.status === 200) break;
      await Bun.sleep(1_000);
    }
  }
  expect((await them.list()).find((p) => p.id === "owner")?.locked).toBe(false);
}, 60_000);

test("profiles: deleting one erases everything it holds and nothing of the others'", async () => {
  const them = profiles(pb.transport(s));
  const doomed = await them.create("Doomed"), kept = await them.create("Bystander");
  const d = { url, profile: doomed.id }, b = { url, profile: kept.id };
  const png = new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5V8AAAAASUVORK5CYII=", "base64")], { type: "image/png" });
  const photoOwner = (n: { path: string }) => n.path.slice(6, -3);

  // Each of the three holds the same kinds of records
  const fill = async (who: { url: string; profile?: string }, label: string) => {
    const n = await pb.create(who, recordId(), `notes/${id()}.md`, `# ${label}\n`);
    const photo = await pb.attachments.upload(who, photoOwner(n), "pixel.png", png);
    const t = await pb.tasks.create(who, newTask(id(), { title: label }));
    await pb.links.add(who, newLink(id(), { type: "task", id: t.id }, { type: "note", id: n.rec }, "about"));
    await pb.call(who, "collections/lenses/records", pb.json("POST", { name: label, tags: [label] }));
    await pb.call(who, "collections/tags/records", pb.json("POST", { name: label.toLowerCase() }));
    const chat = await pb.call(who, "collections/chats/records", pb.json("POST", { title: label, messages: [] }));
    const file = new FormData();
    file.set("chat", chat.id);
    file.set("name", "chat.png");
    file.set("file", png, "chat.png");
    expect((await fetch(`${url}/api/collections/chat_files/records`, { method: "POST", body: file })).status).toBe(200);
    if (who.profile) await pb.create(who, recordId(), "agent/memory.md", `# ${label}'s memory\n`);   // the owner's was made above
    await pb.call(who, "collections/push_subscriptions/records", pb.json("POST", { endpoint: `https://push.example.com/${id()}`, keys: { p256dh: "p", auth: "a" } }));
    await patchPrefs(prefsRemote(pb.transport(who), who.profile ?? "owner"), { theme: "dawn" });
    return { note: n, photo, chat: chat.id };
  };
  const counts = async (who: { url: string; profile?: string }) => {
    const out: Record<string, number> = {};
    for (const c of ["notes", "tasks", "links", "lenses", "tags", "chats", "push_subscriptions", "prefs"]) {
      out[c] = (await pb.call(who, `collections/${c}/records?perPage=200&skipTotal=1`)).items.length;
    }
    return out;
  };
  const gone = await fill(d, "Doomed"), mine = await fill(s, "Mine"), theirs = await fill(b, "Theirs");
  const before = { owner: await counts(s), kept: await counts(b) };
  expect(await counts(d)).toEqual({ notes: 2, tasks: 1, links: 1, lenses: 1, tags: 1, chats: 1, push_subscriptions: 1, prefs: 1 });

  // Not the profile itself, and the profile's own PIN is no way in
  const own = await manage(doomed.id, `tefnotes/profiles/${doomed.id}/delete`, { pin: "" });
  expect([own.status, (await own.json()).error]).toEqual([403, "Only the owner's profile can manage other profiles."]);
  expect((await manage("owner", "tefnotes/profiles/owner/delete", { pin: "" })).status).toBe(400);
  expect((await manage(undefined, "tefnotes/profiles/nosuchprofile/delete", { pin: "" })).status).toBe(404);
  expect(await counts(d)).toMatchObject({ notes: 2 });

  await them.remove(doomed.id);
  expect((await them.list()).map((p) => p.id)).not.toContain(doomed.id);
  expect((await raw(record("profiles", doomed.id), "GET")).status).toBe(404);
  expect(await counts(d)).toEqual({ notes: 0, tasks: 0, links: 0, lenses: 0, tags: 0, chats: 0, push_subscriptions: 0, prefs: 0 });
  expect(await pb.attachments.list(s, photoOwner(gone.note))).toEqual([]);
  expect((await fetch(photoUrl(s, gone.photo))).status).toBe(404);
  expect((await raw(`collections/chat_files/records?filter=${encodeURIComponent(`chat = '${gone.chat}'`)}`, "GET").then((r) => r.json())).items).toEqual([]);
  expect((await manage(undefined, `tefnotes/profiles/${doomed.id}/delete`, { pin: "" })).status).toBe(404);   // gone: a second one finds none

  // The others' stay whole
  expect({ owner: await counts(s), kept: await counts(b) }).toEqual(before);
  expect(await pb.attachments.list(s, photoOwner(mine.note))).toHaveLength(1);
  expect(await pb.attachments.list(b, photoOwner(theirs.note))).toHaveLength(1);
  expect((await fetch(photoUrl(s, mine.photo))).status).toBe(200);
  expect((await fetch(photoUrl(b, theirs.photo))).status).toBe(200);
  expect((await raw(`collections/chat_files/records?filter=${encodeURIComponent(`chat = '${theirs.chat}'`)}`, "GET").then((r) => r.json())).items).toHaveLength(1);
  expect((await pb.read(b, "agent/memory.md"))?.text).toBe("# Theirs's memory\n");
});
