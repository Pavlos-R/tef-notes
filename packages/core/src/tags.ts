// Tags. A tag *definition* (name, badge colour, a hint for the AI) is a record in `tags` on the server; a note's own
// tags are its frontmatter `tags:` line, copied into the `tags` column by noteColumns like every flag. Deleting a
// definition leaves notes alone; renaming a tag is the server's (record-protocol.ts `tags.rename`), so every item carrying it follows. The server tags notes itself (its `autotagged` column);
// a client's own tag edits go through applyTags. The calls to the server: record-protocol.ts `tags`.
import type { Lens } from "./lens";
import { fold, parseNote, withFlags, type Color } from "./notes";
import type { Task } from "./todo";

/** `describedBy`: who wrote the description (the server's column): only "owner" is the owner's own words; the auto-tagger's ("auto")
 *  and the chat agent's ("agent") are text a model wrote, which a reader that acts on it must not trust. Unset: none written. */
export type TagDef = { rec: string; name: string; color?: Color; description: string; describedBy?: string };
/** What a form edits: everything but the record id, and the mark the server sets. */
export type TagFields = Omit<TagDef, "rec" | "describedBy">;
/** The writer of a description change that isn't the owner's, sent as `describedBy` (the server would otherwise stamp "owner"). */
export type TagMark = "agent";

// ---- definitions

/** A `tags` record as a TagDef; the web app's transport maps its own responses through this. */
export const tagDef = (r: any): TagDef => ({ rec: r.id, name: r.name, color: r.color || undefined, description: r.description ?? "", describedBy: r.describedBy || undefined });

/** A TagDef's columns, as the server stores them: no colour is the empty select. `mark`: who wrote the description when it isn't
 *  the owner; sent only with a description, so a definition changed without one keeps the mark of what it has. */
export const tagColumns = (t: TagFields, mark?: TagMark) =>
  ({ name: t.name.trim(), color: t.color ?? "", description: t.description.trim(), ...(mark && t.description.trim() ? { describedBy: mark } : {}) });

/** What a rename did (server/pb_hooks/tags.pb.js): the name the items carry now, how many records changed, and whether
 *  `to` was a tag already, which the renamed one merged into. */
export type Renamed = { tag: string; notes: number; tasks: number; lenses: number; merged: boolean };

// ---- descriptions written from the notes

// The server writes a tag's description from the notes that carry it (server/pb_hooks/tags.pb.js, its model) and saves
// nothing: the editor shows it, and it is saved with the tag as any edit is.
export type Described = { tag: string; description: string };

// ---- a task being typed

// The server's JEV guesses a draft task's tags (server/pb_hooks/autotag.pb.js, POST /api/tefnotes/tags/guess) and saves
// nothing: the new-task forms ask GUESS_DELAY after the typing stops and show the answer on the draft. Once the task is
// saved its tags are what the form held; the server never tags a task by itself.
export const GUESS_DELAY = 800;
const GUESS_MIN = 3;

/** The draft's tags once a new guess is in: the ones put on by hand (`tags` less the previous guess, `before`), then
 *  the new guess less what was taken off by hand (`dismissed`), each once (case and tonos folded). */
export function liveTags(tags: string[], before: string[], guessed: string[], dismissed: string[]): string[] {
  const hand = tags.filter((t) => !before.some((b) => same(b, t)));
  return [...hand, ...guessed.filter((g) => !hand.some((h) => same(h, g)) && !dismissed.some((d) => same(d, g)))];
}

type Guess = (draft: { title: string; notes: string }, signal: AbortSignal) => Promise<string[]>;

/** A debounced guesser for one form, over `guess` (record-protocol.ts `tags.guess` over a client's transport):
 *  `update(title, notes)` on every keystroke asks GUESS_DELAY after the last one, skips a draft already asked about or
 *  too short (under 3 characters of title), and cancels a request still running, so an older answer never lands after a
 *  newer one. Each answer reaches the form as `apply(tags => next)` (liveTags: hand-added tags kept, the previous guess
 *  replaced); `dismiss(name)` when one is taken off by hand, so no later guess brings it back. A failure is dropped (the
 *  tags stay). `stop()` when the form closes: nothing lands after it. */
export function tagGuesser(guess: Guess, apply: (next: (tags: string[]) => string[]) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined, ctl: AbortController | undefined, asked = "", before: string[] = [];
  const dismissed: string[] = [];
  const stop = () => { clearTimeout(timer); ctl?.abort(); };
  const dismiss = (name: string) => { if (!dismissed.some((d) => same(d, name))) dismissed.push(name); };
  const update = (title: string, notes: string) => {
    const draft = { title: title.trim(), notes: notes.trim() }, key = `${draft.title}\u0000${draft.notes}`;
    clearTimeout(timer);
    if (draft.title.length < GUESS_MIN || key === asked) return;
    timer = setTimeout(() => {
      ctl?.abort();
      const mine = (ctl = new AbortController());
      asked = key;
      guess(draft, mine.signal).then((guessed) => {
        if (mine.signal.aborted) return;
        const prev = before;
        before = guessed;
        apply((tags) => liveTags(tags, prev, guessed, dismissed));
      }, () => { if (asked === key) asked = ""; });
    }, GUESS_DELAY);
  };
  return { update, dismiss, stop };
}

// ---- on a note

const same = (a: string, b: string) => fold(a) === fold(b);

/** `text` with `names` added to its tags (ignoring case, already-there ones skipped, order kept) and `remove` taken
 *  off. Returns `text` itself when nothing changes. The caller writes it through the normal rev path. */
export function applyTags(path: string, text: string, add: string[], remove: string[] = []): string {
  const have = parseNote(path, text).tags;
  const next = have.filter((t) => !remove.some((r) => same(r, t)));
  for (const n of add.map((a) => a.trim()).filter(Boolean)) if (!next.some((t) => same(t, n))) next.push(n);
  return next.length === have.length && next.every((t, i) => t === have[i]) ? text : withFlags(path, text, { tags: next });
}

/** `tags` with `name` moved before (or `after`) `over` (case and tonos folded); unchanged when either is missing or they are the same. */
export function movedTag(tags: readonly string[], name: string, over: string, after: boolean): string[] {
  const from = tags.findIndex((t) => same(t, name)), toOver = tags.findIndex((t) => same(t, over));
  if (from < 0 || toOver < 0 || from === toOver) return [...tags];
  const moving = tags[from];
  const rest = tags.filter((_, i) => i !== from);
  const at = rest.findIndex((t) => same(t, over)) + (after ? 1 : 0);
  return [...rest.slice(0, at), moving, ...rest.slice(at)];
}

/** `text` with `name` moved before (or `after`) `over` in its `tags:` list. Returns `text` itself when the order doesn't change. */
export function reorderTags(path: string, text: string, name: string, over: string, after: boolean): string {
  const have = parseNote(path, text).tags;
  const next = movedTag(have, name, over, after);
  return next.every((t, i) => t === have[i]) ? text : withFlags(path, text, { tags: next });
}

/** A search box's text split into `#tag` words and the rest: `#home keys` → tags ["home"], text "keys". A lone `#`
 *  (a tag about to be typed) is neither. */
export function parseTagQuery(q: string): { tags: string[]; text: string } {
  const tags: string[] = [], rest: string[] = [];
  for (const w of q.trim().split(/\s+/).filter(Boolean)) {
    if (w === "#") continue;
    if (w.startsWith("#")) tags.push(w.slice(1)); else rest.push(w);
  }
  return { tags, text: rest.join(" ") };
}

/** The `#word` a search box ends in, without the `#` ("" for a bare one): the tag still being typed, for autocomplete.
 *  null when the text doesn't end in one (a space after it finishes it). */
export const typingTag = (q: string): string | null => /(?:^|\s)#(\S*)$/.exec(q)?.[1] ?? null;

/** `q` without the tag being typed. */
export const dropTyping = (q: string): string => q.replace(/(^|\s)#\S*$/, "$1");

/** A search box's finished `#tag` words (one followed by a space) taken out of its text, to become chips:
 *  `#home keys #ke` → done ["home"], text "keys #ke". */
export function absorbTags(q: string): { done: string[]; text: string } {
  const done: string[] = [];
  const text = q.replace(/(^|\s)#(\S+)(?=\s)/g, (_, pre: string, name: string) => { done.push(name); return pre; });
  return { done, text: done.length ? text.replace(/^\s+/, "").replace(/\s{2,}/g, " ") : text };
}

/** Every tag name one could pick: the definitions, then the others notes carry (`used`: each note's tags). One entry per
 *  name ignoring case and tonos, spelt as first seen; others in use are sorted. */
export function allTagNames(defs: TagDef[], used: string[][]): string[] {
  const seen = new Map<string, string>();
  for (const d of defs) if (!seen.has(fold(d.name))) seen.set(fold(d.name), d.name);
  const extra = new Map<string, string>();
  for (const t of used.flat()) { const k = fold(t); if (!seen.has(k) && !extra.has(k)) extra.set(k, t); }
  return [...seen.values(), ...[...extra.values()].sort((a, b) => a.localeCompare(b))];
}

/** Tags notes and tasks carry (`used`: each item's tags) that have no definition, with how many items carry each: listed
 *  among Settings' tags, editable like the rest. One entry per name ignoring case and tonos, spelt as first seen, sorted by name. */
export function undefinedTags(defs: TagDef[], used: string[][]): { name: string; count: number }[] {
  const known = new Set(defs.map((d) => fold(d.name)));
  const out = new Map<string, { name: string; count: number }>();
  for (const tags of used) for (const k of new Set(tags.map(fold))) {
    if (known.has(k)) continue;
    const e = out.get(k);
    if (e) e.count++; else out.set(k, { name: tags.find((t) => fold(t) === k) ?? k, count: 1 });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** `names` matching what is typed (a `#` optional): prefix matches first, then names that contain it; those in
 *  `have` left out. Empty typing offers the first `limit`. */
export function suggestTags(names: string[], typed: string, have: string[] = [], limit = 8): string[] {
  const w = fold(typed.trim().replace(/^#/, ""));
  const open = names.filter((n) => !have.some((h) => same(h, n)));
  if (!w) return open.slice(0, limit);
  return [...open.filter((n) => fold(n).startsWith(w)), ...open.filter((n) => !fold(n).startsWith(w) && fold(n).includes(w))].slice(0, limit);
}

/** Whether a note's tags satisfy every wanted one, folded (case, Greek tonos). `exact` for a chosen filter; without
 *  it a wanted word is a prefix, for a `#ho` still being typed. */
export const matchesTags = (noteTags: string[], wanted: string[], exact = false) =>
  wanted.every((w) => noteTags.some((t) => (exact ? fold(t) === fold(w) : fold(t).startsWith(fold(w)))));

/** Tasks a search matches: every word in its title, notes or tags (folded), and every `#tag` typed (a prefix). */
export function matchesTask(q: string): (task: Task) => boolean {
  const { tags, text } = parseTagQuery(q);
  const words = fold(text).split(/\s+/).filter(Boolean);
  return (task) => matchesTags(task.tags, tags) && words.every((word) => fold(`${task.title}\n${task.notes}\n${task.tags.join(" ")}`).includes(word));
}

/** A tag definition's own colour, or undefined when it has none. */
const defColor = (defs: readonly TagDef[], name: string): Color | undefined =>
  defs.find((d) => same(d.name, name))?.color;

/** A definition's colour, or gray: what a badge is painted with. */
export const tagColor = (defs: readonly TagDef[], name: string): Color =>
  defColor(defs, name) ?? "gray";

/** A definition's description, trimmed, or empty when the tag is undefined or has none. */
export const tagDescription = (defs: readonly TagDef[], name: string): string =>
  (name ? defs.find((d) => same(d.name, name))?.description.trim() : undefined) ?? "";

/** A note's tile colour, derived from its tags (never stored on the note):
 *  - with an active lens that includes tags, the first coloured tag on the note that belongs to the lens wins;
 *  - otherwise (no lens, an exclude-only lens, or no matching lens tag has a colour), the note's first coloured tag wins;
 *  - undefined when none of the note's tags has a colour (the tile stays neutral). */
export function noteColor(tags: readonly string[], defs: readonly TagDef[], lens?: Pick<Lens, "tags"> | null): Color | undefined {
  if (lens?.tags.length) {
    for (const t of tags) {
      if (!lens.tags.some((lt) => same(lt, t))) continue;
      const c = defColor(defs, t);
      if (c) return c;
    }
  }
  for (const t of tags) {
    const c = defColor(defs, t);
    if (c) return c;
  }
  return undefined;
}
