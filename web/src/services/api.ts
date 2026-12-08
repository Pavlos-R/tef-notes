// The one HTTP client of the web app: axios on the page's own origin, with failures as the core names them
// (packages/core/src/record-contracts.ts), so the UI handles a stale rev the same way the agent and the CLI do. No sign-in:
// the private network is the gate (server/pb_migrations/1792400000_open.js).
import axios, { AxiosError } from "axios";
import { conflictOf, Gone, serverError, Unavailable } from "@/core/record-contracts";
import { PROFILE_HEADER } from "@/core/profiles";
import { getNet, note } from "@/lib/net";
import { PROFILE } from "@/lib/profile";

export const api = axios.create({ baseURL: "/api", timeout: 45_000 });

/** Which writes wait for the server and which fail at once. The notes, tasks and links are written to the local copy first and
 *  sent by the sync engine (lib/sync.ts, packages/core/src/sync.ts), which names the `rev` each was based on, so those requests
 *  go out marked `synced` and are tried whatever the browser says: the engine only sends when it thinks the network is there,
 *  and a request that fails leaves the edit waiting. Every other write (attachment uploads, tags, lenses, push subscriptions)
 *  has no local copy to wait in, so while the browser is offline it is refused up front with `Offline`, and the caller toasts it
 *  (a server that merely isn't answering is tried: the request fails at the network, fast). */
export const synced = { synced: true } as const;

declare module "axios" {
  interface AxiosRequestConfig { /** Sent by the sync engine: not refused up front while offline (see `synced`). */ synced?: boolean }
}

/** A write with no local copy to wait in, refused because the browser is offline: no answer to act on (core's Unavailable). */
export class Offline extends Unavailable {
  constructor() { super("You're offline: this can't be saved until the server is reachable.", true); }
}

api.interceptors.request.use((c) => {
  c.headers.set(PROFILE_HEADER, PROFILE);                      // every request is this page's profile's (lib/profile.ts)
  if (!c.synced && c.method && c.method.toLowerCase() !== "get" && !getNet().browser) return Promise.reject(new Offline());
  return c;
});

api.interceptors.response.use((r) => { note("reached"); return r; }, (e: AxiosError<any>) => {
  if (e.response) note("reached");
  else if (e.code === AxiosError.ERR_NETWORK) note("unreachable");
  const status = e.response?.status, body = e.response?.data, what = e.config?.url ?? "";
  return Promise.reject(conflictOf(status, body, status === 409 ? body?.message ?? what : what) ?? e);
});

/** 404 as null: a record that's gone. */
export async function orNull<T>(p: Promise<T>): Promise<T | null> {
  try { return await p; } catch (e) {
    if (e instanceof AxiosError && e.response?.status === 404) return null;
    throw e;
  }
}

/** What went wrong, in words for a toast. */
export function message(e: unknown): string {
  if (e instanceof AxiosError) return serverError(e.response?.data) ?? (e.response ? `HTTP ${e.response.status}` : "The server can't be reached.");
  if (e instanceof Gone) return "It was deleted meanwhile.";
  return e instanceof Error ? e.message : String(e);
}
