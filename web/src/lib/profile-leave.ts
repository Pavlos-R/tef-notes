// Leaving the profile this page is on (lib/profile.ts): onto another, back to its PIN pad, or out to the picker. Each writes
// what the next load reads and reloads the page behind a curtain (components/profile-gate.tsx `Curtain`), none under reduced
// motion. Apart from lib/profile.ts because it reaches the UI's motion settings, which the local copy must not load.
import { calm } from "@/hooks/media";
import { PROFILE, remember } from "./profile";

/** Where the page is going while its curtain falls: onto profile `to` ("switch"), back to its PIN pad ("lock"), or out of it
 *  to the picker ("out"). Null while it stays. */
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
  remember(open ? id : null, id);
  leave(curtain ? { to: id, how: "switch" } : null, () => location.reload());
}

/** Back to the lock: this tab forgets it opened the profile. */
export function lock() {
  remember(null);
  leave({ to: PROFILE, how: "lock" }, () => location.reload());
}

/** Out of this profile, PIN or not: this browser forgets which one it is on and every tab opens on the picker. */
export function logOut() {
  remember(null, null);
  leave({ to: PROFILE, how: "out" }, () => location.reload());
}
