// The desktop rail as this browser keeps it: folded to its icons or open. The state of this window, not a preference
// (core/prefs.ts says why): kept here alone. `[` toggles it (shell.tsx), as does the rail's own last button.
import { transition, useMotionTokens, useShouldReduceMotion, useTempoTransition } from "@animate-ui/react/utils/motion";
import { STORAGE } from "@/lib/storage-keys";
import { persisted } from "./store";

const rail = persisted<{ folded: boolean }>(STORAGE.rail, (p) => ({ folded: p.folded === true }));

export const useRail = rail.use;
export const toggleRail = () => rail.set({ folded: !rail.read().folded });

/** The rail's width spring: lively and clearly felt as the sidebar opens and closes, paced by `AnimateUIProvider`'s tempo. */
export const RAIL_SPRING = { type: "spring", visualDuration: 0.38, bounce: 0.18 } as const;

/** The one move of the rail opening or closing, and of everything projected with it: the aside (shell.tsx), the page beside it,
 *  and every label, pill and pin inside (rail-label.tsx, rail.tsx, lens-switcher.tsx) — so the pieces arrive together, not each on
 *  Motion's own default spring. Instant under reduced motion, where the rail has no width to travel. */
export function useRailMove() {
  const reduce = useShouldReduceMotion();
  const move = useTempoTransition(RAIL_SPRING);
  return reduce ? transition.instant : move;
}

const MAX_STAGGER = 8;

/** The label transition for a folding rail: tucks away fast on collapse (`collapseLabel`), and cascades in top-to-bottom on
 *  expand (`reveal` + `stagger.stack` per row, no delay under reduced motion). */
export function useRailLabelTransition(folded: boolean, order = 0) {
  const reduce = useShouldReduceMotion();
  const { transition, stagger, tempo } = useMotionTokens();
  if (folded) return transition.collapseLabel;
  const delay = reduce ? 0 : 0.04 * tempo + Math.min(order, MAX_STAGGER) * stagger.stack;
  return delay ? { ...transition.reveal, delay } : transition.reveal;
}
