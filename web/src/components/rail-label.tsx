// Words and marks inside the desktop rail: they slide left and blur out ahead of the shrinking edge on collapse, and glide back in from
// the left out of a light blur in a top-to-bottom cascade as the rail springs open. The rail's width is one layout animation
// (shell.tsx), so everything the rail holds is projected with it — and on its one spring (`useRailMove`), or the pieces would drift
// apart from the rail's edge. Each piece carries `layout`, or it would be stretched by the projection.
import { blur, shift, useShouldReduceMotion } from "@animate-ui/react/utils/motion";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { useRailLabelTransition, useRailMove } from "@/hooks/rail";
import { cn } from "@/lib/utils";

/** An icon or a mark in the rail: kept at its own size and place while the rail's width is projected (an unreserved child of a
 *  layout-animated box is scaled with it). */
export function RailPin({ children, className }: { children: ReactNode; className?: string }) {
  const move = useRailMove();
  return <motion.span layout transition={move} className={cn("inline-flex shrink-0", className)}>{children}</motion.span>;
}

/** One line of text in the rail: glides left into `blur.surface` when folded, and cascades back in when expanded. Its own move is
 *  the label's (`transition.collapseLabel` / `reveal`); the box it sits in follows the rail's spring. */
export function RailLabel({ folded, order = 0, className, children }: { folded: boolean; order?: number; className?: string; children: ReactNode }) {
  const reduce = useShouldReduceMotion(), rail = useRailMove();
  const move = useRailLabelTransition(folded, order);
  return (
    <motion.span layout initial={false} aria-hidden={folded || undefined} transition={rail}
      animate={folded ? { opacity: 0, x: reduce ? 0 : -shift.tabs, filter: blur.surface, transition: move } : { opacity: 1, x: 0, filter: "blur(0px)", transition: move }}
      className={cn("inline-block whitespace-nowrap", className)}>
      {children}
    </motion.span>
  );
}
