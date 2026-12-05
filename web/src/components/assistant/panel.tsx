// The assistant's panel: the conversation with the agent (or, one click away, the saved chats), its message field and the
// model. The conversation is the provider's `Chat` (provider.tsx), shown here over the AI SDK's useChat: the server's stream
// arrives as parts (thoughts, tool calls, text), a note write waits for the owner's yes on a card (the SDK's tool approval)
// and the turn resumes when it is answered. The chat is a server record, made empty on the first send and named in every
// request; the server writes the messages back, so this component keeps none of its own beyond the screen.
import type { Chat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { Eye, Focus, History, Maximize2, SquarePen, Sparkles, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ChatList } from "@/components/assistant/chat-list";
import { ChatReply } from "@/components/assistant/chat-reply";
import { Composer, useChatThread } from "@/components/assistant/composer";
import { Loaded } from "@/components/loaded";
import { Queue } from "@/components/assistant/queue";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { SUGGEST } from "@/core/agent";
import { usePrefs } from "@/hooks/prefs";
import { useAssistant } from "@/hooks/assistant";
import { setDock } from "@/hooks/dock";
import { useActiveLens } from "@/hooks/lens";
import { useNotes } from "@/hooks/notes";
import { useNarrow } from "@/hooks/media";
import { useTasks } from "@/hooks/todo";
import { pageContext } from "@/lib/assistant";
import { titleOf, useNav } from "@/lib/nav";
import { chatScroll } from "@/lib/scroll";

/** What the assistant sees right now, in a few words: the open note or task, else the list, plus the active lens when on. */
function Seeing() {
  const { view, open, task } = useNav();
  const notes = useNotes().data, tasks = useTasks().data, lens = useActiveLens();
  const c = pageContext({ view, open, task }, { notes, tasks }, "", lens);
  const what = c.note?.title || c.task?.title || titleOf(view);
  return (
    <div className="flex items-center justify-between gap-2 px-1 pb-1.5 text-xs text-faint">
      <p className="flex min-w-0 items-center gap-1.5" title="The agent sees what you have open">
        <Eye className="size-3.5 shrink-0" /><span className="min-w-0 truncate">{what || "Untitled"}</span>
      </p>
      {lens ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand/25 bg-accent/70 px-2 py-0.5 text-[11px] font-medium text-brand"
          title={`Scoped to the “${lens.name}” lens`}>
          <Focus className="size-3 shrink-0" /><span className="max-w-28 truncate">{lens.name}</span>
        </span>
      ) : null}
    </div>
  );
}

function Header({ children }: { children?: ReactNode }) {
  const { goView } = useNav();
  // The phone's dock is a full screen over the app, so it wears the tabs' header (and clears the status bar itself)
  if (useNarrow()) return (
    <PageHeader title="Assistant" icon={<Sparkles className="size-5 shrink-0 text-brand" />} actions={children}
      className="h-[calc(2.75rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] [&_button]:text-dim [&_button_svg:not([class*='size-'])]:size-[22px]" />
  );
  return (
    <header className="flex h-[calc(3rem+env(safe-area-inset-top))] shrink-0 items-center gap-1 border-b border-line px-3 pt-[env(safe-area-inset-top)]">
      <Sparkles className="size-4 shrink-0 text-brand" />
      <h2 className="px-1 text-[15px] font-bold tracking-tight">Assistant</h2>
      <div className="flex-1" />
      {children}
      <Button variant="ghost" size="icon" className="text-dim max-md:hidden" aria-label="Open full-screen chat" title="Open full screen"
        onClick={() => { setDock({ open: false }); void goView({ kind: "chat" }); }}><Maximize2 /></Button>
      <Button variant="ghost" size="icon" className="text-dim max-md:hidden" aria-label="Close the assistant" onClick={() => setDock({ open: false })}><X /></Button>
    </header>
  );
}

function Thread({ chat, onHistory, listing }: { chat: Chat<UIMessage>; onHistory: () => void; listing: boolean }) {
  const t = useChatThread(chat);
  const notesAsk = usePrefs().actions.editNote === "ask";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header>
        <Button variant={listing ? "secondary" : "ghost"} size="icon" className="shrink-0 text-dim" aria-label="Past chats" aria-pressed={listing} disabled={t.busy} onClick={onHistory}><History /></Button>
        {/* A chat with nothing in it is the new chat already: over the chat list the button goes back to it, on it there is nothing to start */}
        <Button variant="ghost" size="icon" className="shrink-0 text-dim" aria-label="New chat" disabled={t.busy || (!t.messages.length && !listing)}
          onClick={() => (t.messages.length ? t.newChat() : t.show())}><SquarePen /></Button>
      </Header>

      {listing ? <ChatList current={chat.id} idle={!t.busy} onDone={onHistory} /> : (
        <>
          <div ref={t.scroller} data-scroll-restoration-id={chatScroll(chat.id)} onScroll={t.onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="space-y-4 px-4 py-5">
              {!t.messages.length && (
                <div className="space-y-3 pt-4">
                  <p className="text-sm text-dim">
                    {!t.model && t.models ? `The server has no ${t.models.provider} key yet, so the agent is off.`
                      : `Finds things in your notes, and notes what you tell it. It sees what you have open. ${notesAsk ? "It asks before it changes a note." : "What it may do without asking is in Settings."}`}
                  </p>
                  {t.model ? (
                    <div className="flex flex-wrap gap-2">
                      {SUGGEST.map((s) => <Button key={s} variant="outline" className="h-auto whitespace-normal rounded-full py-1.5 text-left" onClick={() => t.suggest(s)}>{s}</Button>)}
                    </div>
                  ) : null}
                </div>
              )}
              <ChatReply live={t.live} mine="bubble" working="Thinking…" canRetry={!!t.model} />
            </div>
          </div>

          <div className="shrink-0 border-t border-line px-3 pt-3 pb-3 md:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Queue items={t.queue} paused={t.paused || (!!t.error && !t.busy)} live={t.busy} sending={t.sending} onSteer={t.steerNow} onResume={t.resumeQueue}
              onRemove={t.dequeue} onEdit={t.editQueued} />
            <Seeing />
            <Composer field={t.field} input={t.input} setInput={t.setInput} about={t.about} setAbout={t.setAbout}
              files={t.files} setFiles={t.setFiles} pick={t.pick} onKey={t.onKey} go={t.go} stopReply={t.stopReply}
              choice={t.choice} model={t.model} busy={t.busy} asked={t.asked} ready={t.ready} />
          </div>
        </>
      )}
    </div>
  );
}

/** The panel's content: `chat` is the provider's, null until the saved one has loaded. */
export function Panel() {
  const { chat, focusKey } = useAssistant();
  // The chat list is open for as long as nothing asks for the field (a handoff's draft brings the thread back)
  const [listedAt, setListedAt] = useState<number>();
  const listing = listedAt === focusKey;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Loaded loading={!chat} blurred={false} frame="h-full min-h-0" className="h-full"
        skeleton={<><Header /><div className="space-y-3 p-4"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-24" /></div></>}>
        {chat ? <Thread key={chat.id} chat={chat} listing={listing} onHistory={() => setListedAt(listing ? undefined : focusKey)} /> : null}
      </Loaded>
    </div>
  );
}
