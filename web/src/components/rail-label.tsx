// Words inside the desktop rail: they slide left and blur out ahead of the shrinking edge on collapse, and glide back in from
// the left out of a light blur in a top-to-bottom cascade as the rail springs open.
import { blur, shift, useShouldReduceMotion } from "@animate-ui/react/utils/motion";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { useRailLabelTransition } from "@/hooks/rail";
import { cn } from "@/lib/utils";

/** One line of text in the rail: glides left into `blur.surface` when folded, and cascades back in when expanded. */
export function RailLabel({ folded, order = 0, className, children }: { folded: boolean; order?: number; className?: string; children: ReactNode }) {
  const reduce = useShouldReduceMotion();
  const move = useRailLabelTransition(folded, order);
  return (
    <motion.span initial={false} aria-hidden={folded || undefined}
      animate={folded ? { opacity: 0, x: reduce ? 0 : -shift.tabs, filter: blur.surface } : { opacity: 1, x: 0, filter: "blur(0px)" }}
      transition={move} className={cn("inline-block whitespace-nowrap", className)}>
      {children}
    </motion.span>
  );
}
