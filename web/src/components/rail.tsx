// The left rail: search, the task lists (Inbox to Logbook), Notes and Talk (Talk only where the server has it), those of them the owner shows (core/prefs.ts
// `desktop.hidden`, set in Settings → Layout), and at the bottom the lens switcher, settings and, on the desktop's, the profile (profile-menu.tsx). Home has its
// own button (hideable) and the logo leads there too. Its counts are those of the lens that is on. The assistant is its own button
// at the corner (assistant/fab.tsx), and tags are Home's filter. It replaces the phone's tabs: every view is one click away. One
// Highlight glides the view's background between the screens and Settings.
// Folded (`[` or its last button, hooks/rail.ts) it is down to its icons: every icon keeps its place, centred in the narrow
// rail, while the shell projects the rail's width as one layout animation (shell.tsx, `useRailMove`), every pin and word inside
// it projected with it (rail-label.tsx) so nothing is stretched, the words fade through a light blur in step with it, and the
// toggle icon swaps in place; a folded item names itself in a tooltip.
import { Highlight, HighlightItem } from "@animate-ui/react/primitives/effects/highlight";
import { blur, scale, shift, spring, useShouldReduceMotion, useTempoTransition } from "@animate-ui/react/utils/motion";
import { PanelLeftClose, PanelLeftOpen, Search, Settings } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactElement, type ReactNode } from "react";
import { Brand } from "@/components/brand";
import { LensSwitcher } from "@/components/lens-switcher";
import { ProfileMenu } from "@/components/profile-menu";
import { RailLabel, RailPin } from "@/components/rail-label";
import { RAIL_ICON } from "@/components/task-icons";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { toggleRail, useRailMove } from "@/hooks/rail";
import { useViews } from "@/hooks/todo";
import { shownRail } from "@/core/prefs";
import { usePrefs } from "@/hooks/prefs";
import { useOffered } from "@/hooks/talk";
import { titleOf, useNav, type View } from "@/lib/nav";
import { cn } from "@/lib/utils";

/** A folded rail's control names itself on hover; open, its label does. The tooltip stays mounted so folding never remounts
 *  the button (preserving focus and the motion inside it). */
function Named({ label, folded, children }: { label: string; folded: boolean; children: ReactElement }) {
  const [open, setOpen] = useState(false);
  if (!folded && open) setOpen(false);
  return (
    <Tooltip open={folded && open} onOpenChange={(o) => setOpen(folded && o)}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Swaps the collapse/expand glyph in place with a subtle directional nudge without remounting the button. */
function FoldIcon({ folded }: { folded: boolean }) {
  const reduce = useShouldReduceMotion(), pop = useTempoTransition(spring.pop);
  const dx = reduce ? 0 : folded ? -shift.handoff : shift.handoff;
  const Icon = folded ? PanelLeftOpen : PanelLeftClose;
  return (
    <span className="relative inline-flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={folded ? "open" : "close"} className="inline-flex"
          initial={{ opacity: 0, x: -dx, scale: reduce ? 1 : scale.icon, filter: blur.icon }}
          animate={{ opacity: 1, x: 0, scale: 1, filter: "blur(0px)", transition: pop }}
          exit={{ opacity: 0, x: dx, scale: reduce ? 1 : scale.icon, filter: blur.icon, transition: pop }}>
          <Icon className="size-4" />
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Item({ icon, label, count, active, onClick, value, folded, order }: { icon: ReactNode; label: string; count?: number; active: boolean; onClick: () => void; value?: string; folded: boolean; order: number }) {
  const rail = useRailMove();
  const button = (
    <Named label={label} folded={folded}>
      <motion.button layout transition={rail} type="button" onClick={onClick} aria-current={active ? "page" : undefined} aria-label={folded ? label : undefined}
        className={cn("relative flex h-8 w-full items-center gap-2.5 overflow-hidden rounded-lg px-2.5 text-left text-sm transition-colors",
          active ? "text-accent-foreground font-semibold" : "text-dim hover:bg-muted hover:text-fg")}>
        <RailPin>{icon}</RailPin>
        <RailLabel folded={folded} order={order} className="flex-1 overflow-hidden">{label}</RailLabel>
        {count != null ? <RailLabel folded={folded} order={order} className="text-xs tabular-nums text-faint">{count}</RailLabel> : null}
      </motion.button>
    </Named>
  );
  return value ? <HighlightItem value={value}>{button}</HighlightItem> : button;
}

/** `fold` is given only where the owner can fold the rail, the desktop's (folded or not), never the sheet's. */
export function Rail({ onSearch, onPick, fold }: { onSearch: () => void; onPick?: () => void; fold?: boolean }) {
  const folded = fold === true;
  const { views } = useViews();
  const counts = { inbox: views.inbox.length, today: views.today.length + views.evening.length };
  const { view, goView } = useNav();
  const is = (v: View) => view.kind === v.kind;
  const offered = useOffered();
  const shown = shownRail(usePrefs().desktop).filter(offered);
  const go = (v: View) => { goView(v); onPick?.(); };

  return (
    <nav className="flex h-full flex-col gap-4 overflow-x-hidden overflow-y-auto p-3" aria-label="Views">
      <Highlight controlledItems value={view.kind} className="inset-0 rounded-lg bg-accent">
        <button type="button" aria-label="Home" onClick={() => go({ kind: "home" })} className="overflow-hidden rounded-lg px-1.5 pt-1 text-left"><Brand folded={folded} /></button>
        <div>
          <Named label="Search" folded={folded}>
            <Button variant="outline" aria-label={folded ? "Search" : undefined} className="w-full justify-start gap-2.5 overflow-hidden rounded-full px-2.5 text-dim has-[>svg]:px-2.5" onClick={onSearch}>
              <RailPin><Search /></RailPin> <RailLabel folded={folded} order={1} className="flex-1 text-left">Search</RailLabel> <RailLabel folded={folded} order={1} className="inline-flex"><Kbd>/</Kbd></RailLabel>
            </Button>
          </Named>
        </div>
        {shown.length ? (
          <div className="space-y-0.5">
            {shown.map((k, i) => {
              const Icon = RAIL_ICON[k];
              return <Item key={k} icon={<Icon className="size-4 shrink-0" />} label={titleOf({ kind: k })} value={k} count={counts[k as keyof typeof counts] || undefined} active={is({ kind: k })} onClick={() => go({ kind: k })} folded={folded} order={2 + i} />;
            })}
          </div>
        ) : null}
        <div className="flex-1" />
        <div className="space-y-0.5 border-t border-line pt-3">
          <LensSwitcher folded={folded} order={2 + shown.length} />
          <Item icon={<Settings className="size-4" />} value="settings" label="Settings" active={is({ kind: "settings" })} onClick={() => go({ kind: "settings" })} folded={folded} order={3 + shown.length} />
          {/* The desktop's profile; the sheet's rail opens from the app bar, which shows it already */}
          {fold == null ? null : <ProfileMenu rail={{ folded, order: 4 + shown.length }} />}
          {fold == null ? null : <Item icon={<FoldIcon folded={folded} />} label={folded ? "Expand sidebar" : "Collapse sidebar"} active={false} onClick={toggleRail} folded={folded} order={5 + shown.length} />}
        </div>
      </Highlight>
    </nav>
  );
}
