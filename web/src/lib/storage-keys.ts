// Every key the app keeps in this browser's localStorage. A choice the owner makes is a preference, kept on the server
// (core/prefs.ts says which is which); this browser keeps only its copy of those and the state of its own windows. `persisted`
// (hooks/store.ts) takes no key but these, and on start removes any other `tefnotes.` key (one a release stopped using).
// No imports: the build reads this file in Node (vite-boot.ts).
// A key kept per profile (lib/profile.ts `own`) is the owner's as it was, another profile's with `@<id>` after it.
export const STORAGE = {
  /** The profile this browser is on, its id (lib/profile.ts); none: the owner's, and never chosen here. */
  profile: "tefnotes.profile",
  /** The server's profiles as last read, so the lock is known before the server answers or without it (lib/profile.ts). */
  profiles: "tefnotes.profiles",
  /** The preferences' copy (hooks/prefs.ts), per profile; the boot script reads its `theme` and `accent` before any other
   *  script runs. */
  prefs: "tefnotes.prefs",
  /** The assistant's dock: open or not, how wide, the chat it is on (hooks/dock.ts), per profile. */
  dock: "tefnotes.dock",
  /** A stamp `lock()` writes (lib/profile-leave.ts) and takes off again, per profile: the storage event it raises tells the profile's
   *  other tabs to drop their opened mark and reload to the PIN pad (lib/profile.ts). Never read. */
  locked: "tefnotes.locked",
  /** The desktop rail: folded to its icons or not (hooks/rail.ts). */
  rail: "tefnotes.rail",
  /** Talk's small panel: how wide and tall the owner dragged it and where they moved it (lib/talk-panel.ts). */
  talkPanel: "tefnotes.talk-panel",
  /** When the dock was last on screen, for the new-chat rule (assistant/provider.tsx). */
  chatSeen: "tefnotes.chat-seen",
  /** The newest server release this browser already announced (components/release-toast.tsx). */
  releaseSeen: "tefnotes.release-seen",
} as const;

export type StorageKey = (typeof STORAGE)[keyof typeof STORAGE];
/** A key as one profile's own (lib/profile.ts `own`). */
export type OwnKey = StorageKey | `${StorageKey}@${string}`;

/** What every key starts with. */
export const STORAGE_PREFIX = "tefnotes.";
