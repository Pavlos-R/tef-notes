import type { Lens } from "@/core/lens";

/** PocketBase's `2026-10-30 12:00:00.000Z` as ms. */
export const time = (s: string) => Date.parse(s.replace(" ", "T"));

export type Stamp = { created: number; updated: number };

/** Mutable active lens shared across NoteService, TaskService and set_lens for one turn:
 *  switching lenses mid-turn takes effect immediately for all subsequent tool calls. */
export type LensScope = { current: Lens | null };
