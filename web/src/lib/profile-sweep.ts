// What this browser keeps of a profile the server no longer has: its local copy, query cache, preferences and dock, each named for
// the profile by `own` (lib/profile.ts: `tefnotes-sync@<id>`, `tefnotes.prefs@<id>`). Removed whenever a fresh list of the server's
// profiles arrives (services/profiles.ts), so a profile deleted from another device leaves nothing behind here. Names are matched
// by their shape, not listed, so a store added later under `own` is swept too. No UI here.
import { isProfileId, OWNER_PROFILE, type Profile } from "@/core/profiles";
import { forgetGone, PROFILE } from "./profile";

/** The profile a storage name (a localStorage key or an IndexedDB database) is one profile's own by; null for any other, and for
 *  the owner's, which carries no `@`. */
export function ownerOf(name: string): string | null {
  const id = /^tefnotes[^@]*@([a-z0-9]+)$/.exec(name)?.[1];
  return id && id !== OWNER_PROFILE && isProfileId(id) ? id : null;
}

/** The names among `names` that belong to a profile missing from `list`, except `keep`'s (the one this page is on). */
export const orphaned = (names: Iterable<string>, list: readonly Profile[], keep = PROFILE): string[] =>
  [...names].filter((name) => {
    const id = ownerOf(name);
    return id !== null && id !== keep && !list.some((p) => p.id === id);
  });

/** Removes the local data of every profile not in `list`. Only for a list the server just gave, and only when it holds the owner
 *  (a profile that cannot be deleted): anything else is a reply to distrust, and the sweep would take every profile's data.
 *  Best effort: storage that refuses, or a browser that cannot list its databases (`indexedDB.databases`), leaves it for the
 *  next list. A database another tab still holds open is deleted once that tab lets go. */
export async function sweepOrphans(list: readonly Profile[]): Promise<void> {
  if (!list.some((p) => p.id === OWNER_PROFILE)) return;
  forgetGone(list);
  try {
    for (const key of orphaned(Object.keys(localStorage), list)) localStorage.removeItem(key);
  } catch { /* refused: nothing to sweep */ }
  try {
    const names = (await indexedDB.databases?.())?.flatMap((d) => (d.name ? [d.name] : [])) ?? [];
    for (const name of orphaned(names, list)) indexedDB.deleteDatabase(name);
  } catch { /* no way to list them here, or refused */ }
}
