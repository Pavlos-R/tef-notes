// The profile a request acts for (@/core/profiles). The header names one, and the agent must not take the name on trust: an
// id that is well formed but belongs to nobody would otherwise make an index in the data volume (semantic.ts) and a scope
// in PocketBase for whoever sent it. Profiles are never deleted (server/pb_hooks/profiles.pb.js), so the ids known are a
// set that only grows: a request naming an id outside it reads the profiles again (requests arriving together share one
// reading), one loopback listing, no dearer than the request itself, so a profile made a moment ago is found at once.
import { isProfileId, OWNER_PROFILE, PROFILE_HEADER } from "@/core/profiles";
import type { Server } from "@/core/server-urls";

/** A request named a profile that doesn't exist; index.ts answers it 404. */
export class NoSuchProfile extends Error {
  constructor() { super("No such profile"); }
}

/** The server as the profile a request names: its header, or `?profile=` where a browser can send no header (Talk's
 *  WebSocket); the owner's without one. Throws NoSuchProfile for a name that isn't a profile. `list`: every profile's id. */
export function profileScope(server: Server, list: () => Promise<string[]>): (req: Request) => Promise<Server> {
  const known = new Set([OWNER_PROFILE]);
  let reading: Promise<void> | undefined;
  const refresh = () => (reading ??= (async () => {
    for (const id of await list()) known.add(id);
  })().finally(() => { reading = undefined; }));
  return async (req) => {
    const p = req.headers.get(PROFILE_HEADER) ?? new URL(req.url).searchParams.get("profile");
    if (p == null || p === "" || p === OWNER_PROFILE) return server;
    if (!isProfileId(p)) throw new NoSuchProfile();
    if (!known.has(p)) await refresh();
    if (!known.has(p)) throw new NoSuchProfile();
    return { ...server, profile: p };
  };
}
