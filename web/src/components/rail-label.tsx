// Words inside the desktop rail: they fade into a light blur in the first half of a collapse (before the shrinking edge
// reaches them) and clear back in during the second half of an expand, paced by Animate UI's sidebar tokens.
import { blur } from "@animate-ui/react/utils/motion";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { useRailLabelTransition } from "@/hooks/rail";
import { cn } from "@/lib/utils";

/** One line of text in the rail: clipped rather than wrapped, fading through `blur.icon` in step with the rail's open/close. */
export function RailLabel({ folded, className, children }: { folded: boolean; className?: string; children: ReactNode }) {
  const move = useRailLabelTransition(folded);
  return (
    <motion.span initial={false} aria-hidden={folded || undefined}
      animate={folded ? { opacity: 0, filter: blur.icon } : { opacity: 1, filter: "blur(0px)" }}
      transition={move} className={cn("whitespace-nowrap", className)}>
      {children}
    </motion.span>
  );
}
