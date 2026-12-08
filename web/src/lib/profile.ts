// Which profile this browser is on (core/profiles.ts), read once when the page loads: every request names it (services/api.ts,
// the assistant's transport, Talk's socket, the realtime feed), and this browser keeps each profile's local copy, query cache,
// preferences and dock apart (`own`). Switching writes it and reloads the page, and every other tab follows: nothing opened
// under one profile is left running under another.
//
// A locked profile opens in a tab once its PIN is given (components/profile-gate.tsx), until the tab closes or `lock`. It is a
// lock on the app, not on the data: what this browser keeps of a profile stays in its storage, and the server answers anyone
// who names the profile (SECURITY.md).
import { COLORS, type Color } from "@/core/notes";
import { isProfileId, OWNER_PROFILE, type Profile } from "@/core/profiles";
import { calm } from "@/hooks/media";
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
/** Whether one was ever chosen in this browser (a server with several profiles asks first). */
export const CHOSEN = stored !== null;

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

const TONES = COLORS.filter((c) => c !== "gray");
/** The colour a profile wears (components/profile-avatar.tsx): its own, else one its id picks. */
export const toneOf = (p: Profile): Color =>
  (COLORS as readonly string[]).includes(p.color) ? (p.color as Color) : TONES[[...p.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length];

/** What the page shows: the app, the picker, or the PIN pad of this page's profile. `list`: the profiles (null: not known). */
export function gate(list: Profile[] | null, opened: boolean, chosen = CHOSEN, profile = PROFILE): "app" | "pick" | "pin" {
  if (!list) return "app";                                   // a server never reached from here: nothing here to lock
  const me = list.find((p) => p.id === profile);
  if (!me || (!chosen && list.length > 1)) return "pick";
  return me.locked && !opened ? "pin" : "app";
}

/** Whether this tab has opened this page's profile. */
export const opened = () => get(() => sessionStorage, OPENED) === PROFILE;

/** Where the page is going while its curtain falls (components/profile-gate.tsx `Curtain`): onto profile `to` ("switch"),
 *  back to its PIN pad ("lock"), or out of it to the picker ("out"). Null while it stays. */
export type Leaving = { to: string; how: "switch" | "lock" | "out" } | null;
let leaving: Leaving = null;
const leavers = new Set<() => void>();
export const leavingNow = () => leaving;
export const watchLeaving = (f: () => void) => { leavers.add(f); return () => void leavers.delete(f); };
/** The curtain's fall before the page reloads under it. */
export const CURTAIN_MS = 520;
function leave(to: Leaving, then: () => void) {
  if (!to || calm()) return then();
  leaving = to;
  for (const f of leavers) f();
  setTimeout(then, CURTAIN_MS);
}

/** Onto profile `id` (opened in this tab when its PIN was just given), every tab of the app with it; `curtain`: behind the
 *  curtain (the picker plays its own way out). */
export function switchTo(id: string, open: boolean, curtain = true) {
  put(() => localStorage, STORAGE.profile, id);
  put(() => sessionStorage, OPENED, open ? id : null);
  leave(curtain ? { to: id, how: "switch" } : null, () => location.reload());
}

/** This tab's profile opened (its PIN was given), without a reload: the gate shows the app. */
export const markOpened = () => put(() => sessionStorage, OPENED, PROFILE);

/** Back to the lock: this tab forgets it opened the profile. */
export function lock() {
  put(() => sessionStorage, OPENED, null);
  leave({ to: PROFILE, how: "lock" }, () => location.reload());
}

/** Out of this profile, PIN or not: this browser forgets which one it is on and every tab opens on the picker. */
export function logOut() {
  put(() => localStorage, STORAGE.profile, null);
  put(() => sessionStorage, OPENED, null);
  leave({ to: PROFILE, how: "out" }, () => location.reload());
}

// Another tab switched profile or logged out: this one follows, so no tab writes one profile's edits under another's name
addEventListener("storage", (e) => { const { key, newValue } = e as StorageEvent; if (key === STORAGE.profile && newValue !== PROFILE) location.reload(); });
