// Strict lens scoping (hard sandbox), minimal tag inheritance, scoped tagging, per-lens memory, and set_lens across
// Chat, Talk and AI search (POST /agent/find).
import { afterAll, beforeEach, describe, expect, it } from "bun:test";
import { isToolUIPart, readUIMessageStream, type UIMessage, type UIMessageChunk } from "ai";
import { convertArrayToReadableStream, MockLanguageModelV3 } from "ai/test";
import type { Actions } from "@/core/actions";
import { lensMemoryPath, MEMORY, parseNote } from "@/core/notes";
import { newTask } from "@/core/todo";
import { chat } from "../src/agent";
import type { LensScope } from "../src/application/metadata";
import { NoteService } from "../src/application/notes";
import { TaskService } from "../src/application/todo";
import { find } from "../src/find";
import type { model } from "../src/models";
import { Semantic, semantic, useSemantic } from "../src/semantic";
import { talkTurn } from "../src/talkAgent";
import { tools } from "../src/tools";
import { fakePb } from "./fake-pb";

const pb = fakePb();
const prevSemantic = semantic();
afterAll(() => {
  pb.stop();
  useSemantic(prevSemantic);
});

const UNASKED: Partial<Actions> = {
  createTask: "auto", editTask: "auto", deleteTask: "auto",
  createNote: "auto", editNote: "auto", deleteNote: "auto",
  tags: "auto", memory: "auto",
};

type Reply = Awaited<ReturnType<MockLanguageModelV3["doStream"]>>;
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const toolCall = (toolName: string, input: object, id = "call-1"): Reply => ({
  stream: convertArrayToReadableStream([
    { type: "stream-start", warnings: [] },
    { type: "tool-call", toolCallId: id, toolName, input: JSON.stringify(input) },
    { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
  ]),
});
const text = (t: string): Reply => ({
  stream: convertArrayToReadableStream([
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: t }, { type: "text-end", id: "t" },
    { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
  ]),
});

const run = (t: { execute?: (...a: any[]) => any }, input: object, messages: unknown[] = []) =>
  t.execute!(input, { toolCallId: "1", messages });

const WORK_LENS = { id: "lens-work", name: "Work", tags: ["work", "clients"], exclude: ["archive"], accent: "", theme: "" };
const HOME_LENS = { id: "lens-home", name: "Home", tags: ["home"], exclude: [], accent: "", theme: "" };
const HIDE_LENS = { id: "lens-hide", name: "Active", tags: [], exclude: ["archive"], accent: "", theme: "" };

const file = (title: string, body: string, tags: string[] = []) =>
  `---\ntitle: ${title}\ncreated: 2026-10-01\n${tags.length ? `tags: [${tags.join(", ")}]\n` : ""}---\n${body}\n`;

let replies: Reply[] = [], prompts: unknown[] = [], offered: string[][] = [];
const mock = new MockLanguageModelV3({
  doStream: async (o) => {
    prompts.push(o.prompt);
    offered.push((o.tools ?? []).map((t) => t.name));
    return replies.shift()!;
  },
  doGenerate: async (o) => {
    prompts.push(o.prompt);
    const next = replies.shift()!;
    const reader = next.stream.getReader();
    const content: any[] = [];
    let finishReason: any = { unified: "stop", raw: undefined };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.type === "tool-call") content.push({ type: "tool-call", toolCallId: value.toolCallId, toolName: value.toolName, input: value.input });
      if (value.type === "text-delta") content.push({ type: "text", text: value.delta });
      if (value.type === "finish") finishReason = value.finishReason;
    }
    return { content, finishReason, usage, warnings: [] };
  },
});
const pick = (async () => ({ model: mock, providerOptions: {} })) as unknown as typeof model;

async function send(messages: UIMessage[], { id = "chat1", lens = null as string | null, actions = UNASKED as Partial<Actions>, context = undefined as unknown, extra = {} as object } = {}) {
  pb.prefs.length = 0;
  pb.prefs.push({ id: "prefs1", key: "owner", rev: 1, data: { actions, lens } });
  const res = await chat(new Request("http://x/agent/chat", {
    method: "POST",
    body: JSON.stringify({ id, message: messages.at(-1), model: "m", effort: "normal", context, ...extra }),
  }), { url: pb.url }, pick);
  if (res.status !== 200) return { status: res.status, text: await res.text() };
  const chunks = (await res.text()).split("\n").filter((l) => l.startsWith("data: ") && l !== "data: [DONE]").map((l) => JSON.parse(l.slice(6)) as UIMessageChunk);
  const last = messages.at(-1);
  let out: UIMessage | undefined;
  for await (const m of readUIMessageStream({ message: last?.role === "assistant" ? last : undefined, stream: convertArrayToReadableStream(chunks) })) out = m;
  await Bun.sleep(40);
  return { status: 200, message: out! };
}

beforeEach(() => {
  pb.notes.clear(); pb.chats.clear(); pb.tasks.clear(); pb.links.clear(); pb.tags.length = 0; pb.lenses.length = 0; pb.prefs.length = 0;
  replies = []; prompts = []; offered = [];
  pb.chats.set("chat1", { id: "chat1", title: "", messages: null, model: "" });
  pb.lenses.push({ ...WORK_LENS }, { ...HOME_LENS }, { ...HIDE_LENS });
  pb.tags.push(
    { id: "t1", name: "work", color: "blue", description: "", describedBy: "owner" },
    { id: "t2", name: "clients", color: "teal", description: "", describedBy: "owner" },
    { id: "t3", name: "home", color: "green", description: "", describedBy: "owner" },
    { id: "t4", name: "archive", color: "gray", description: "", describedBy: "owner" },
  );
  pb.put("notes/20261001-roadmap.md", file("Q4 Roadmap", "Ship lens scoping for Acme", ["work"]));
  pb.put("notes/20261002-acme.md", file("Acme Brief", "Client brief for Acme", ["clients"]));
  pb.put("notes/20261003-old-work.md", file("Old Work", "Archived Acme notes", ["work", "archive"]));
  pb.put("notes/20261004-groceries.md", file("Groceries", "Buy milk and bread for Acme picnic", ["home"]));
  pb.put(MEMORY, "Owner speaks English and Greek.\n");
  pb.put(lensMemoryPath(WORK_LENS.id), "Primary client is Acme Corp.\n");
  pb.put(lensMemoryPath(HOME_LENS.id), "Dog is named Rex.\n");

  const tWork = { ...newTask("task-work", { title: "Prepare Acme deck", when: "2026-12-06", remind: "10:00", tags: ["work"] }), rev: 1, created: "2026-12-01 10:00:00.000Z", updated: "2026-12-05 10:00:00.000Z" };
  const tHome = { ...newTask("task-home", { title: "Walk Rex", when: "2026-12-06", remind: "10:00", tags: ["home"] }), rev: 1, created: "2026-12-01 10:00:00.000Z", updated: "2026-12-05 10:00:00.000Z" };
  const tArchived = { ...newTask("task-arch", { title: "Old sprint", when: "2026-12-06", tags: ["work", "archive"] }), rev: 1, created: "2026-12-01 10:00:00.000Z", updated: "2026-12-05 10:00:00.000Z" };
  pb.tasks.set(tWork.id, tWork);
  pb.tasks.set(tHome.id, tHome);
  pb.tasks.set(tArchived.id, tArchived);

  // Stand-in semantic embedder that scores every note high so we can prove semantic filtering keeps out-of-lens notes out
  // without forgetting their vectors when switching lenses.
  useSemantic(new Semantic(async (texts) => texts.map(() => new Float32Array([1, 0, 0]))));
});

describe("hard lens sandbox (Option A)", () => {
  it("scopes the prompt's <notes>, <lens>, per-lens memory, and strips out-of-lens <screen> items", async () => {
    const user: UIMessage = { id: "u1", role: "user", parts: [{ type: "text", text: "what do we have?" }] };
    replies = [text("Only work items.")];
    const r = await send([user], {
      lens: WORK_LENS.id,
      context: {
        view: { kind: "home" },
        note: { path: "notes/20261004-groceries.md", title: "Groceries", rev: 1 },
        selection: "Buy milk",
        editable: true,
        task: { id: "task-home", title: "Walk Rex" },
      },
    });
    expect(r.status).toBe(200);
    const p = JSON.stringify(prompts[0]);
    expect(p).toContain("<lens>");
    expect(p).toContain("lens: Work (tags: work, clients; not: archive)");
    expect(p).toContain("Q4 Roadmap");
    expect(p).toContain("Acme Brief");
    expect(p).not.toContain("Old Work");
    expect(p).not.toContain("Groceries");
    expect(p).not.toContain("Buy milk");
    expect(p).not.toContain("Walk Rex");
    // Global memory + active lens memory present; other lens's memory absent
    expect(p).toContain("Owner speaks English and Greek.");
    expect(p).toContain("Primary client is Acme Corp.");
    expect(p).not.toContain("Dog is named Rex.");
    // Selection tools withdrawn because the open note was outside the lens
    expect(offered[0]).not.toContain("replace_selection");
  });

  it("scopes search_notes (words + semantic), list_notes, list_tasks, list_tagged, widgets and refuses out-of-lens reads/writes", async () => {
    const scope: LensScope = { current: { rec: WORK_LENS.id, name: "Work", tags: ["work", "clients"], exclude: ["archive"], accent: null, theme: null } };
    const notes = new NoteService({ url: pb.url }, scope);
    const todo = new TaskService({ url: pb.url }, scope);
    const T = tools(notes, todo, async () => false);

    // Word + semantic search returns only in-lens notes
    const searched = await run(T.search_notes, { query: "Acme" });
    expect(searched.results.map((h: { path: string }) => h.path).sort()).toEqual(["notes/20261001-roadmap.md", "notes/20261002-acme.md"]);

    // Switching lens off later still finds Groceries semantically (vectors were never forgotten!)
    scope.current = null;
    const allSearched = await run(T.search_notes, { query: "Acme" });
    expect(allSearched.results.map((h: { path: string }) => h.path)).toContain("notes/20261004-groceries.md");
    scope.current = { rec: WORK_LENS.id, name: "Work", tags: ["work", "clients"], exclude: ["archive"], accent: null, theme: null };

    // list_notes, list_tasks, widgets strictly scoped
    expect((await run(T.list_notes, { filter: "recent" })).notes.map((n: { path: string }) => n.path).sort())
      .toEqual(["notes/20261001-roadmap.md", "notes/20261002-acme.md"]);
    expect((await run(T.list_tasks, { view: "all" })).tasks.map((t: { id: string }) => t.id)).toEqual(["task-work"]);
    expect((await run(T.show_day, { date: "2026-12-06" })).widget.booked.map((b: { task: { id: string } }) => b.task.id)).toEqual(["task-work"]);
    expect((await run(T.show_review, { days: 7 })).widget.notesAdded).toBe(0);

    // Out-of-lens note/task reads and writes refused with clear errors
    expect((await run(T.read_note, { path: "notes/20261004-groceries.md" })).error).toContain("outside the active lens");
    expect((await run(T.read_note, { path: "notes/20261003-old-work.md" })).error).toContain("outside the active lens");
    expect((await run(T.append_to_note, { path: "notes/20261004-groceries.md", text: "eggs" })).error).toContain("outside the active lens");
    expect((await run(T.delete_note, { path: "notes/20261004-groceries.md" })).error).toContain("outside the active lens");
    expect((await run(T.update_task, { id: "task-home", about: "Walk Rex", title: "x" })).error).toContain("outside the active lens");
    expect((await run(T.complete_task, { id: "task-home", about: "Walk Rex" })).error).toContain("outside the active lens");
    expect((await run(T.delete_task, { id: "task-home", about: "Walk Rex" })).error).toContain("outside the active lens");
    expect((await run(T.set_place, { task: "task-home", name: "Park" })).error).toContain("outside the active lens");

    // Other lens's memory refused; global and active lens memory allowed
    expect((await run(T.read_note, { path: lensMemoryPath(HOME_LENS.id) })).error).toContain("isn't for the active lens");
    expect((await run(T.read_note, { path: lensMemoryPath(WORK_LENS.id) })).text).toContain("Acme Corp");
    expect((await run(T.read_note, { path: MEMORY })).text).toContain("English and Greek");
  });

  it("refuses a note action run on an out-of-lens note", async () => {
    const user: UIMessage = { id: "u1", role: "user", parts: [{ type: "text", text: "tidy" }] };
    const r = await send([user], { lens: WORK_LENS.id, extra: { action: { id: "tidy", note: "notes/20261004-groceries.md" } } });
    expect(r.status).toBe(400);
    expect(r.text).toContain("outside the active lens");
  });
});

describe("scoped tagging and minimal tag inheritance", () => {
  it("scopes list_tags, rejects unrelated/excluded tags, and inherits only the minimal tag needed", async () => {
    const scope: LensScope = { current: { rec: WORK_LENS.id, name: "Work", tags: ["work", "clients"], exclude: ["archive"], accent: null, theme: null } };
    const notes = new NoteService({ url: pb.url }, scope);
    const todo = new TaskService({ url: pb.url }, scope);
    const T = tools(notes, todo, async () => false);

    // list_tags only lists tags allowed in Work
    const listed = await run(T.list_tags, {});
    expect(listed.lens).toBe("Work");
    expect(listed.tags.map((t: { name: string }) => t.name)).toEqual(["clients", "work"]);

    // Creating a note with no tags inherits the lens's first tag ("work")
    const n1 = await run(T.create_note, { title: "Standup", body: "Daily notes" });
    expect(parseNote(n1.saved, pb.notes.get(n1.saved)!.text).tags).toEqual(["work"]);

    // Creating a note with "clients" (already satisfies Work) does NOT redundantly add "work"
    const n2 = await run(T.create_note, { title: "Client Kickoff", body: "Agenda", tags: ["clients"] });
    expect(parseNote(n2.saved, pb.notes.get(n2.saved)!.text).tags).toEqual(["clients"]);

    // Creating a note or task with an unrelated or excluded tag is refused
    expect((await run(T.create_note, { title: "Bad", body: "x", tags: ["home"] })).error).toContain("not allowed in lens");
    expect((await run(T.create_note, { title: "Bad2", body: "x", tags: ["archive"] })).error).toContain("not allowed in lens");
    expect((await run(T.add_task, { title: "Bad task", tags: ["home"] })).error).toContain("not allowed in lens");

    // Creating a task with "clients" keeps minimal ["clients"]; with no tags inherits ["work"]
    const t1 = await run(T.add_task, { title: "Follow up", tags: ["clients"] });
    expect(pb.tasks.get(t1.id)!.tags).toEqual(["clients"]);
    const t2 = await run(T.add_task, { title: "Weekly report" });
    expect(pb.tasks.get(t2.id)!.tags).toEqual(["work"]);

    // Stripping a note or task out of the active lens is refused
    expect((await run(T.set_note_flags, { path: "notes/20261001-roadmap.md", tags: [] })).error).toContain("outside the active lens");
    expect((await run(T.update_task, { id: "task-work", about: "Prepare Acme deck", removeTags: ["work"] })).error).toContain("outside the active lens");
  });

  it("allows any non-excluded tag and adds no tag on create under an exclude-only lens", async () => {
    const scope = { current: { rec: HIDE_LENS.id, name: "Active", tags: [], exclude: ["archive"], accent: null, theme: null } };
    const notes = new NoteService({ url: pb.url }, scope);
    const todo = new TaskService({ url: pb.url }, scope);
    const T = tools(notes, todo, async () => false);

    expect((await run(T.list_tags, {})).tags.map((t: { name: string }) => t.name)).toEqual(["clients", "home", "work"]);
    expect((await run(T.create_note, { title: "Bad", body: "x", tags: ["archive"] })).error).toContain("not allowed in lens");
    const n = await run(T.create_note, { title: "Fresh", body: "Untagged" });
    expect(parseNote(n.saved, pb.notes.get(n.saved)!.text).tags).toEqual([]);
  });
});

describe("per-lens memory updates", () => {
  it("defaults update_memory to the active lens's memory and supports scope: global", async () => {
    const scope: LensScope = { current: { rec: WORK_LENS.id, name: "Work", tags: ["work", "clients"], exclude: ["archive"], accent: null, theme: null } };
    const notes = new NoteService({ url: pb.url }, scope);
    const todo = new TaskService({ url: pb.url }, scope);
    const T = tools(notes, todo, async () => false);

    const r1 = await run(T.update_memory, { rev: 1, text: "Primary client is Acme Corp.\nDemos on Fridays.", why: "note demo day" });
    expect(r1.saved).toBe(lensMemoryPath(WORK_LENS.id));
    expect(pb.notes.get(lensMemoryPath(WORK_LENS.id))!.text).toContain("Demos on Fridays.");
    // Global memory untouched
    expect(pb.notes.get(MEMORY)!.text).toBe("Owner speaks English and Greek.\n");

    const r2 = await run(T.update_memory, { rev: 1, text: "Owner speaks English, Greek and French.", why: "added language", scope: "global" });
    expect(r2.saved).toBe(MEMORY);
    expect(pb.notes.get(MEMORY)!.text).toContain("French");
  });
});

describe("set_lens tool", () => {
  it("switches prefs.lens and immediately re-scopes subsequent tool calls in the same turn", async () => {
    const user: UIMessage = { id: "u1", role: "user", parts: [{ type: "text", text: "switch to Home and read groceries" }] };
    replies = [
      toolCall("set_lens", { name: "Home" }, "c1"),
      toolCall("read_note", { path: "notes/20261004-groceries.md" }, "c2"),
      text("Switched to Home and checked Groceries."),
    ];
    const r = await send([user], { lens: WORK_LENS.id });
    expect(r.status).toBe(200);
    // Server prefs updated to Home lens
    expect(pb.prefs[0].data.lens).toBe(HOME_LENS.id);
    // Step 2 succeeded in reading Groceries now that the lens switched to Home
    const readPart = r.message!.parts.filter(isToolUIPart).find((p) => p.type === "tool-read_note");
    expect(readPart).toMatchObject({ state: "output-available", output: { path: "notes/20261004-groceries.md" } });
  });

  it("turns off the lens when called with null and withdraws set_lens once the turn is tainted", async () => {
    // Taint notes/20261001-roadmap.md
    pb.notes.get("notes/20261001-roadmap.md")!.tainted = true;
    const user: UIMessage = { id: "u1", role: "user", parts: [{ type: "text", text: "read roadmap" }] };
    replies = [
      toolCall("read_note", { path: "notes/20261001-roadmap.md" }, "c1"),
      text("Read it."),
    ];
    const r = await send([user], { lens: WORK_LENS.id });
    expect(r.status).toBe(200);
    expect(offered[0]).toContain("set_lens");
    expect(offered[1]).not.toContain("set_lens");

    // Untainted turn (fresh chat) can turn off the lens
    pb.chats.set("chat2", { id: "chat2", title: "", messages: null, model: "" });
    replies = [toolCall("set_lens", { name: null }, "c2"), text("Lens turned off.")];
    const r2 = await send([{ id: "u2", role: "user", parts: [{ type: "text", text: "turn off lens" }] }], { id: "chat2", lens: WORK_LENS.id });
    expect(r2.status).toBe(200);
    expect(pb.prefs[0].data.lens).toBeNull();
  });
});

describe("Talk and AI search respect the active lens", () => {
  it("Talk turns are scoped to the active lens just like Chat", async () => {
    pb.prefs.push({ id: "prefs1", key: "owner", rev: 1, data: { actions: UNASKED, lens: WORK_LENS.id } });
    const history: any[] = [{ id: "u1", role: "user", parts: [{ type: "text", text: "read groceries" }] }];
    replies = [toolCall("read_note", { path: "notes/20261004-groceries.md" }), text("That's outside Work.")];
    await talkTurn({
      server: { url: pb.url }, pick, model: "m", effort: "normal", page: undefined,
      signal: new AbortController().signal,
      live: () => true,
      messages: () => history,
      show: (m) => { const i = history.findIndex((x) => x.id === m.id); if (i >= 0) history[i] = m; else history.push(m); },
      words: () => {}, pause: () => {}, answer: async () => null,
    });
    const readPart = history.at(-1).parts.filter(isToolUIPart).find((p: any) => p.type === "tool-read_note");
    expect(readPart.output.error).toContain("outside the active lens");
    expect(JSON.stringify(prompts[0])).toContain("Primary client is Acme Corp.");
    expect(JSON.stringify(prompts[0])).not.toContain("Groceries");
  });

  it("POST /agent/find returns only in-lens notes and tasks", async () => {
    pb.prefs.push({ id: "prefs1", key: "owner", rev: 1, data: { actions: UNASKED, lens: WORK_LENS.id } });
    replies = [toolCall("answer", {
      notes: [
        { path: "notes/20261001-roadmap.md", why: "work" },
        { path: "notes/20261004-groceries.md", why: "home" },
      ],
      tasks: [
        { id: "task-work", why: "work" },
        { id: "task-home", why: "home" },
      ],
    })];
    const res = await find(new Request("http://x/agent/find", { method: "POST", body: JSON.stringify({ q: "Acme" }) }), { url: pb.url }, pick);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      notes: [{ path: "notes/20261001-roadmap.md", why: "work" }],
      tasks: [{ id: "task-work", why: "work" }],
    });
  });
});
