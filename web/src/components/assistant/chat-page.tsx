// Dedicated full-screen assistant chat (`/chat`, routes/_app/chat.tsx): saved chats in a collapsible left sidebar beside a
// full-bleed conversation stage. An empty chat greets the owner with a centered prompt bar and suggestions; once the first
// message goes, it transitions smoothly into the full-width thread. Shares the provider's active `Chat` with the dock, so
// opening a note or moving between screens never loses a stream or draft.
import type { Chat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { spring, transition, useShouldReduceMotion, useTempoTransition } from "@animate-ui/react/utils/motion";
import { History, PanelLeftClose, PanelLeftOpen, Search, Sparkles, SquarePen, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { ChatList } from "@/components/assistant/chat-list";
import { ChatReply } from "@/components/assistant/chat-reply";
import { Composer, useChatThread } from "@/components/assistant/composer";
import { Queue } from "@/components/assistant/queue";
import { Loaded } from "@/components/loaded";
import { PageHeader } from "@/components/page-header";
import { Swap } from "@/components/swap";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { SUGGEST } from "@/core/agent";
import { useChats } from "@/hooks/agent";
import { useAssistant } from "@/hooks/assistant";
import { useActiveLens } from "@/hooks/lens";
import { useNarrow } from "@/hooks/media";
import { usePrefs } from "@/hooks/prefs";
import { chatScroll } from "@/lib/scroll";
import { cn } from "@/lib/utils";

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function Sidebar({ current, idle, canNew, onNew, onPick }: {
  current: string;
  idle: boolean;
  canNew: boolean;
  onNew: () => void;
  onPick?: () => void;
}) {
  const { data } = useChats();
  const [query, setQuery] = useState("");
  const showSearch = (data?.length ?? 0) > 4 || query.length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line/70 px-3">
        <span className="px-1 text-sm font-semibold tracking-tight text-fg">Chats</span>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 rounded-full px-2.5 text-xs font-medium text-dim hover:text-fg"
          disabled={!canNew} onClick={() => { onNew(); onPick?.(); }}>
          <SquarePen className="size-3.5" /> New chat
        </Button>
      </div>
      {showSearch ? (
        <div className="shrink-0 px-2.5 pt-2.5 pb-1">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 size-3.5 text-faint" />
            <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats…" aria-label="Search chats"
              className="h-8 w-full rounded-full border border-line/80 bg-card pr-7 pl-8 text-xs text-fg placeholder:text-faint focus:border-ring focus:outline-none" />
            {query ? (
              <button type="button" aria-label="Clear search" onClick={() => setQuery("")}
                className="absolute right-2 grid size-4 place-items-center rounded-full text-faint hover:text-fg">
                <X className="size-3" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="min-h-0 flex-1">
        <ChatList current={current} idle={idle} grouped query={query} onDone={onPick} />
      </div>
    </div>
  );
}

function ChatStage({ chat }: { chat: Chat<UIMessage> }) {
  const t = useChatThread(chat);
  const { data: chats } = useChats();
  const lens = useActiveLens();
  const notesAsk = usePrefs().actions.editNote === "ask";
  const narrow = useNarrow();
  const reduce = useShouldReduceMotion();
  const reflow = useTempoTransition(spring.reflow);
  const fade = useTempoTransition(transition.fade);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const empty = t.messages.length === 0;
  const activeTitle = chats?.find((c) => c.id === chat.id)?.title;
  const canNew = !t.busy && !empty;

  return (
    <div data-assistant className="flex h-full min-h-0 w-full flex-1 overflow-hidden">
      {/* Desktop collapsible chat history sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarOpen ? 272 : 0, opacity: sidebarOpen ? 1 : 0 }}
        transition={reduce ? { duration: 0 } : reflow}
        className={cn("hidden shrink-0 overflow-hidden md:block", sidebarOpen && "border-r border-line")}
        aria-hidden={!sidebarOpen}
        inert={!sidebarOpen}
      >
        <div className="h-full w-[272px]">
          <Sidebar current={chat.id} idle={!t.busy} canNew={canNew} onNew={t.newChat} />
        </div>
      </motion.aside>

      {/* Mobile chat history drawer */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetTitle className="sr-only">Chats</SheetTitle>
          <Sidebar current={chat.id} idle={!t.busy} canNew={canNew} onNew={t.newChat} onPick={() => setDrawerOpen(false)} />
        </SheetContent>
      </Sheet>

      {/* Main full-screen chat canvas */}
      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-bg">
        {narrow ? (
          <PageHeader
            title={empty ? "Chat" : activeTitle || "Chat"}
            icon={<Sparkles className="size-5 shrink-0 text-brand" />}
            actions={
              <>
                <Button variant="ghost" size="icon" className="text-dim" aria-label="Past chats" disabled={t.busy} onClick={() => setDrawerOpen(true)}><History /></Button>
                <Button variant="ghost" size="icon" className="text-dim" aria-label="New chat" disabled={!canNew} onClick={t.newChat}><SquarePen /></Button>
              </>
            }
          />
        ) : (
          <header className={cn("flex h-12 shrink-0 items-center gap-2 px-3 transition-colors", !empty && "border-b border-line/60")}>
            <Button variant="ghost" size="icon" className="size-8 shrink-0 text-dim hover:text-fg"
              aria-label={sidebarOpen ? "Hide chats sidebar" : "Show chats sidebar"}
              title={sidebarOpen ? "Hide chats" : "Show chats"}
              onClick={() => setSidebarOpen((o) => !o)}>
              {sidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
            </Button>
            {!empty ? (
              <div className="min-w-0 flex-1">
                <Swap id={activeTitle || "new"}>
                  <h1 className="truncate text-sm font-semibold tracking-tight text-fg">{activeTitle || "New chat"}</h1>
                </Swap>
              </div>
            ) : (
              <div className="flex-1" />
            )}
            {lens ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/25 bg-accent/70 px-2.5 py-0.5 text-xs font-medium text-brand">
                {lens.name}
              </span>
            ) : null}
            {!empty && !sidebarOpen ? (
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 rounded-full px-2.5 text-xs font-medium text-dim hover:text-fg"
                disabled={!canNew} onClick={t.newChat}>
                <SquarePen className="size-3.5" /> New chat
              </Button>
            ) : null}
          </header>
        )}

        <AnimatePresence mode="wait" initial={false}>
          {empty ? (
            <motion.div
              key="empty"
              initial={reduce ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0, transition: fade }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8, transition: fade }}
              className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 pt-6 pb-16 sm:px-8 max-md:pb-[calc(var(--under-tabs)+2rem)]"
            >
              {/* Soft ambient brand glow behind the hero */}
              <div aria-hidden className="pointer-events-none absolute top-1/2 left-1/2 h-72 w-[36rem] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand/[0.07] blur-3xl" />

              <div className="relative z-10 flex w-full max-w-2xl flex-col items-center">
                <div className="mb-5 grid size-12 place-items-center rounded-2xl bg-accent text-brand ring-1 ring-brand/15 shadow-xs">
                  <Sparkles className="size-6" />
                </div>

                <h1 className="text-center text-2xl font-bold tracking-tight text-fg sm:text-3xl">
                  {greeting()}
                </h1>
                <p className="mt-2 max-w-md text-center text-sm text-dim">
                  {!t.model && t.models
                    ? `The server has no ${t.models.provider} key yet, so the agent is off.`
                    : `Ask about your notes and tasks, or tell it what to remember. ${notesAsk ? "It asks before changing a note." : "Auto-write rules are in Settings."}`}
                </p>

                <div className="mt-7 w-full">
                  <Composer
                    size="hero"
                    field={t.field} input={t.input} setInput={t.setInput} about={t.about} setAbout={t.setAbout}
                    files={t.files} setFiles={t.setFiles} pick={t.pick} onKey={t.onKey} go={t.go} stopReply={t.stopReply}
                    choice={t.choice} model={t.model} busy={t.busy} asked={t.asked} ready={t.ready}
                  />
                </div>

                {t.model ? (
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {SUGGEST.map((s) => (
                      <Button key={s} variant="outline" size="sm"
                        className="h-auto whitespace-normal rounded-full border-line/80 bg-card/70 px-3.5 py-1.5 text-left text-xs font-medium text-dim hover:border-brand/35 hover:bg-accent/60 hover:text-fg"
                        onClick={() => t.suggest(s)}>
                        {s}
                      </Button>
                    ))}
                  </div>
                ) : null}
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="thread"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1, transition: fade }}
              exit={{ opacity: 0, transition: fade }}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div ref={t.scroller} data-scroll-restoration-id={chatScroll(chat.id)} onScroll={t.onScroll}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6 sm:px-6">
                  <ChatReply live={t.live} mine="bubble" working="Thinking…" canRetry={!!t.model} />
                </div>
              </div>

              <div className="shrink-0 px-4 pt-2 pb-4 sm:px-6 max-md:pb-[calc(var(--under-tabs)+0.75rem)] md:pb-[max(1rem,env(safe-area-inset-bottom))]">
                <div className="mx-auto w-full max-w-3xl">
                  <Queue items={t.queue} paused={t.paused || (!!t.error && !t.busy)} live={t.busy} sending={t.sending}
                    onSteer={t.steerNow} onResume={t.resumeQueue} onRemove={t.dequeue} onEdit={t.editQueued} />
                  <Composer
                    field={t.field} input={t.input} setInput={t.setInput} about={t.about} setAbout={t.setAbout}
                    files={t.files} setFiles={t.setFiles} pick={t.pick} onKey={t.onKey} go={t.go} stopReply={t.stopReply}
                    choice={t.choice} model={t.model} busy={t.busy} asked={t.asked} ready={t.ready}
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}

/** The `/chat` route's component. */
export function ChatPage() {
  const { chat } = useAssistant();
  return (
    <div className="flex h-full min-h-0 w-full flex-1">
      <Loaded loading={!chat} blurred={false} frame="h-full min-h-0 w-full flex-1" className="h-full w-full"
        skeleton={
          <div className="flex h-full w-full">
            <div className="hidden w-[272px] shrink-0 space-y-2 border-r border-line p-3 md:block">
              <Skeleton className="h-8 w-full rounded-lg" />
              <Skeleton className="h-12 w-full rounded-lg" />
              <Skeleton className="h-12 w-full rounded-lg" />
            </div>
            <div className="grid flex-1 place-items-center p-6">
              <Skeleton className="h-28 w-full max-w-2xl rounded-3xl" />
            </div>
          </div>
        }>
        {chat ? <ChatStage key={chat.id} chat={chat} /> : null}
      </Loaded>
    </div>
  );
}
