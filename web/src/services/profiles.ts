// The server's profiles, read anew: when the page starts (components/profile-gate.tsx) and whenever the realtime feed says one
// was added, renamed or deleted, or may have been (services/realtime.ts). Every fresh list is kept (lib/profile.ts `keepProfiles`,
// which the menus follow, in this tab and the others) and the local data of profiles it no longer holds is swept
// (lib/profile-sweep.ts).
import { OWNER_PROFILE, profiles } from "@/core/profiles";
import { keepProfiles, PROFILE } from "@/lib/profile";
import { logOut } from "@/lib/profile-leave";
import { sweepOrphans } from "@/lib/profile-sweep";
import { recordTransport } from "./records";

/** Reads started, and the newest of them whose list was taken: a reply that comes after a later read's is older, and dropped. */
let started = 0, taken = 0;

/** Reads the server's profiles and takes them in; false when the server could not be reached (nothing changes then). With
 *  `leave`, a list without this page's profile (deleted from another device) logs the page out first, so it reloads to the picker
 *  with nothing of the gone profile left to run; without it the gate shows the picker itself. */
export async function refreshProfiles(leave = false): Promise<boolean> {
  const mine = ++started;
  let list;
  try { list = await profiles(recordTransport).list(); } catch { return false; }
  if (mine < taken) return true;                          // a later read was taken already: this one is older
  taken = mine;
  if (leave && PROFILE !== OWNER_PROFILE && list.some((p) => p.id === OWNER_PROFILE) && !list.some((p) => p.id === PROFILE)) logOut();
  keepProfiles(list);
  await sweepOrphans(list);
  return true;
}
