// Profiles: several people on one server, each with their own notes, tasks, tags, lenses, chats and preferences
// (server/pb_migrations/1796100000_profiles.js). A request names its profile with one header; without it, it is the
// owner's, the profile every record had before there were others, so a client that sends none goes on as it was. A PIN
// locks a profile in the apps, no more: the server answers anyone who names it (SECURITY.md).
import type { RecordTransport } from "./record-protocol";

/** The header that names a request's profile (PocketBase's rules read it as `@request.headers.x_tef_profile`). */
export const PROFILE_HEADER = "X-Tef-Profile";
/** The profile of a request that names none, and its preferences record's `key` (prefs.ts PREFS_KEY). */
export const OWNER_PROFILE = "owner";

/** `color`: a note colour's name (notes.ts COLORS), "" for one picked by the id; `picture`: a small image's data: URL, "" for the initials. */
export type Profile = { id: string; name: string; locked: boolean; color: string; picture: string };
const text = (v: unknown) => (typeof v === "string" ? v : "");
const profileOf = (r: any): Profile => ({ id: String(r.id), name: text(r.name), locked: r.locked === true, color: text(r.color), picture: text(r.picture) });

/** A profile's id as the server makes them (and "owner"): what a client may name, and what may go in a file name. */
export const isProfileId = (s: string) => /^[a-z0-9]{5,15}$/.test(s);

/** Four digits: a profile's PIN. */
export const isPin = (s: string) => /^\d{4}$/.test(s);

/** The profiles over `t` (server/pb_hooks/profiles.pb.js): every one, oldest first; a new one; one renamed, its PIN, colour
 *  or picture set or taken off ("" for none: a locked one's change names its PIN as `current`); a PIN tried. The owner's
 *  profile manages the others: `reset` takes another's PIN off (a forgotten one), `remove` deletes another and everything it
 *  holds; both only from a transport acting as the owner, and with the owner's PIN as `pin` while the owner has one. A wrong
 *  PIN is a 403, too many a 429 (its error says how long to wait). */
export const profiles = (t: RecordTransport) => ({
  list: async (): Promise<Profile[]> =>
    (await t.request("collections/profiles/records?sort=created,id&perPage=200&skipTotal=1")).items.map(profileOf),
  create: async (name: string, pin = ""): Promise<Profile> => profileOf(await t.request("tefnotes/profiles", { method: "POST", body: { name, pin } })),
  change: async (id: string, change: { name?: string; pin?: string; color?: string; picture?: string; current?: string }): Promise<Profile> =>
    profileOf(await t.request(`tefnotes/profiles/${encodeURIComponent(id)}`, { method: "POST", body: change })),
  unlock: async (id: string, pin: string): Promise<void> => { await t.request(`tefnotes/profiles/${encodeURIComponent(id)}/unlock`, { method: "POST", body: { pin } }); },
  reset: async (id: string, pin = ""): Promise<Profile> =>
    profileOf(await t.request(`tefnotes/profiles/${encodeURIComponent(id)}/reset`, { method: "POST", body: { pin } })),
  remove: async (id: string, pin = ""): Promise<void> => { await t.request(`tefnotes/profiles/${encodeURIComponent(id)}/delete`, { method: "POST", body: { pin } }); },
});
