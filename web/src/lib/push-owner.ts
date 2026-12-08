// Which profile this browser's push subscription was last handed over under (core/push.ts `PUSH_OWNER`): kept in IndexedDB
// because the page and its service worker both read it and only one of them has localStorage. Best effort: a store that
// can't be read says "none kept", and one that can't be written means the next page hands the subscription over again.
// Takes no profile of its own: the worker has no `lib/profile.ts` (it reads localStorage and the page's media queries).
import { createStore, del, get, set } from "idb-keyval";
import { keptProfile, PUSH_OWNER } from "@/core/push";

const store = () => createStore(PUSH_OWNER.db, PUSH_OWNER.store);

/** The profile this device's subscription was last handed over under; null for none. */
export const readOwner = async (): Promise<string | null> => {
  try { return keptProfile(await get(PUSH_OWNER.key, store())); } catch { return null; }
};

/** This device's subscription is `profile`'s now. */
export const keepOwner = async (profile: string): Promise<void> => {
  try { await set(PUSH_OWNER.key, profile, store()); } catch { /* the next page hands it over again */ }
};

/** The subscription is gone from this device: nobody's. */
export const forgetOwner = async (): Promise<void> => {
  try { await del(PUSH_OWNER.key, store()); } catch { /* a stale name only makes the next hand-over run once more */ }
};
