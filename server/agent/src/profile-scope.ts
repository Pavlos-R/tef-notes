// The profile a request acts for (@/core/profiles). The header names one, and the agent must not take the name on trust: an
// id that is well formed but belongs to nobody would otherwise make an index in the data volume (semantic.ts) and a scope
// in PocketBase for whoever sent it. The ids known are the last listing of the profiles: a request naming an id outside it
// reads the profiles again (requests arriving together share one reading), one loopback listing, no dearer than the
// request itself, so a profile made a moment ago is found at once. A profile can be deleted (server/pb_hooks/profiles.pb.js),
// and an id already known costs no listing, so the periodic job that lists the profiles anyway hands each listing to
// `sync`, which is how a deleted one stops being served.
import { isProfileId, OWNER_PROFILE, PROFILE_HEADER } from "@/core/profiles";
import type { Server } from "@/core/server-urls";

/** A request named a profile that doesn't exist; index.ts answers it 404. */
export class NoSuchProfile extends Error {
  constructor() { super("No such profile"); }
}

/** The server as the profile a request names: its header, or `?profile=` where a browser can send no header (Talk's
 *  WebSocket); the owner's without one. `as` throws NoSuchProfile for a name that isn't a profile. `list`: every profile's
 *  id. `sync(ids)` replaces the ids known with a listing that succeeded (never call it with the result of a failed one); the
 *  owner stays known whatever it holds. */
export function profileScope(server: Server, list: () => Promise<string[]>): { as: (req: Request) => Promise<Server>; sync: (ids: readonly string[]) => void } {
  let known = new Set([OWNER_PROFILE]);
  const sync = (ids: readonly string[]) => { known = new Set([OWNER_PROFILE, ...ids]); };
  let reading: Promise<void> | undefined;
  const refresh = () => (reading ??= (async () => sync(await list()))().finally(() => { reading = undefined; }));
  const as = async (req: Request) => {
    const p = req.headers.get(PROFILE_HEADER) ?? new URL(req.url).searchParams.get("profile");
    if (p == null || p === "" || p === OWNER_PROFILE) return server;
    if (!isProfileId(p)) throw new NoSuchProfile();
    if (!known.has(p)) await refresh();
    if (!known.has(p)) throw new NoSuchProfile();
    return { ...server, profile: p };
  };
  return { as, sync };
}
