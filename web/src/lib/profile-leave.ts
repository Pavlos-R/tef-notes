// Leaving the profile this page is on (lib/profile.ts): onto another, back to its PIN pad, or out to the picker. Each writes
// what the next load reads and reloads the page behind a curtain (components/profile-gate.tsx `Curtain`), none under reduced
// motion. Apart from lib/profile.ts because it reaches the UI's motion settings, which the local copy must not load.
import { calm } from "@/hooks/media";
import { releaseReminders } from "@/hooks/push";
import { lockOthers, PROFILE, remember } from "./profile";

/** Where the page is going while its curtain falls: onto profile `to` ("switch"), back to its PIN pad ("lock"), or out of it
 *  to the picker ("out"). Null while it stays. */
export type Leaving = { to: string; how: "switch" | "lock" | "out" } | null;
let leaving: Leaving = null;
let going = false;
const leavers = new Set<() => void>();
export const leavingNow = () => leaving;
/** The page is on its way out (a leave began, curtain or none): whatever is mounted is about to be reloaded, so nothing reloads it sooner. */
export const goingNow = () => going;
export const watchLeaving = (f: () => void) => { leavers.add(f); return () => void leavers.delete(f); };
/** The curtain's fall before the page reloads under it. */
export const CURTAIN_MS = 520;
function leave(to: Leaving, then: () => void) {
  going = true;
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

/** Back to the lock: this tab forgets it opened the profile, and so does every other tab of the profile. Its reminders stay: it is
 *  the same person. */
export function lock() {
  remember(null);
  lockOthers();
  leave({ to: PROFILE, how: "lock" }, () => location.reload());
}

/** How long logging out waits for the server to forget this device's reminders. */
const RELEASE_MS = 2000;

/** Out of this profile, PIN or not: this browser forgets which one it is on and every tab opens on the picker. The profile's
 *  reminders stop arriving here (hooks/push.ts `releaseReminders`); the browser keeps its subscription for the next profile
 *  opened here. The reload waits for that, but only briefly: offline or a slow server must not hold up logging out. */
export function logOut() {
  remember(null, null);
  const released = Promise.race([releaseReminders().catch(() => undefined), new Promise<void>((done) => setTimeout(done, RELEASE_MS))]);
  leave({ to: PROFILE, how: "out" }, () => void released.then(() => location.reload()));
}
