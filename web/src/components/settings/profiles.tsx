// Settings → Profiles: this profile's face (a picture or a colour), its name and PIN, locking it now, the server's other profiles to switch to, and a new one.
// A PIN locks the profile in this app, not its data (lib/profile.ts, SECURITY.md). Every change to a locked profile names its PIN.
import { spring, useTempoTransition } from "@animate-ui/react/utils/motion";
import { Check, ImagePlus, KeyRound, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ProfileAvatar } from "@/components/profile-avatar";
import { Group, Page, Row } from "@/components/settings/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COLORS } from "@/core/notes";
import { isPin, profiles, type Profile } from "@/core/profiles";
import { face } from "@/lib/picture";
import { cn } from "@/lib/utils";
import { keepProfiles, knownProfiles, lock, markOpened, PROFILE, switchTo, toneOf } from "@/lib/profile";
import { message } from "@/services/api";
import { recordTransport } from "@/services/records";

const api = profiles(recordTransport);
const digits = (v: string) => v.replace(/\D/g, "").slice(0, 4);

export function Profiles() {
  const [list, setList] = useState(() => knownProfiles() ?? []);
  const keep = (l: Profile[]) => { keepProfiles(l); setList(l); };
  useEffect(() => { api.list().then(keep, (e) => toast.error(message(e))); }, []);
  const me = list.find((p) => p.id === PROFILE);
  const changed = (p: Profile) => keep(list.map((q) => (q.id === p.id ? p : q)));

  return (
    <Page title="Profiles">
      {me ? <Mine key={me.name} me={me} onChange={changed} /> : null}
      <Group title="On this server" hint="Each profile has its own notes, tasks, tags, chats and settings.">
        {list.filter((p) => p.id !== PROFILE).map((p) => (
          <Row key={p.id} lead={<ProfileAvatar profile={p} className="size-8 text-xs" />} title={p.name} detail={p.locked ? "Locked with a PIN" : undefined}>
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => switchTo(p.id, false)}>Switch</Button>
          </Row>
        ))}
        <Add onAdd={(p) => keep([...list, p])} />
      </Group>
    </Page>
  );
}

/** This profile: its face, its name, its PIN, and locking it now. */
function Mine({ me, onChange }: { me: Profile; onChange: (p: Profile) => void }) {
  const [name, setName] = useState(me.name), [pin, setPin] = useState(""), [current, setCurrent] = useState("");
  const change = (c: { name?: string; pin?: string; color?: string; picture?: string }, done: string) =>
    api.change(me.id, { ...c, ...(me.locked ? { current } : {}) }).then((p) => { if (p.locked) markOpened(); onChange(p); setPin(""); setCurrent(""); toast(done); }, (e) => toast.error(message(e)));
  const asked = !me.locked || isPin(current);
  return (
    <Group title="This profile" hint={me.locked ? "Changes need the PIN this profile has now." : "A PIN asks for four digits whenever this profile opens in a tab."}>
      <Face me={me} off={!asked} onChange={(c, done) => void change(c, done)} />
      <Row icon={Pencil} title="Name" htmlFor="profile-name">
        <Input id="profile-name" className="w-40" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        <Button variant="outline" size="sm" className="rounded-full" disabled={!name.trim() || name.trim() === me.name || !asked} onClick={() => void change({ name }, "Renamed")}>Save</Button>
      </Row>
      {me.locked ? (
        <Row icon={KeyRound} title="Current PIN" htmlFor="profile-current">
          <Input id="profile-current" className="w-24 text-center" type="password" inputMode="numeric" autoComplete="off" value={current} onChange={(e) => setCurrent(digits(e.target.value))} />
        </Row>
      ) : null}
      <Row icon={Lock} title={me.locked ? "New PIN" : "PIN"} detail={me.locked ? "Locked with a PIN" : "None"} htmlFor="profile-pin-new">
        <Input id="profile-pin-new" className="w-24 text-center" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(digits(e.target.value))} />
        <Button variant="outline" size="sm" className="rounded-full" disabled={!isPin(pin) || !asked} onClick={() => void change({ pin }, "PIN set")}>Set</Button>
        {me.locked ? <Button variant="ghost" size="sm" className="rounded-full" disabled={!asked} onClick={() => void change({ pin: "" }, "PIN removed")}>Remove</Button> : null}
      </Row>
      {me.locked ? (
        <Row icon={Lock} title="Lock now" detail="This tab asks for the PIN again.">
          <Button variant="outline" size="sm" className="rounded-full" onClick={lock}>Lock</Button>
        </Row>
      ) : null}
    </Group>
  );
}

/** The face: the picture (a photo picked here, cut to its middle square and made small, lib/picture.ts `face`) or, without
 *  one, the initials in a colour picked from the notes' own. The preview pops at each change. */
function Face({ me, off, onChange }: { me: Profile; off: boolean; onChange: (c: { color?: string; picture?: string }, done: string) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const pop = useTempoTransition(spring.pop);
  const pick = (f: File | undefined) => {
    if (f) face(f).then((picture) => onChange({ picture }, "Picture set"), () => toast.error("That file is not a picture this browser can read."));
    if (file.current) file.current.value = "";
  };
  const tone = toneOf(me);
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
          {COLORS.map((c) => (
            <button key={c} type="button" role="radio" data-color={c} aria-label={c} aria-checked={tone === c} disabled={off}
              onClick={() => onChange({ color: c }, "Colour set")}
              className={cn("grid size-7 place-items-center rounded-full border-2 bg-tile text-tile-fg transition-transform hover:scale-110 disabled:opacity-50", tone === c ? "border-tile-fg" : "border-tile-line/50")}>
              {tone === c ? <Check className="size-3.5" /> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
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
