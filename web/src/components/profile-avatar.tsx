// A profile's face: its picture, or a round tile of its initials in its colour (one picked by its id until the member picks
// one), the same everywhere: the picker, the PIN pad, the curtain, the corner menu, Settings → Profiles.
import { Lock } from "lucide-react";
import type { Profile } from "@/core/profiles";
import { toneOf } from "@/lib/profile";
import { cn } from "@/lib/utils";

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? "").join("").toUpperCase();

/** `className` sets the size (and the initials' text size with it); `lock` shows a lock badge on a locked profile. */
export function ProfileAvatar({ profile, className, lock }: { profile: Profile; className?: string; lock?: boolean }) {
  return (
    <span data-color={toneOf(profile)} aria-hidden
      className={cn("relative grid size-8 shrink-0 place-items-center rounded-full bg-[var(--tile-bg)] font-semibold text-[var(--tile-fg)] ring-1 ring-[var(--tile-line)] select-none", className)}>
      {profile.picture
        ? <img src={profile.picture} alt="" draggable={false} className="absolute inset-0 size-full rounded-full object-cover" />
        : initials(profile.name) || "?"}
      {lock && profile.locked ? (
        <span className="absolute -right-0.5 -bottom-0.5 grid size-[32%] place-items-center rounded-full bg-bg text-dim ring-1 ring-line">
          <Lock className="size-[55%]" />
        </span>
      ) : null}
    </span>
  );
}
