// The desktop rail as this browser keeps it: folded to its icons or open. The state of this window, not a preference
// (core/prefs.ts says why): kept here alone. `[` toggles it (shell.tsx), as does the rail's own last button.
import { transition, useShouldReduceMotion, useTempoTransition } from "@animate-ui/react/utils/motion";
import { STORAGE } from "@/lib/storage-keys";
import { persisted } from "./store";

const rail = persisted<{ folded: boolean }>(STORAGE.rail, (p) => ({ folded: p.folded === true }));

export const useRail = rail.use;
export const toggleRail = () => rail.set({ folded: !rail.read().folded });

/** The label transition for a folding rail: `collapseLabel` at once on collapse, and after `collapse - collapseLabel` on expand
 *  (no delay under reduced motion, where the rail's width jumps at once). */
export function useRailLabelTransition(folded: boolean) {
  const reduce = useShouldReduceMotion();
  const collapse = useTempoTransition(transition.collapse);
  const label = useTempoTransition(transition.collapseLabel);
  const delay = !folded && !reduce ? Math.max(0, collapse.duration - label.duration) : 0;
  return delay ? { ...label, delay } : label;
}
