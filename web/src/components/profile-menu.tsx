// The profile this page is on, one face at each width: the phone's page header, the narrow app bar (`md` to `lg`), the
// desktop rail's foot (`rail`, folded or not). Its face opens a menu to switch to another profile, lock this one, log out to
// the picker, or manage them in Settings: the one place to switch or lock. Nothing shows while the server has one profile and
// it has no PIN: there is no one to switch to and nothing to lock (a second is added in Settings → Profiles).
import { Link } from "@tanstack/react-router";
import { Lock, LogOut, Users } from "lucide-react";
import { motion } from "motion/react";
import { ProfileAvatar } from "@/components/profile-avatar";
import { RailLabel, RailPin } from "@/components/rail-label";
import { useProfiles } from "@/hooks/profiles";
import { useRailMove } from "@/hooks/rail";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PROFILE, profileLabel } from "@/lib/profile";
import { lock, logOut, switchTo } from "@/lib/profile-leave";
import { cn } from "@/lib/utils";

/** `rail`: the desktop rail's row (its face where the other rows have an icon, its name a label that folds away), the menu
 *  opening upward beside it; without, a round face whose menu drops below it. */
export function ProfileMenu({ className, rail }: { className?: string; rail?: { folded: boolean; order: number } }) {
  const list = useProfiles(), move = useRailMove();
  const me = list?.find((p) => p.id === PROFILE);
  const others = list?.filter((p) => p.id !== PROFILE) ?? [];
  if (!me || (!others.length && !me.locked)) return null;      // a server never reached from here, or one profile alone and unlocked: nothing to do
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {rail ? (
          // The face is wider than the rows' icons: narrower padding and gap keep it centred when folded and the name in line
          <motion.button layout transition={move} type="button" aria-label={`Profile: ${me.name}`} title={rail.folded ? me.name : undefined}
            className={cn("flex h-8 w-full items-center gap-1.5 overflow-hidden rounded-lg px-1.5 text-left text-sm text-dim outline-none transition-colors hover:bg-muted hover:text-fg focus-visible:ring-2 focus-visible:ring-brand", className)}>
            <RailPin><ProfileAvatar profile={me} className="size-6 text-[10px]" /></RailPin>
            <RailLabel folded={rail.folded} order={rail.order} className={cn("flex-1", rail.folded ? "overflow-hidden" : "truncate")}>{me.name}</RailLabel>
          </motion.button>
        ) : (
          <button type="button" aria-label={`Profile: ${me.name}`} title={me.name}
            className={cn("shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand", className)}>
            <ProfileAvatar profile={me} className="size-8 text-xs" />
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={rail ? "top" : "bottom"} align={rail ? "start" : "end"} className="w-56">
        <DropdownMenuLabel className="flex items-center gap-2.5 py-2">
          <ProfileAvatar profile={me} className="size-9 text-sm" />
          <span className="min-w-0 truncate font-semibold text-fg">{me.name}</span>
        </DropdownMenuLabel>
        {others.length ? <DropdownMenuSeparator /> : null}
        {others.map((p) => (
          <DropdownMenuItem key={p.id} aria-label={profileLabel(p)} onSelect={() => switchTo(p.id, false)}>
            <ProfileAvatar profile={p} lock className="size-6 text-[10px]" /> <span className="truncate">{p.name}</span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        {me.locked ? <DropdownMenuItem onSelect={lock}><Lock /> Lock</DropdownMenuItem> : null}
        {others.length ? <DropdownMenuItem onSelect={logOut}><LogOut /> Log out</DropdownMenuItem> : null}
        <DropdownMenuItem asChild><Link to="/settings" search={{ section: "profiles" }}><Users /> Manage profiles</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
