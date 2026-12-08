// Before the app: which profile this browser is on, and that profile's PIN pad when it is locked (lib/profile.ts `gate`; once
// the server's list is in and the app shows, `settled`: a profile added from inside the app never sends the page to the picker).
// Nothing of the app mounts behind it, so no sync, feed or query of a locked profile starts before its PIN is given (the look
// the picker and pad wear is this profile's stored one, drawn without reading anything: hooks/appearance.ts `useApplyOwnLook`).
// The list shows from what was last read here at once and is read again; a server never reached from here shows the app. A list
// kept before this profile had a PIN shows the app until the fresh one arrives: when a list that turns the gate away from the
// app arrives after it mounted (that, or the profile locked, deleted or the page's chosen mark gone, from another device), the
// page reloads, so the sync, the feed and every query stop at once and the load starts at the pad or the picker.
//
// The motion, on the app's springs (animate-ui's, paced by its tempo; none under reduced motion): the faces rise in one after
// another; the one picked grows as the rest fall away; the PIN pad's dots pop as they fill and the row shakes at a wrong PIN;
// the right one lifts the pad off the app as it mounts underneath. Switching, locking or logging out from inside the app drops a curtain
// with the face it goes to (`Curtain`) before the page reloads under it.
import { spring, transition, useTempoTransition } from "@animate-ui/react/utils/motion";
import { Lock, LogOut } from "lucide-react";
import { AnimatePresence, motion, useAnimate } from "motion/react";
import { isAxiosError } from "axios";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { isPin, profiles, type Profile } from "@/core/profiles";
import { Unavailable } from "@/core/record-contracts";
import { ProfileAvatar } from "@/components/profile-avatar";
import { Button } from "@/components/ui/button";
import { useApplyOwnLook } from "@/hooks/appearance";
import { useProfiles } from "@/hooks/profiles";
import { calm } from "@/hooks/media";
import { INSETS } from "@/hooks/shell";
import { SPLASH_ID } from "@/lib/boot";
import { gate, markOpened, opened, PROFILE, profileLabel, settled, watchOpened } from "@/lib/profile";
import { CURTAIN_MS, goingNow, leavingNow, switchTo, watchLeaving } from "@/lib/profile-leave";
import { cn } from "@/lib/utils";
import { message } from "@/services/api";
import { refreshProfiles } from "@/services/profiles";
import { recordTransport } from "@/services/records";

const SCREEN = "fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-bg px-4 py-10";

export function ProfileGate({ children }: { children: ReactNode }) {
  const list = useProfiles();
  const [read, setRead] = useState(list !== null);       // without a list kept here, nothing shows until the server answers
  const [fresh, setFresh] = useState(false);              // the server's list is in, or out of reach
  const open = useSyncExternalStore(watchOpened, opened);
  const [picking, setPicking] = useState(false);
  const lift = useTempoTransition(transition.overlay);
  useEffect(() => { void refreshProfiles().then(() => { setRead(true); setFresh(true); }); }, []);
  const shows = picking ? "pick" : gate(list, open);
  useEffect(() => { if (fresh) settled(shows); }, [fresh, shows]);
  const mounted = useRef(false);
  useEffect(() => {
    if (shows === "app") mounted.current = true;
    else if (mounted.current && !goingNow()) location.reload();
  }, [shows]);
  useEffect(() => { if (read && shows !== "app") document.getElementById(SPLASH_ID)?.remove(); }, [read, shows]);
  if (!read) return null;
  return (
    <>
      {shows === "app" ? children : <GateLook />}
      <AnimatePresence>
        {shows === "app" ? null : (
          <motion.div key="gate" className={cn(SCREEN, INSETS)} exit={{ opacity: 0, scale: 1.04 }} transition={lift}>
            <AnimatePresence mode="wait">
              {shows === "pick"
                ? <Picker key="pick" list={list ?? []} />
                : <Pad key="pin" me={list!.find((p) => p.id === PROFILE)!} onOpen={markOpened} onOther={list!.length > 1 ? () => setPicking(true) : undefined} />}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
      <Curtain list={list ?? []} />
    </>
  );
}

/** The look the picker and the PIN pad are drawn in, while the app is not mounted (root.tsx's `Look` is, once it is). */
function GateLook() {
  useApplyOwnLook();
  return null;
}

/** Every profile as a large round face with its name under it; a locked one wears a lock. */
function Picker({ list }: { list: Profile[] }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const rise = useTempoTransition(spring.entrance), pop = useTempoTransition(spring.pop), fade = useTempoTransition(transition.fade);
  const pick = (id: string) => {
    if (chosen) return;
    setChosen(id);
    setTimeout(() => switchTo(id, false, false), calm() ? 0 : CURTAIN_MS);
  };
  return (
    <motion.div className="flex w-full max-w-3xl flex-col items-center gap-10" exit={{ opacity: 0 }} transition={fade}>
      <motion.h1 className="text-center text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl"
        initial={{ opacity: 0, y: -12 }} animate={{ opacity: chosen ? 0 : 1, y: 0 }} transition={rise}>
        Who's using TEF Notes?
      </motion.h1>
      <ul className="flex flex-wrap justify-center gap-x-6 gap-y-8 sm:gap-x-10">
        {list.map((p, i) => (
          <motion.li key={p.id} initial={{ opacity: 0, y: 24, scale: 0.85 }}
            animate={chosen === null ? { opacity: 1, y: 0, scale: 1 } : chosen === p.id ? { opacity: 1, y: 0, scale: 1.12 } : { opacity: 0, y: 0, scale: 0.8 }}
            transition={chosen === null ? { ...rise, delay: 0.08 + i * 0.06 } : pop}>
            <button type="button" onClick={() => pick(p.id)} disabled={!!chosen} aria-label={profileLabel(p)}
              className="group flex w-28 flex-col items-center gap-3 rounded-2xl outline-none sm:w-36 lg:w-44">
              <ProfileAvatar profile={p} lock
                className={cn("size-24 text-3xl transition group-hover:scale-105 group-hover:ring-4 group-hover:ring-fg/80 group-focus-visible:ring-4 group-focus-visible:ring-brand sm:size-32 sm:text-4xl lg:size-40 lg:text-5xl",
                  chosen === p.id && "ring-4 ring-fg/80")} />
              <span className={cn("max-w-full truncate text-base text-dim transition group-hover:text-fg sm:text-lg", chosen === p.id && "text-fg")}>{p.name}</span>
            </button>
          </motion.li>
        ))}
      </ul>
    </motion.div>
  );
}

const SHAKE = { x: [0, -14, 12, -9, 7, -4, 0] };

/** What a PIN that was not accepted says: the server's own words (a wrong PIN, how long to wait after too many), or that it can't
 *  be asked at all. Only a wrong PIN (403) shakes the row: nothing was checked otherwise. */
function refusal(e: unknown): { text: string; wrong: boolean } {
  if (e instanceof Unavailable) return { text: "You're offline. Opening a profile with a PIN needs the server.", wrong: false };
  return { text: message(e), wrong: isAxiosError(e) && e.response?.status === 403 };
}

/** Four dots for four digits over a hidden field (the phone's number pad comes up for it): each pops as it fills; a wrong PIN
 *  shakes the row and empties it. `onOther`: the way to the picker, where the server has another profile. */
function Pad({ me, onOpen, onOther }: { me: Profile; onOpen: () => void; onOther?: () => void }) {
  const [pin, setPin] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [row, animate] = useAnimate<HTMLDivElement>();
  const rise = useTempoTransition(spring.entrance), pop = useTempoTransition(spring.pop), fade = useTempoTransition(transition.fade);
  const type = (v: string) => {
    const digits = v.replace(/\D/g, "").slice(0, 4);
    setPin(digits);
    setError("");
    if (!isPin(digits)) return;
    setBusy(true);
    profiles(recordTransport).unlock(me.id, digits).then(onOpen, (e) => {
      const { text, wrong } = refusal(e);
      setError(text);
      if (wrong && !calm()) void animate(row.current, SHAKE, { duration: 0.45 });
      setTimeout(() => setPin(""), calm() ? 0 : 300);
    }).finally(() => setBusy(false));
  };
  return (
    <motion.div className="flex w-full max-w-xs flex-col items-center gap-5 text-center" exit={{ opacity: 0, scale: 0.96 }} transition={fade}>
      <motion.div initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={pop}>
        <ProfileAvatar profile={me} className="size-24 text-3xl sm:size-32 sm:text-4xl" />
      </motion.div>
      <motion.div className="space-y-1" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...rise, delay: 0.08 }}>
        <p className="text-xl font-semibold">{me.name}</p>
        <label htmlFor="profile-pin" className="block text-sm text-dim">Enter this profile's PIN</label>
      </motion.div>
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...rise, delay: 0.14 }}>
        <div ref={row} className="relative flex gap-4 p-2">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={cn("grid size-5 place-items-center rounded-full border-2 transition-colors", error ? "border-down" : i < pin.length ? "border-fg" : "border-line")}>
              <AnimatePresence>
                {i < pin.length ? <motion.span className={cn("size-3 rounded-full", error ? "bg-down" : "bg-fg")}
                  initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={pop} /> : null}
              </AnimatePresence>
            </span>
          ))}
          <input id="profile-pin" autoFocus inputMode="numeric" autoComplete="off" type="password" maxLength={4} value={pin} readOnly={busy}
            aria-invalid={!!error} onChange={(e) => type(e.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0" />
        </div>
      </motion.div>
      <p role="alert" className="min-h-5 text-sm text-down">{error}</p>
      {onOther ? <Button variant="ghost" size="sm" onClick={onOther}>Another profile</Button> : null}
    </motion.div>
  );
}

/** Switching profile, locking this one or logging out of it, from inside the app: the ground falls over the page and the face it goes to
 *  pops in the middle while the page reloads under it (lib/profile-leave.ts). */
function Curtain({ list }: { list: Profile[] }) {
  const leaving = useSyncExternalStore(watchLeaving, leavingNow);
  const pop = useTempoTransition(spring.pop), fade = useTempoTransition(transition.fade);
  const to = leaving && list.find((p) => p.id === leaving.to);
  return (
    <AnimatePresence>
      {leaving && to ? (
        <motion.div key="curtain" className={cn(SCREEN, INSETS)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={fade}>
          <motion.div className="flex flex-col items-center gap-4" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...pop, delay: 0.06 }}>
            <div className="relative">
              <ProfileAvatar profile={to} className="size-24 text-3xl sm:size-32 sm:text-4xl" />
              {leaving.how === "switch" ? null : (
                <motion.span className="absolute -right-1 -bottom-1 grid size-10 place-items-center rounded-full bg-bg text-fg ring-1 ring-line"
                  initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ ...pop, delay: 0.16 }}>
                  {leaving.how === "lock" ? <Lock className="size-5" /> : <LogOut className="size-5" />}
                </motion.span>
              )}
            </div>
            <p className="text-lg font-semibold">{leaving.how === "lock" ? "Locked" : leaving.how === "out" ? "Logged out" : to.name}</p>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
