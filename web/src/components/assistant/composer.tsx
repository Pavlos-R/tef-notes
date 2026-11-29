// Shared chat thread state and composer bar, used by both the sidebar dock (panel.tsx) and the full-screen Chat page (chat-page.tsx).
import { useChat, type Chat } from "@ai-sdk/react";
import type { FileUIPart, UIMessage } from "ai";
import { ArrowUp, FileText, ListPlus, Plus, Square, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type RefObject } from "react";
import { toast } from "sonner";
import { ModelMenu } from "@/components/assistant/model-menu";
import { NoteChip } from "@/components/assistant/note-chip";
import { MicButton } from "@/components/mic-button";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ATTACH_ACCEPT, ATTACH_MAX } from "@/core/assistant";
import { aboutNotes, askedAbout, type NoteRef } from "@/core/handoff";
import { useModel, type ModelChoice } from "@/hooks/agent";
import { useAssistant } from "@/hooks/assistant";
import { dictateInto } from "@/hooks/dictation";
import { useStick } from "@/hooks/stick";
import { asking, held } from "@/lib/ask";
import { attachment } from "@/lib/attach";
import { pausedAs, queueOf, without, type Queued } from "@/lib/chat-queue";
import { keepFocus } from "@/lib/keys";
import { cn } from "@/lib/utils";
import { steer } from "@/services/agent";
import { message as errorText } from "@/services/api";

/** A finger or a phone-width window, where focusing the field opens the on-screen keyboard: the field is never focused unasked (a
 *  new chat, a chat opened, a handoff leave it for a tap) and sending closes the keyboard. A laptop focuses it and keeps it for the
 *  next line. */
const softKeyboard = () => matchMedia("(pointer: coarse), (max-width: 767px)").matches;

/** The files waiting to go with the next message: a photo as its thumbnail, a PDF as its name, each with its remove button. */
export function Attached({ files, remove }: { files: FileUIPart[]; remove: (i: number) => void }) {
  if (!files.length) return null;
  return (
    <div className="flex gap-2 overflow-x-auto px-1 pt-1 pb-2">
      {files.map((f, i) => (
        <div key={i} className="relative shrink-0">
          {f.mediaType.startsWith("image/") ? <img src={f.url} alt={f.filename ?? "Photo"} className="size-14 rounded-lg border border-line object-cover" />
            : <div className="flex h-14 w-36 items-center gap-2 rounded-lg border border-line bg-raised px-2 text-xs"><FileText className="size-4 shrink-0 text-dim" /><span className="line-clamp-2 break-all">{f.filename}</span></div>}
          <button type="button" aria-label={`Remove ${f.filename ?? "attachment"}`} onClick={() => remove(i)}
            className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full border border-line bg-card text-dim hover:text-fg"><X className="size-3" /></button>
        </div>
      ))}
    </div>
  );
}

/** Shared live thread controller: streaming, attachments, message queue, steering, scroll stickiness, and send/stop handlers. */
export function useChatThread(chat: Chat<UIMessage>) {
  const { input, setInput, about, setAbout, focusKey, show, send, stop, newChat, queues, requeue, enqueue } = useAssistant();
  const choice = useModel(), { model, models } = choice;
  const live = useChat<UIMessage>({ chat }), { messages, regenerate, status, error } = live;
  const busy = status === "submitted" || status === "streaming";

  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (!softKeyboard()) field.current?.focus(); }, [focusKey]);
  const last = messages[messages.length - 1];
  const asked = asking(last);
  const ready = !!model && !asked;

  // Files for the next message: here, not in the provider, since a draft carried to another chat would carry them too
  const [files, setFiles] = useState<FileUIPart[]>([]);
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = [...(e.target.files ?? [])];
    e.target.value = "";
    const room = ATTACH_MAX - files.length;
    if (chosen.length > room) toast.error(`At most ${ATTACH_MAX} files on one message.`);
    const read = await Promise.allSettled(chosen.slice(0, Math.max(0, room)).map(attachment));
    for (const r of read) if (r.status === "rejected") toast.error((r.reason as Error).message);
    setFiles((fs) => [...fs, ...read.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []))].slice(0, ATTACH_MAX));
    field.current?.focus();
  };

  // Follow the newest line while it is being written, unless the user scrolled up to read
  const { el: scroller, onScroll, follow } = useStick<HTMLDivElement>(messages, status);

  // Typed while a reply runs: queued, sent one at a time once the turn is over (queue.tsx). Stop and a failed turn pause it.
  const id = chat.id, { items: queue, paused } = queueOf(queues, id);
  const dequeue = (q: number) => requeue(id, without(q)), setPaused = (on: boolean) => requeue(id, pausedAs(on));
  const blocked = busy || held(last) || !!error;

  const [sending, setSending] = useState<ReadonlySet<number>>(new Set());
  const mark = (qid: number, on: boolean) => setSending((s) => { const n = new Set(s); if (on) n.add(qid); else n.delete(qid); return n; });
  const steerNow = (q: Queued) => {
    mark(q.id, true);
    steer(id, q.text)
      .then((delivered) => { if (delivered) dequeue(q.id); })
      .catch((e: unknown) => toast.error(errorText(e)))
      .finally(() => mark(q.id, false));
  };

  const draining = useRef(false);
  useEffect(() => {
    const first = queue[0];
    if (blocked || paused || !model || !first || sending.has(first.id) || draining.current) return;
    draining.current = true;
    follow();
    void send(first.text, first.files).then((ok) => {
      draining.current = false;
      requeue(id, ok ? without(first.id) : pausedAs(true));
    });
  }, [blocked, paused, model, queue, sending, send, follow, requeue, id]);

  const go = async (raw: string) => {
    const typed = raw.trim(), sent = files, notes = about;
    if ((!typed && !sent.length) || !ready) return;
    const text = aboutNotes(notes) + typed;
    setInput("");
    setFiles([]);
    setAbout([]);
    if (busy || queue.length) { enqueue(id, text, sent); return; }
    follow();
    if (!(await send(text, sent))) { setInput(typed); setFiles(sent); setAbout(notes); return; }
    if (softKeyboard()) field.current?.blur();
  };

  const suggest = (s: string) => { if (s.endsWith("?")) void go(s); else { setInput(s.replace(/…$/, " ")); field.current?.focus(); } };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); void go(input); }
  };

  const editQueued = (q: Queued) => {
    dequeue(q.id);
    const a = askedAbout(q.text);
    setInput(a.rest);
    setAbout(a.notes);
    setFiles(q.files);
    field.current?.focus();
  };

  const resumeQueue = () => {
    setPaused(false);
    if (error) void regenerate();
  };

  const stopReply = () => {
    if (queue.length) setPaused(true);
    void stop();
  };

  return {
    live, messages, status, error, busy, asked, ready,
    choice, model, models,
    input, setInput, about, setAbout, files, setFiles, pick,
    field, scroller, onScroll,
    queue, paused, sending, dequeue, steerNow, editQueued, resumeQueue,
    go, suggest, onKey, stopReply, show, newChat,
  };
}

/** The rounded prompt bar shared by the dock and the full-screen chat page. */
export function Composer({
  field, input, setInput, about, setAbout, files, setFiles, pick, onKey, go, stopReply,
  choice, model, busy, asked, ready, size = "compact", className,
}: {
  field: RefObject<HTMLTextAreaElement | null>;
  input: string;
  setInput: (text: string) => void;
  about: NoteRef[];
  setAbout: (notes: NoteRef[]) => void;
  files: FileUIPart[];
  setFiles: (fn: (fs: FileUIPart[]) => FileUIPart[]) => void;
  pick: (e: ChangeEvent<HTMLInputElement>) => Promise<void>;
  onKey: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  go: (raw: string) => Promise<void>;
  stopReply: () => void;
  choice: ModelChoice;
  model: string | undefined;
  busy: boolean;
  asked: boolean;
  ready: boolean;
  size?: "compact" | "hero";
  className?: string;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const hero = size === "hero";
  return (
    <div className={cn(
      "rounded-3xl border border-line bg-card transition-[border-color,box-shadow] focus-within:border-ring",
      hero ? "p-3 shadow-md/5 focus-within:border-brand/50 focus-within:ring-2 focus-within:ring-brand/15 dark:shadow-none" : "p-2",
      className,
    )}>
      {about.length ? (
        <div className="flex flex-wrap gap-1.5 px-1 pt-1 pb-1.5">
          {about.map((n) => <NoteChip key={n.path} note={n} remove={() => setAbout(about.filter((x) => x.path !== n.path))} />)}
        </div>
      ) : null}
      <Attached files={files} remove={(i) => setFiles((fs) => fs.filter((_, j) => j !== i))} />
      <Textarea ref={field} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} rows={hero ? 2 : 1} disabled={!model}
        placeholder={asked ? "Answer the card above first" : hero ? "Ask anything about your notes, tasks, or ideas…" : "Ask, or tap the mic and say what to note"}
        className={cn(
          "resize-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent",
          hero ? "max-h-56 min-h-14 px-2.5 py-2 text-[15px] leading-relaxed" : "max-h-48 min-h-9 px-2 py-1.5",
        )} />
      <div className={cn("flex items-center gap-1", hero ? "pt-2" : "pt-1")}>
        <input ref={picker} type="file" accept={ATTACH_ACCEPT} multiple hidden onChange={(e) => { void pick(e); }} />
        <Button variant="ghost" size="icon" className="shrink-0 rounded-full text-dim" aria-label="Attach photos or PDFs" title="Attach photos or PDFs"
          disabled={!model || files.length >= ATTACH_MAX} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={() => picker.current?.click()}><Plus /></Button>
        <div className="flex-1" />
        <ModelMenu choice={choice} disabled={busy} align="end" />
        <MicButton onText={(t) => dictateInto(field.current, field.current?.value ?? input, t, setInput)} />
        {busy && (input.trim() || files.length) ? (
          <Button size="icon" variant="secondary" className="shrink-0 rounded-full" aria-label="Queue" title="Send when the reply ends" onPointerDown={keepFocus} onMouseDown={keepFocus} disabled={!ready} onClick={() => { void go(input); }}><ListPlus /></Button>
        ) : null}
        {busy ? (
          <Button size="icon" className="shrink-0 rounded-full" aria-label="Stop" onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={stopReply}><Square className="fill-current" /></Button>
        ) : (
          <Button size="icon" className="shrink-0 rounded-full" aria-label="Send" onPointerDown={keepFocus} onMouseDown={keepFocus} disabled={!ready || (!input.trim() && !files.length)} onClick={() => { void go(input); }}><ArrowUp /></Button>
        )}
      </div>
    </div>
  );
}
