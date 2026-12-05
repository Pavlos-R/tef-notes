// Request-scoped task operations over the shared transport and pure core task rules.
// Listings and links are cached until a write. Writes carry the revision read and retry the edit
// on a fresh record after a conflict. Taint is persisted in the same write and never cleared.
// Completion and recurrence use core/todo; links are idempotent and have no revision.
import { itemId, recordId } from "@/core/client/ids";
import * as pb from "@/core/client/pocketbase";
import { inLens, type Lens } from "@/core/lens";
import { Conflict } from "@/core/record-contracts";
import { addItem, complete, nextOrder, newTask, patchTask, removeItem, reopen, retagTask, setItem, taskOf, type Task, type TaskPatch } from "@/core/todo";
import { localDay } from "@/core/days";
import { linksForNextRound, linksFrom, newLink, notesOfTask, type Link, type LinkEnd } from "@/core/record-links";
import type { Server } from "@/core/server-urls";
import { time, type LensScope, type Stamp } from "./metadata";

/** What a write hands back: the kind of record (a task), its id, the rev it is at now, and its current record (none for a delete). `next`: the id of a repeating task's next round. `unchanged`: nothing had to be written. */
export type TaskSaved =
  | { saved: "task"; id: string; rev: number; task?: Task; next?: string; unchanged?: true }
  | { error: string };

/** What addTasks hands back: the ids and records of the new tasks, in order. */
export type TaskBatch = { saved: "tasks"; ids: string[]; tasks: Task[] } | { error: string };

const TRIES = 3, PAGE = 500;

export type Edit<T> = (cur: T) => T;

/** What an item of a task's checklist is told by: ids from list_tasks. */
export type ChecklistOps = {
  add?: string[]; set?: { id: string; text?: string; done?: boolean }[]; remove?: string[];
};

/** `t` with the checklist ops applied: removed, then changed, then added at the end. An id no item has throws. */
export function checklistEdit(t: Task, ops: ChecklistOps): Task {
  let n = t;
  for (const id of [...(ops.remove ?? []), ...(ops.set ?? []).map((s) => s.id)])
    if (!n.checklist.some((i) => i.id === id)) throw new Error(`No checklist item ${id} in “${t.title}”. list_tasks has the ids.`);
  for (const id of ops.remove ?? []) n = removeItem(n, id);
  for (const { id, ...p } of ops.set ?? []) n = setItem(n, id, p);
  for (const text of ops.add ?? []) n = addItem(n, text, itemId);
  return n;
}

const taskEnd = (id: string): LinkEnd => ({ type: "task", id });

export class TaskService {
  private rows?: Promise<Task[]>;
  private linkRows?: Promise<Link[]>;
  private times?: Promise<Map<string, Stamp>>;
  constructor(readonly server: Server, private readonly scope: LensScope = { current: null }) {}

  /** The active lens scoping this request, or null for the unfiltered workspace. */
  get lens(): Lens | null { return this.scope.current; }

  private reload() { this.rows = undefined; this.linkRows = undefined; this.times = undefined; }

  /** Every task on the server, unfiltered (for ordering and out-of-lens checks). */
  private allTasks() { return (this.rows ??= pb.tasks.list(this.server)); }

  /** Every link (list_tasks reads a task's notes from them). */
  links() { return (this.linkRows ??= pb.links.list(this.server)); }
  /** The record ids of the notes a task is about. */
  async notesOf(id: string) { return notesOfTask(await this.links(), id); }

  /** Tasks visible under the active lens (all tasks when no lens is on). */
  async tasks() {
    const all = await this.allTasks();
    return this.lens ? all.filter((t) => inLens(this.lens, t)) : all;
  }
  /** The active lens if task `id` exists outside it; null otherwise. */
  async outsideLens(id: string): Promise<Lens | null> {
    if (!this.lens) return null;
    const t = (await this.allTasks()).find((x) => x.id === id);
    return t && !inLens(this.lens, t) ? this.lens : null;
  }
  /** Every task's `created` and `updated` on the server, by id: columns of the server's own, which the core's Task leaves out
   *  (the review reads how long a task has gone unchanged). */
  stamps() {
    return (this.times ??= (async () => {
      const out = new Map<string, Stamp>();
      for (let page = 1; ; page++) {
        const j = await pb.call(this.server, `collections/tasks/records?fields=id,created,updated&perPage=${PAGE}&page=${page}&skipTotal=1`);
        for (const r of j.items) out.set(r.id, { created: time(r.created), updated: time(r.updated) });
        if (j.items.length < PAGE) return out;
      }
    })());
  }
  async task(id: string) { return (await this.tasks()).find((t) => t.id === id); }

  /** Snapshot for the write result; release the listing so the next read sees intervening changes. */
  private async snapshot(id: string) {
    const task = await this.task(id);
    this.reload();
    return task ? { task } : {};
  }

  /** The ids of the tasks written with web text in view. */
  async tainted(): Promise<Set<string>> {
    return new Set((await pb.tasks.list(this.server, { filter: "tainted = true" })).map((r) => r.id));
  }

  /** `edit(the record as it is now)` written over the rev it was read at; a refusal re-reads and redoes it. `edit`
   *  throwing is the format refusing it (a day that isn't one): the message comes back as the result. The same record
   *  back means there is nothing to write. */
  private async change(id: string, edit: Edit<Task>, taint: boolean): Promise<TaskSaved> {
    for (let i = 0; i < TRIES; i++) {
      const cur = await pb.tasks.get(this.server, id);
      if (!cur) { this.reload(); return { error: `No task ${id}: it was deleted meanwhile.` }; }
      const was = taskOf(cur);
      let next: Task;
      try { next = edit(was); } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
      if (next === was) return { saved: "task", id, rev: cur.rev, ...(await this.snapshot(id)), unchanged: true };
      try {
        const fields: Task & { tainted?: true } = taint ? { ...next, tainted: true } : next;
        const r = await pb.tasks.update(this.server, id, cur.rev, fields);
        this.reload();
        return r ? { saved: "task", id, rev: r.rev, ...(await this.snapshot(id)) } : { error: `No task ${id}: it was deleted meanwhile.` };
      } catch (e) {
        if (!(e instanceof Conflict)) throw e;
      }
    }
    return { error: "The task keeps changing under this edit; try again in a moment." };
  }

  /** A new record under an id of its own (`id`, made here when not given), sent again when no answer came back (pb.tasks.create:
   *  the id is held once, so a repeat that finds it taken is the earlier send having landed). Its id and the rev it is at. */
  private async insert(make: (id: string) => Task, taint: boolean, id = recordId()): Promise<{ id: string; rev: number } | { error: string }> {
    let r: Task & { tainted?: true };
    try { r = make(id); if (taint) r = { ...r, tainted: true }; } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
    try {
      const saved = await pb.tasks.create(this.server, r);
      return { id: saved.id, rev: saved.rev };
    } catch (e) {
      if (e instanceof Conflict) return { error: "Couldn't save the new task: its id is taken. Try again." };
      throw e;
    }
  }

  /** A new record, with its saved snapshot. */
  private async create(make: (id: string) => Task, taint: boolean, id?: string): Promise<TaskSaved> {
    const r = await this.insert(make, taint, id);
    if ("error" in r) return r;
    this.reload();
    return { saved: "task", id: r.id, rev: r.rev, ...(await this.snapshot(r.id)) };
  }

  /** The task `id` linked to (`about`) each note of `link` (record ids; one it is linked to already stays as it is), and
   *  unlinked from each of `unlink`. Null when done, or what failed (a note deleted meanwhile). */
  private async relink(id: string, link: string[], unlink: string[]): Promise<string | null> {
    try {
      const had = linksFrom(await this.links(), taskEnd(id), "about");
      for (const rec of link) await pb.links.add(this.server, newLink(recordId(), taskEnd(id), { type: "note", id: rec }, "about"));
      for (const l of had) if (l.to.type === "note" && unlink.includes(l.to.id)) await pb.links.remove(this.server, l.id);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    } finally {
      this.linkRows = undefined;
    }
  }

  /** A new open task after the last one, linked to the notes `about` (record ids). `id`: the record id the caller made for it
   *  (a companion's outbox names a task before it is sent): a repeat of the same id is the same task, never a second one. */
  async addTask(fields: TaskPatch & { title: string }, checklist: string[] = [], taint = false, about: string[] = [], id?: string): Promise<TaskSaved> {
    const order = nextOrder(await this.allTasks());
    const r = await this.create((rec) => checklistEdit(newTask(rec, { ...fields, order }), { add: checklist }), taint, id);
    if ("error" in r || !about.length) return r;
    const why = await this.relink(r.id, about, []);
    return why ? { error: `Added the task (${r.id}), but it wasn't linked to its note: ${why}` } : r;
  }

  /** Several new open tasks after the last one, in the order given, each a record of its own (created one by one: a
   *  failure part way leaves the earlier ones, and the error says which). */
  async addTasks(items: { fields: TaskPatch & { title: string }; checklist: string[] }[], taint = false): Promise<TaskBatch> {
    const first = nextOrder(await this.allTasks());
    const ids: string[] = [];
    for (const [n, { fields, checklist }] of items.entries()) {
      const r = await this.insert((id) => checklistEdit(newTask(id, { ...fields, order: first + n }), { add: checklist }), taint);
      if ("error" in r) {
        this.reload();
        return { error: `Added ${ids.length} of ${items.length} tasks, then “${fields.title}” failed: ${r.error}${ids.length ? ` Added: ${ids.join(", ")}.` : ""}` };
      }
      ids.push(r.id);
    }
    this.reload();
    const tasks = (await Promise.all(ids.map((id) => this.task(id)))).filter((t): t is Task => !!t);
    this.reload();
    return { saved: "tasks", ids, tasks };
  }

  /** The task changed by `edit`, then linked to the notes of `link` and unlinked from those of `unlink` (record ids). */
  async editTask(id: string, edit: Edit<Task>, taint = false, link: string[] = [], unlink: string[] = []): Promise<TaskSaved> {
    const r = await this.change(id, edit, taint);
    if ("error" in r || (!link.length && !unlink.length)) return r;
    const why = await this.relink(id, link, unlink);
    if (why) return { error: `${r.unchanged ? "The task's" : "Changed the task, but its"} notes weren't relinked: ${why}` };
    const { unchanged: _, ...written } = r;
    return written;
  }

  /** Tick or untick. A repeating task is done as it is and its next round made as a record of its own, after the
   *  tick has landed (so a retried tick never makes two). */
  async completeTask(id: string, done: boolean, taint = false): Promise<TaskSaved> {
    let next: Task | undefined;
    const r = await this.change(id, (t) => {
      next = undefined;
      if (!done) return t.done ? reopen(t) : t;
      const c = complete(t, localDay(Date.now()), recordId);
      next = c.next;
      return c.task;
    }, taint);
    if (!next || "error" in r) return r;
    const made = await this.create((nid) => ({ ...next!, id: nid }), taint);
    if ("error" in made) return { error: `Ticked, but its next round wasn't made: ${made.error}` };
    try {
      for (const l of linksForNextRound(await this.links(), id, made.id, recordId)) await pb.links.add(this.server, l);
    } catch (e) {
      return { error: `Ticked, and its next round made (${made.id}), but not linked to its notes: ${e instanceof Error ? e.message : String(e)}` };
    } finally {
      this.linkRows = undefined;
    }
    return { ...r, next: made.id };
  }

  /** Gone, unless it moved on since it was read (then the delete is tried again on the new rev: it is the same wish). */
  async deleteTask(id: string): Promise<TaskSaved> {
    for (let i = 0; i < TRIES; i++) {
      const cur = await pb.tasks.get(this.server, id);
      if (!cur) { this.reload(); return { error: `No task ${id}.` }; }
      try {
        await pb.tasks.remove(this.server, id, cur.rev);
        this.reload();
        return { saved: "task", id, rev: cur.rev };
      } catch (e) {
        if (!(e instanceof Conflict)) throw e;
      }
    }
    return { error: "The task keeps changing; try again in a moment." };
  }
}

/** Tags to put on a task and to take off it (by name, ignoring case). */
export type TagOps = { add: string[]; remove: string[] };

/** The edit a task patch is, on the record: patchTask, then the checklist ops, then the tags put on and taken off. */
export const taskEdit = (patch: TaskPatch, ops: ChecklistOps = {}, tags: TagOps = { add: [], remove: [] }): Edit<Task> =>
  (t) => retagTask(checklistEdit(patchTask(t, patch), ops), tags.add, tags.remove);
