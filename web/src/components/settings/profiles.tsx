// Settings → Profiles: this profile's face (a picture or a colour), its name and PIN, the server's other profiles, and a new one.
// Switching and locking are the profile menu's (profile-menu.tsx). The owner's profile also manages the others here: taking off a
// forgotten PIN and deleting a profile; no other profile's page offers either.
// A PIN locks the profile in this app, not its data (lib/profile.ts, SECURITY.md). Every change to a locked profile names its PIN.
import { spring, useTempoTransition } from "@animate-ui/react/utils/motion";
import { Check, ImagePlus, KeyRound, Lock, LockOpen, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ProfileAvatar } from "@/components/profile-avatar";
import { Group, Page, Row } from "@/components/settings/kit";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COLORS } from "@/core/notes";
import { isPin, OWNER_PROFILE, profiles, type Profile } from "@/core/profiles";
import { face } from "@/lib/picture";
import { cn } from "@/lib/utils";
import { keepProfiles, knownProfiles, markOpened, PROFILE } from "@/lib/profile";
import { message } from "@/services/api";
import { recordTransport } from "@/services/records";

const api = profiles(recordTransport);
const digits = (v: string) => v.replace(/\D/g, "").slice(0, 4);
const owner = PROFILE === OWNER_PROFILE;

export function Profiles() {
  const [list, setList] = useState(() => knownProfiles() ?? []);
  const keep = (l: Profile[]) => { keepProfiles(l); setList(l); };
  useEffect(() => { api.list().then(keep, (e) => toast.error(message(e))); }, []);
  const me = list.find((p) => p.id === PROFILE);
  const changed = (p: Profile) => keep(list.map((q) => (q.id === p.id ? p : q)));
  const others = list.filter((p) => p.id !== PROFILE);
  const hint = [
    "Each profile has its own notes, tasks, tags, chats and settings.",
    "Switch from the profile menu, opened from your picture (in the sidebar, or at the top on a phone).",
    owner ? (me?.locked ? null : "Set a PIN on your profile to keep the others from deleting profiles.") : "The owner's profile manages the others.",
  ].filter(Boolean).join(" ");

  return (
    <Page title="Profiles">
      {me ? <Mine me={me} onChange={changed} /> : null}
      <Group title="On this server" hint={hint}>
        {others.map((p) => (
          <Member key={p.id} profile={p} ownerLocked={!!me?.locked} onReset={changed} onDeleted={() => keep(list.filter((q) => q.id !== p.id))} />
        ))}
        <Add onAdd={(p) => keep([...list, p])} />
      </Group>
    </Page>
  );
}

/** This profile: the PIN that unlocks its changes, its face, its name, its PIN. */
function Mine({ me, onChange }: { me: Profile; onChange: (p: Profile) => void }) {
  const [pin, setPin] = useState(""), [again, setAgain] = useState(""), [current, setCurrent] = useState("");
  // `current` is kept after a change, so several in a row name it once; a PIN this page sets becomes the one it remembers.
  const change = (c: { name?: string; pin?: string; color?: string; picture?: string }, done: string) =>
    api.change(me.id, { ...c, ...(me.locked ? { current } : {}) }).then((p) => {
      if (p.locked) markOpened();
      if (c.pin !== undefined) { setCurrent(c.pin); setPin(""); setAgain(""); }
      onChange(p);
      toast(done);
    }, (e) => toast.error(message(e)));
  const asked = !me.locked || isPin(current);
  const differs = isPin(pin) && isPin(again) && pin !== again;
  return (
    <Group title="This profile" hint={me.locked ? "Every change below needs the PIN this profile has now." : "A PIN asks for four digits whenever this profile opens in a tab."}>
      {me.locked ? (
        <Row icon={KeyRound} title="Current PIN" detail="Unlocks the changes below." htmlFor="profile-current">
          <Input id="profile-current" className="w-24 text-center" type="password" inputMode="numeric" autoComplete="off" value={current} onChange={(e) => setCurrent(digits(e.target.value))} />
        </Row>
      ) : null}
      <Face me={me} off={!asked} onChange={(c, done) => void change(c, done)} />
      <NameRow key={me.name} me={me} off={!asked} onSave={(name) => void change({ name }, "Renamed")} />
      <Row icon={Lock} title="New PIN" detail={me.locked ? "Locked with a PIN" : "None"} off={!asked} htmlFor="profile-pin-new">
        <Input id="profile-pin-new" className="w-24 text-center" type="password" inputMode="numeric" autoComplete="off" disabled={!asked} value={pin} onChange={(e) => setPin(digits(e.target.value))} />
      </Row>
      <Row title="Repeat" detail={differs ? "The two PINs differ." : undefined} off={!asked} htmlFor="profile-pin-again">
        <Input id="profile-pin-again" className="w-24 text-center" type="password" inputMode="numeric" autoComplete="off" disabled={!asked} aria-invalid={differs || undefined} value={again} onChange={(e) => setAgain(digits(e.target.value))}
          onKeyDown={(e) => { if (e.key === "Enter" && isPin(pin) && pin === again && asked) void change({ pin }, "PIN set"); }} />
        <Button variant="outline" size="sm" className="rounded-full" disabled={!isPin(pin) || pin !== again || !asked} onClick={() => void change({ pin }, "PIN set")}>Set</Button>
        {me.locked ? <Button variant="ghost" size="sm" className="rounded-full" disabled={!asked} onClick={() => void change({ pin: "" }, "PIN removed")}>Remove</Button> : null}
      </Row>
    </Group>
  );
}

/** The name, edited in a draft; keyed by the saved name so the draft starts over from it. */
function NameRow({ me, off, onSave }: { me: Profile; off: boolean; onSave: (name: string) => void }) {
  const [name, setName] = useState(me.name);
  return (
    <Row icon={Pencil} title="Name" off={off} htmlFor="profile-name">
      <Input id="profile-name" className="w-40" value={name} maxLength={40} disabled={off} onChange={(e) => setName(e.target.value)} />
      <Button variant="outline" size="sm" className="rounded-full" disabled={!name.trim() || name.trim() === me.name || off} onClick={() => onSave(name)}>Save</Button>
    </Row>
  );
}

/** The face: the picture (a photo picked here, cut to its middle square and made small, lib/picture.ts `face`) or, without
 *  one, the initials in a colour picked from the notes' own, or "Automatic": one the profile's id picks. The preview pops at each change. */
function Face({ me, off, onChange }: { me: Profile; off: boolean; onChange: (c: { color?: string; picture?: string }, done: string) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const pop = useTempoTransition(spring.pop);
  const pick = (f: File | undefined) => {
    if (f) face(f).then((picture) => onChange({ picture }, "Picture set"), () => toast.error("That file is not a picture this browser can read."));
    if (file.current) file.current.value = "";
  };
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-3 py-3">
      <motion.div key={`${me.picture.length}:${me.color}`} initial={{ scale: 0.8 }} animate={{ scale: 1 }} transition={pop}>
        <ProfileAvatar profile={me} className="size-20 text-2xl" />
      </motion.div>
      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex flex-wrap gap-2">
          <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
          <Button variant="outline" size="sm" className="rounded-full" disabled={off} onClick={() => file.current?.click()}><ImagePlus /> {me.picture ? "Change picture" : "Add picture"}</Button>
          {me.picture ? <Button variant="ghost" size="sm" className="rounded-full" disabled={off} onClick={() => onChange({ picture: "" }, "Picture removed")}><Trash2 /> Remove</Button> : null}
        </div>
        <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-1.5">
          <button type="button" role="radio" aria-label="Automatic" title="Automatic" aria-checked={me.color === ""} disabled={off}
            onClick={() => onChange({ color: "" }, "Colour set")}
            className={cn("grid size-7 place-items-center rounded-full border-2 bg-muted text-dim transition-transform hover:scale-110 disabled:opacity-50", me.color === "" ? "border-brand text-brand" : "border-line")}>
            {me.color === "" ? <Check className="size-3.5" /> : <Sparkles className="size-3.5" />}
          </button>
          {COLORS.map((c) => (
            <button key={c} type="button" role="radio" data-color={c} aria-label={c} aria-checked={me.color === c} disabled={off}
              onClick={() => onChange({ color: c }, "Colour set")}
              className={cn("grid size-7 place-items-center rounded-full border-2 bg-tile text-tile-fg transition-transform hover:scale-110 disabled:opacity-50", me.color === c ? "border-tile-fg" : "border-tile-line/50")}>
              {me.color === c ? <Check className="size-3.5" /> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Another profile on the server: its name and whether it is locked; on the owner's page also taking its PIN off and deleting it. */
function Member({ profile, ownerLocked, onReset, onDeleted }: { profile: Profile; ownerLocked: boolean; onReset: (p: Profile) => void; onDeleted: () => void }) {
  const [asking, setAsking] = useState<"reset" | "delete" | null>(null);
  return (
    <>
      <Row lead={<ProfileAvatar profile={profile} className="size-8 text-xs" />} title={profile.name} detail={profile.locked ? "Locked with a PIN" : undefined}>
        {owner ? (
          <>
            {profile.locked ? <Button variant="ghost" size="sm" className="rounded-full" onClick={() => setAsking("reset")}><LockOpen /> Remove PIN</Button> : null}
            <Button variant="ghost" size="sm" className="rounded-full text-destructive" onClick={() => setAsking("delete")}><Trash2 /> Delete…</Button>
          </>
        ) : null}
      </Row>
      {asking ? <Manage kind={asking} profile={profile} ownerLocked={ownerLocked} onClose={() => setAsking(null)} onDone={(p) => (p ? onReset(p) : onDeleted())} /> : null}
    </>
  );
}

/** The owner's confirmation before taking another profile's PIN off or deleting it and all it holds. Deleting asks for the
 *  profile's name typed out; both ask for the owner's own PIN while it has one. A refusal leaves the dialog open. */
function Manage({ kind, profile, ownerLocked, onClose, onDone }: { kind: "reset" | "delete"; profile: Profile; ownerLocked: boolean; onClose: () => void; onDone: (p: Profile | null) => void }) {
  const [typed, setTyped] = useState(""), [pin, setPin] = useState(""), [busy, setBusy] = useState(false);
  const deleting = kind === "delete";
  const ready = (!deleting || typed.trim() === profile.name) && (!ownerLocked || isPin(pin)) && !busy;
  const run = () => {
    setBusy(true);
    const done = deleting
      ? api.remove(profile.id, pin).then(() => { onDone(null); toast(`Deleted ${profile.name}`); })
      : api.reset(profile.id, pin).then((p) => { onDone(p); toast(`${profile.name}'s PIN removed`); });
    done.then(onClose, (e) => { setBusy(false); toast.error(message(e)); });
  };
  return (
    <AlertDialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{deleting ? `Delete ${profile.name}?` : `Remove ${profile.name}'s PIN?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {deleting
              ? `This deletes ${profile.name}'s notes, tasks, tags, lenses, chats and settings from the server. Nothing backs them up, so this can't be undone.`
              : `${profile.name} can open their profile without a PIN and set a new one.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          {deleting ? (
            <div className="space-y-1.5">
              <label htmlFor="profile-delete-name" className="block text-xs font-medium">Type {profile.name} to confirm</label>
              <Input id="profile-delete-name" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </div>
          ) : null}
          {ownerLocked ? (
            <div className="space-y-1.5">
              <label htmlFor="profile-owner-pin" className="block text-xs font-medium">Your PIN</label>
              <Input id="profile-owner-pin" className="w-24 text-center" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(digits(e.target.value))} />
            </div>
          ) : null}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant={deleting ? "destructive" : "default"} disabled={!ready} onClick={(e) => { e.preventDefault(); run(); }}>
            {deleting ? "Delete" : "Remove PIN"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** A new profile, with no PIN yet: its member sets one once they switch to it. */
function Add({ onAdd }: { onAdd: (p: Profile) => void }) {
  const [name, setName] = useState("");
  const add = () => api.create(name.trim()).then((p) => { onAdd(p); setName(""); toast(`Added ${p.name}`); }, (e) => toast.error(message(e)));
  return (
    <Row icon={Plus} title="New profile" htmlFor="profile-add">
      <Input id="profile-add" className="w-40" value={name} maxLength={40} placeholder="Name" onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) void add(); }} />
      <Button variant="outline" size="sm" className="rounded-full" disabled={!name.trim()} onClick={() => void add()}>Add</Button>
    </Row>
  );
}
