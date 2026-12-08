// Which profile this browser is on (core/profiles.ts), read once when the page loads: every request names it (services/api.ts,
// the assistant's transport, Talk's socket, the realtime feed), and this browser keeps each profile's local copy, query cache,
// preferences and dock apart (`own`). Switching writes it and reloads the page (lib/profile-leave.ts), and every other tab
// follows: nothing opened under one profile is left running under another. Locking the profile reloads its other tabs to the
// PIN pad the same way, and a list of the server's profiles kept in one tab reaches the others. No UI here: the local copy loads this module.
//
// A locked profile opens in a tab once its PIN is given (components/profile-gate.tsx), until the tab closes or it is locked. It
// is a lock on the app, not on the data: what this browser keeps of a profile stays in its storage, and the server answers
// anyone who names the profile (SECURITY.md).
import { COLORS, type Color } from "@/core/notes";
import { isProfileId, OWNER_PROFILE, type Profile } from "@/core/profiles";
import { STORAGE } from "./storage-keys";

/** This tab's opened profile (sessionStorage: it goes with the tab). */
const OPENED = "tefnotes.opened";

const get = (s: () => Storage, k: string) => { try { return s().getItem(k); } catch { return null; } };
const put = (s: () => Storage, k: string, v: string | null) => {
  try { if (v === null) s().removeItem(k); else s().setItem(k, v); } catch { /* refused: lasts as long as the page */ }
};

const stored = get(() => localStorage, STORAGE.profile);
/** The profile this page is on. */
export const PROFILE = stored && isProfileId(stored) ? stored : OWNER_PROFILE;
/** Whether this page counts as chosen: one was chosen in this browser, or the page has shown the app (`settled`). */
let chosen = stored !== null;

/** A storage name as this profile's own: the owner's as before profiles, another's with `@<id>` after it. */
export const own = <K extends string>(name: K): K | `${K}@${string}` => (PROFILE === OWNER_PROFILE ? name : `${name}@${PROFILE}`);

/** The server's profiles as last read here; null before they ever were. */
function readProfiles(): Profile[] | null {
  try {
    const v = JSON.parse(get(() => localStorage, STORAGE.profiles) ?? "null");
    return Array.isArray(v) ? v.filter((p) => p && typeof p.id === "string" && typeof p.name === "string").map((p) => ({ id: p.id, name: p.name, locked: p.locked === true, color: String(p.color ?? ""), picture: String(p.picture ?? "") })) : null;
  } catch { return null; }
}
let known = readProfiles();
const watchers = new Set<() => void>();
export const knownProfiles = () => known;
/** Calls `f` whenever the profiles are kept anew; returns the way to stop (useSyncExternalStore's shape). */
export const watchProfiles = (f: () => void) => { watchers.add(f); return () => void watchers.delete(f); };
export function keepProfiles(list: Profile[]) {
  put(() => localStorage, STORAGE.profiles, JSON.stringify(list));
  known = list;
  for (const f of watchers) f();
}
/** The kept list as another tab left it. */
function takeProfiles() {
  known = readProfiles();
  for (const f of watchers) f();
}

/** What a profile is called to a screen reader, where its face is only a picture: its name, and that it asks for a PIN. */
export const profileLabel = (p: Profile) => (p.locked ? `${p.name}, locked` : p.name);

const TONES = COLORS.filter((c) => c !== "gray");
/** The colour a profile wears (components/profile-avatar.tsx): its own, else one its id picks. */
export const toneOf = (p: Profile): Color =>
  (COLORS as readonly string[]).includes(p.color) ? (p.color as Color) : TONES[[...p.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length];

/** What the page shows: the app, the picker, or the PIN pad of this page's profile. `list`: the profiles (null: not known). */
export function gate(list: Profile[] | null, opened: boolean, isChosen = chosen, profile = PROFILE): "app" | "pick" | "pin" {
  if (!list) return "app";                                   // a server never reached from here: nothing here to lock
  const me = list.find((p) => p.id === profile);
  if (!me || (!isChosen && list.length > 1)) return "pick";
  return me.locked && !opened ? "pin" : "app";
}

/** The server's list is in (or out of reach) and the page shows `shows`. Once that is the app, the page counts as chosen, so
 *  a profile added in Settings never sends it to the picker; nothing is written, so a later load of a browser that never
 *  chose still asks once the server has several. */
export function settled(shows: ReturnType<typeof gate>) {
  if (shows === "app") chosen = true;
}

let open = get(() => sessionStorage, OPENED) === PROFILE;
const openers = new Set<() => void>();
/** Whether this tab has opened this page's profile. */
export const opened = () => open;
/** Calls `f` when this tab opens its profile (useSyncExternalStore's shape). */
export const watchOpened = (f: () => void) => { openers.add(f); return () => void openers.delete(f); };
/** This tab's profile opened (its PIN was given, or set here), without a reload: the gate shows the app. Call it before
 *  keeping a list that locks the profile, so no frame shows the pad. */
export function markOpened() {
  put(() => sessionStorage, OPENED, PROFILE);
  open = true;
  for (const f of openers) f();
}

/** This profile's other tabs are told it is locked: each drops its opened mark and reloads to the PIN pad. The stamp is taken
 *  off at once; only the storage event it raises matters, and that reaches the other tabs, never this one. */
export function lockOthers() {
  const key = own(STORAGE.locked);
  put(() => localStorage, key, String(Date.now()));
  put(() => localStorage, key, null);
}

/** What this browser remembers of profiles that are no longer in `list`: its chosen one and this tab's opened mark, when either
 *  names one. Never this page's own (its profile is logged out of first: lib/profile-leave.ts). */
export function forgetGone(list: readonly Profile[]) {
  const gone = (id: string | null) => id !== null && id !== PROFILE && isProfileId(id) && !list.some((p) => p.id === id);
  if (gone(get(() => localStorage, STORAGE.profile))) put(() => localStorage, STORAGE.profile, null);
  if (gone(get(() => sessionStorage, OPENED))) put(() => sessionStorage, OPENED, null);
}

/** What the next load reads: this tab's opened profile and, unless left out, this browser's (null: none chosen, the
 *  picker). Only for a page about to reload (lib/profile-leave.ts): nothing on this one follows it. */
export function remember(opened: string | null, profile?: string | null) {
  if (profile !== undefined) put(() => localStorage, STORAGE.profile, profile);
  put(() => sessionStorage, OPENED, opened);
}

// Another tab switched profile or logged out: this one follows, so no tab writes one profile's edits under another's name.
// Another tab kept the server's profiles: this one reads them. Another tab locked this profile: this one is locked too.
addEventListener("storage", (e) => {
  const { key, newValue } = e as StorageEvent;
  if (key === STORAGE.profile && newValue !== PROFILE) location.reload();
  else if (key === STORAGE.profiles) takeProfiles();
  else if (key === own(STORAGE.locked) && newValue !== null) { remember(null); location.reload(); }
});
