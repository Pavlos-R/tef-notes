// The profile this page is on, in the top-right corner of every screen (the phone's page header, the narrow app bar, the
// wide page's corner): its face opens a menu to switch to another profile, lock this one, log out to the picker, or manage them in Settings.
import { Link } from "@tanstack/react-router";
import { Lock, LogOut, Users } from "lucide-react";
import { ProfileAvatar } from "@/components/profile-avatar";
import { useProfiles } from "@/hooks/profiles";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { lock, logOut, PROFILE, switchTo } from "@/lib/profile";
import { cn } from "@/lib/utils";

export function ProfileMenu({ className }: { className?: string }) {
  const list = useProfiles();
  const me = list?.find((p) => p.id === PROFILE);
  if (!me) return null;                                       // a server never reached from here: no profiles to show
  const others = list!.filter((p) => p.id !== PROFILE);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`Profile: ${me.name}`} title={me.name}
        className={cn("shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand", className)}>
        <ProfileAvatar profile={me} className="size-8 text-xs" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex items-center gap-2.5 py-2">
          <ProfileAvatar profile={me} className="size-9 text-sm" />
          <span className="min-w-0 truncate font-semibold text-fg">{me.name}</span>
        </DropdownMenuLabel>
        {others.length ? <DropdownMenuSeparator /> : null}
        {others.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => switchTo(p.id, false)}>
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
