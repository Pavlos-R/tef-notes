// Shared record and error contracts. No transport or platform dependencies.
import { parseNote, reconcile, type NoteKind } from "./notes";
export type Entry = { rec: string; path: string; rev: number };
export type Remote = Entry & { text: string; kind: NoteKind };
export type Listed = Entry & { kind: NoteKind };
export type Versioned<T> = T & { rev: number };
export type RevEntry = { id: string; rev: number };
export type Mark = { tainted?: true };
/** A stale rev, or a create whose unique name (path, record id, photo name) the server holds already. Re-read and settle. */
export class Conflict extends Error {}
/** The record is not there, or one a write names is not (a link to a note deleted meanwhile). Nothing to retry. */
export class Gone extends Error {}
/** The server answered and will refuse the same request again: it has to change before it is sent once more. */
export class Refused extends Error {}
/** No answer to act on: nothing answered (the network, a timeout), or the server is failing for now. Worth trying later. */
export class Unavailable extends Error {
  /** `unsent`: the request never left (a browser offline), so a write it carried can't have landed. */
  constructor(message?: string, readonly unsent = false) { super(message); }
}

/** Map only conflicts; callers retain their native HTTP error for every other failure. */
export function conflictOf(status: number | undefined, body: any, what: string): Conflict | undefined {
  const taken = (f: string) => body?.data?.[f]?.code === "validation_not_unique";
  if (status === 409 || (status === 400 && ["path", "note", "name", "id"].some(taken))) return new Conflict(what);
}

/** A PocketBase filter literal, including backslash and quote escaping. */
export const lit = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** A filter literal for `~` that matches `v` as plain text, wherever it sits. PocketBase wraps a `~` value in `%` and escapes
 *  its `%`, `_` and `\` only when the value holds no unescaped `%`; with one it is a raw LIKE pattern, so a typed `100%` finds
 *  "100" followed by anything, not a percent sign. Escaping them here keeps every case literal: a character already
 *  escaped is left alone (github.com/pocketbase/pocketbase tools/search/filter.go `wrapLikeParams`). */
export const likeLit = (v: string) => lit(v.replace(/[\\%_]/g, "\\$&"));

/** Only client-owned columns: a PATCH preserves the server's tagging state and immutable kind. */
export function noteColumns(path: string, text: string) {
  const n = parseNote(path, text);
  return { path, text, title: n.title, day: /^\d{4}-\d{2}-\d{2}$/.test(n.created) ? n.created : "", pinned: n.pinned,
    archived: n.archived, tags: n.tags };
}


/** What the server said went wrong, in words to show: a TEF Notes route's `{ error }` (every one answers a failure so,
 *  server/pb_hooks/lib/http.js), else PocketBase's own record API's `{ message }`; null when the body says neither. The one
 *  reader of a server's failure, for every client (web, CLI, extension). */
export function serverError(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const { error, message } = body as { error?: unknown; message?: unknown };
  if (typeof error === "string" && error.trim()) return error;
  return typeof message === "string" && message.trim() ? message : null;
}

/** Whether a write of `mine` over the text `base`, whose answer was lost and which the note has moved on from (a newer rev),
 *  landed: the note now (`now`) is `mine`, or already holds `mine`'s change (folding it in changes nothing). Called only once the
 *  rev has moved: at the rev the write was based on, the write did not land. */
export const landed = (base: string, mine: string, now: string): boolean => now === mine || reconcile(base, mine, now) === now;
