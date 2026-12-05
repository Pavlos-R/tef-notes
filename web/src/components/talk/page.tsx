// Talk, a page of its own (`/talk`, routes/_app/talk.tsx): a spoken conversation with the assistant. The orb is the conversation (what
// it is doing, how loud each side is: orb.tsx); beside or under it what was said and done (transcript.tsx, the Ask panel's own
// cards and widgets), and what waits for a tap in the tray, in reach. One obvious action: Start; live, Mute and End, at the bottom where
// a thumb is. The conversation itself is the provider's (provider.tsx), so it goes on while the assistant opens notes and this page
// is left (the pill in pill.tsx brings it back). One column (a phone's, or a window with the assistant's dock beside the page): the orb,
// then the transcript, then the controls (over the tab bar, on a phone); on a phone the orb steps back to a small one as soon as there is
// something said or a card, so what the agent shows has the room. Where the page itself is wide (a container query, not the window's width, which the dock takes from): the orb and
// controls on the left, the transcript and tray on the right. The time and cost so far are a quiet readout, since whether Talk is worth keeping is what it is here to find out.
import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import { AutoHeight } from "@animate-ui/react/primitives/effects/auto-height";
import { spring, transition, useTempoTransition } from "@animate-ui/react/utils/motion";
import { AudioLines, Focus, History, Maximize2, Mic, MicOff, PhoneOff, Plus, RotateCw, TriangleAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, type HTMLAttributes, type ReactNode } from "react";
import { ModelMenu } from "@/components/assistant/model-menu";
import { Empty } from "@/components/empty";
import { PageHeader } from "@/components/page-header";
import { Swap } from "@/components/swap";
import { Orb } from "@/components/talk/orb";
import { Tray, Transcript } from "@/components/talk/transcript";
import { Button } from "@/components/ui/button";
import { useActiveLens } from "@/hooks/lens";
import { useNarrow } from "@/hooks/media";
import { useNow } from "@/hooks/now";
import { useTalkModel } from "@/hooks/agent";
import { useAssistant } from "@/hooks/assistant";
import { useTalk, useTalkStatus } from "@/hooks/talk";
import { earCostOf } from "@/core/talk";
import { haptic } from "@/lib/haptics";
import { clock, money, rowsOf, type TalkState } from "@/lib/talk";
import { cn } from "@/lib/utils";

const LABEL: Record<TalkState, string> = {
  idle: "Ready", connecting: "Connecting", listening: "Listening", thinking: "Thinking", speaking: "Speaking", working: "Working", waiting: "Waiting for you", failed: "Stopped",
};

/** The time and Fish's cost so far, small: the ear's open seconds plus the voice's bytes (the model's tokens are a chat's
 *  and not counted); the split on hover, for whoever wants the detail. */
function Readout() {
  const { startedAt, endedAt, usage } = useTalk();
  const now = useNow(endedAt ? 3_600_000 : 1000);
  if (startedAt == null) return null;
  const seconds = ((endedAt ?? now) - startedAt) / 1000;
  const ear = earCostOf(seconds), voice = usage?.cost ?? 0;
  const detail = `Fish: listening ${money(ear)}, voice ${money(voice)}${usage ? ` (${usage.said.toLocaleString()} characters said)` : ""}. The model's tokens are not included.`;
  return (
    <p className="min-w-0 truncate text-xs tabular-nums text-faint" title={detail}>
      {clock(seconds)} · $<SlidingNumber number={ear + voice} decimalPlaces={ear + voice < 0.1 ? 3 : 2} initiallyStable />
    </p>
  );
}

/** What the page says when there is nothing yet: what Talk is, and where the voice and the notes it reads go. */
function About() {
  return (
    <div className="space-y-1.5 text-center">
      <p className="text-balance text-[15px] leading-snug text-dim">Speak with the assistant and hear it answer, as in Ask. Your voice goes to Fish Audio to be written down, and the replies to be spoken; what it reads from your notes goes to the chat model, as in Ask. Each conversation is kept with Ask's chats.</p>
    </div>
  );
}

/** Which model Talk thinks with (Ask's unless set here), and the conversation's chat in Ask's history once there is one. */
function Thinking({ compact }: { compact?: "narrow" | "always" }) {
  const { phase, chat } = useTalk();
  const { openChat } = useAssistant();
  const live = phase === "connecting" || phase === "live";
  return (
    <div className="flex items-center gap-1">
      <ModelMenu choice={useTalkModel()} disabled={live} align="end" compact={compact} />
      {chat && !live ? (
        <Button variant="ghost" size="icon" className="size-8 rounded-full text-dim" aria-label="Open this conversation in Ask" title="Open in Ask" onClick={() => openChat(chat)}>
          <History className="size-4" />
        </Button>
      ) : null}
    </div>
  );
}

/** A refusal or a failure, with how to put it right. */
function Failure({ message, mic }: { message: string; mic: boolean }) {
  return (
    <div role="alert" className="mx-auto w-full max-w-2xl px-4 pb-3">
      <div className="space-y-1.5 rounded-xl border border-down/40 bg-down/10 p-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-down"><TriangleAlert className="size-4" /> {mic ? "No microphone" : "Talk stopped"}</p>
        <p className="break-words text-[13px] text-dim">{message}</p>
        {mic ? <p className="text-[13px] text-dim">Open this site's settings in the browser (on Android, press and hold the app's icon, then App info, Permissions), allow the microphone, and try again.</p> : null}
      </div>
    </div>
  );
}

/** Start while there is no conversation (Try again after a failure); Mute and End while there is. */
function Controls() {
  const { phase, muted, session, chat } = useTalk();
  const resumable = phase === "idle" && !!chat;
  const swap = useTempoTransition(transition.swap), pop = useTempoTransition(spring.pop);
  const live = phase === "connecting" || phase === "live";
  const move = { initial: { opacity: 0, scale: 0.92 }, animate: { opacity: 1, scale: 1, transition: { ...pop, opacity: swap } }, exit: { opacity: 0, scale: 0.92, transition: swap } };
  return (
    <div className="relative flex h-14 w-full max-w-sm justify-center">
      <AnimatePresence mode="popLayout" initial={false}>
        {live ? (
          <motion.div key="live" className="flex w-full items-center justify-center gap-3" {...move}>
            <Button variant={muted ? "secondary" : "outline"} size="icon-lg" disabled={phase !== "live"} aria-label={muted ? "Unmute" : "Mute"} aria-pressed={muted} title={muted ? "Unmute" : "Mute"}
              className="size-14 shrink-0 rounded-full [&_svg:not([class*='size-'])]:size-6" onClick={() => { haptic("tap"); session.mute(!muted); }}>
              <Swap id={muted ? "off" : "on"}>{muted ? <MicOff /> : <Mic />}</Swap>
            </Button>
            <Button variant="destructive" className="h-14 min-w-40 flex-1 rounded-full px-6 text-base [&_svg:not([class*='size-'])]:size-5" onClick={() => { haptic("tick"); session.end(); }}>
              <PhoneOff /> End
            </Button>
          </motion.div>
        ) : (
          resumable ? (
            <motion.div key="resume" className="flex w-full items-center justify-center gap-3" {...move}>
              <Button variant="outline" className="h-14 flex-1 rounded-full text-base [&_svg:not([class*='size-'])]:size-5" onClick={() => { haptic("start"); session.start(); }}>
                <Plus /> New
              </Button>
              <Button className="h-14 flex-1 rounded-full text-base [&_svg:not([class*='size-'])]:size-5" onClick={() => { haptic("start"); session.start({ resume: true }); }}>
                <Mic /> Continue
              </Button>
            </motion.div>
          ) : (
            <motion.div key="start" className="flex w-full justify-center" {...move}>
              <Button className="h-14 w-full max-w-xs rounded-full text-base [&_svg:not([class*='size-'])]:size-5" onClick={() => { haptic("start"); session.start({ resume: phase === "failed" }); }}>
                {phase === "failed" ? <RotateCw /> : <Mic />} {phase === "failed" ? "Try again" : "Start talking"}
              </Button>
            </motion.div>
          )
        )}
      </AnimatePresence>
    </div>
  );
}

/** The stage: the orb, and in words what the conversation is doing. On a phone, once anything is said or a card waits, the orb steps back (scaled, and the
 *  stage's height follows on the disclosure's tween) to leave the transcript and cards the room. */
function Stage({ state, muted, compact }: { state: TalkState; muted: boolean; compact: boolean }) {
  const glide = useTempoTransition(spring.slide);
  const label = state === "listening" && muted ? "Muted" : LABEL[state];
  return (
    <section aria-label="Conversation" data-compact={compact || undefined}
      className={cn("relative grid shrink-0 grid-rows-[minmax(0,1fr)] place-items-center pb-9 transition-[height] duration-[350ms] ease-[cubic-bezier(0.215,0.61,0.355,1)] motion-reduce:transition-none",
        "h-[calc(min(56vw,28dvh)+3rem)] data-compact:h-28 @3xl:col-start-1 @3xl:row-start-1 @3xl:h-auto")}>
      <motion.div initial={false} animate={{ scale: compact ? 0.32 : 1 }} transition={glide} className="w-[min(56vw,28dvh)] @3xl:w-[min(34cqw,24rem,50dvh)]">
        <Orb state={state} muted={muted} className="w-full" />
      </motion.div>
      <p role="status" className={cn("absolute inset-x-0 bottom-0 grid h-9 place-items-center text-sm font-medium", state === "waiting" ? "text-brand" : state === "failed" ? "text-down" : "text-dim")}>
        <Swap id={label}>{label}</Swap>
      </p>
    </section>
  );
}

/** A notice under the transcript opens and closes its own room (the box follows its content). */
function Notice({ id, children }: { id: string; children: ReactNode }) {
  const fade = useTempoTransition(transition.fade);
  return (
    <AutoHeight deps={[id]}>
      <AnimatePresence initial={false} mode="popLayout">
        {children ? <motion.div key={id} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }} exit={{ opacity: 0, transition: fade }}>{children}</motion.div> : null}
      </AnimatePresence>
    </AutoHeight>
  );
}

/** The conversation: the route's whole page, or (`panel`) the assistant button's small panel at a window's corner, which
 *  draws it as a phone does: one column, the orb stepping back, its own header with Expand (to the page) and Close. The header is what the panel is moved by: `bar` is its
 *  pointer handlers, `grip` the handle drawn at its start (panel.tsx). */
export function Conversation({ panel }: { panel?: { onExpand: () => void; onClose: () => void; bar: HTMLAttributes<HTMLDivElement>; grip: ReactNode } }) {
  const t = useTalk();
  const lens = useActiveLens();
  const phone = useNarrow() || !!panel;
  const { rows, pending } = useMemo(() => rowsOf(t.messages), [t.messages]);
  const live = t.phase === "live";
  const waiting = pending.length > 0;
  const tail = t.messages.at(-1);
  const lensPill = lens ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand/25 bg-accent/70 px-2 py-0.5 text-xs font-medium text-brand"
      title={`Scoped to the “${lens.name}” lens`}>
      <Focus className="size-3 shrink-0" /><span className="max-w-28 truncate">{lens.name}</span>
    </span>
  ) : null;
  return (
    <main className="@container relative h-full min-w-0 flex-1 overflow-hidden">
      {panel ? null : <>
        <div className="pointer-events-none absolute top-7 left-8 z-10 hidden items-center gap-3 md:flex">
          <h1 className="text-3xl font-bold tracking-tight">Talk</h1>{lensPill}<Readout />
        </div>
        <div className="absolute top-6 right-6 z-10 hidden md:block"><Thinking /></div>
      </>}
      <div className="flex h-full flex-col @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)] @3xl:grid-rows-[minmax(0,1fr)_auto] @5xl:grid-cols-[minmax(0,1fr)_minmax(26rem,34rem)]">
        {panel ? (
          <div {...panel.bar} className="flex h-14 shrink-0 cursor-grab touch-none items-center gap-2 border-b border-line pr-1.5 pl-1.5 select-none active:cursor-grabbing">
            {panel.grip}
            <AudioLines className="size-4 shrink-0 text-brand" />
            <div className="flex min-w-0 flex-1 flex-col justify-center leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold">Talk</span>
                {lensPill}
              </div>
              <Readout />
            </div>
            <Thinking compact="always" />
            <Button variant="ghost" size="icon" className="size-8 rounded-full text-dim" aria-label="Open Talk's page" title="Expand" onClick={panel.onExpand}><Maximize2 className="size-4" /></Button>
            <Button variant="ghost" size="icon" className="size-8 rounded-full text-dim" aria-label="Close the panel" title="Close" onClick={panel.onClose}><X className="size-4" /></Button>
          </div>
        ) : <PageHeader title="Talk" icon={<AudioLines className="size-5 shrink-0 text-brand" />} actions={<>{lensPill}<Readout /><Thinking compact="narrow" /></>} className="md:hidden" />}
        <Stage state={t.state} muted={t.muted} compact={phone && (waiting || rows.length > 0)} />
        <div className="flex min-h-0 flex-1 flex-col @3xl:col-start-2 @3xl:row-start-1 @3xl:border-l @3xl:border-line">
          <Transcript rows={rows} live={live} state={t.state} newest={tail?.id} empty={<About />} />
          <Notice id={t.failure ? "failure" : ""}>{t.failure ? <Failure message={t.failure.message} mic={t.failure.mic} /> : null}</Notice>
        </div>
        <div className="@3xl:col-start-2 @3xl:row-start-2 @3xl:border-l @3xl:border-line"><Tray pending={pending} last={tail} /></div>
        <div className={cn("flex shrink-0 justify-center px-5 pt-2 @3xl:col-start-1 @3xl:row-start-2 @3xl:pb-10", panel ? "pb-4" : "pb-3 max-md:pb-[calc(var(--under-tabs)+0.5rem)] md:pb-8")}>
          <Controls />
        </div>
      </div>
    </main>
  );
}

/** The route's component: Talk where the server has it, and a line saying so where it hasn't. */
export function TalkPage() {
  const status = useTalkStatus(), phone = useNarrow();
  if (status.data) return <Conversation />;
  return (
    <main className="flex h-full min-w-0 flex-1 flex-col">
      {phone ? <PageHeader title="Talk" icon={<AudioLines className="size-5 shrink-0 text-brand" />} /> : null}
      <div className="grid min-h-0 flex-1 place-items-center p-6">
        {status.isPending ? null : (
          <Empty icon={AudioLines}>
            <p className="text-sm text-faint">{status.isError ? "The server can't be reached." : "Talk isn't set up on this server."}</p>
          </Empty>
        )}
      </div>
    </main>
  );
}
