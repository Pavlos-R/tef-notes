// The saved chats, newest activity first: pick one to carry on where it stopped, right-click to regenerate its title, or
// delete it. Kept on the server, so the phone's chats are these too.
import { spring, transition, useTempoTransition } from "@animate-ui/react/utils/motion";
import { Loader2, MessageSquare, Sparkles, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Empty } from "@/components/empty";
import { Loaded } from "@/components/loaded";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ago } from "@/core/days";
import { fold } from "@/core/notes";
import { useChats, useRemoveChat, useRetitleChat } from "@/hooks/agent";
import { useAssistant } from "@/hooks/assistant";
import { useNow } from "@/hooks/now";
import { useLeaving } from "@/hooks/presence";
import { ms } from "@/lib/search";
import { cn } from "@/lib/utils";
import { message } from "@/services/api";
import type { ChatLine } from "@/core/record-protocol";

type Bucket = "Today" | "Yesterday" | "Previous 7 days" | "Older";
const BUCKETS: readonly Bucket[] = ["Today", "Yesterday", "Previous 7 days", "Older"];

function bucketOf(at: number, now: number): Bucket {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  if (at >= today) return "Today";
  if (at >= today - 86_400_000) return "Yesterday";
  if (at >= today - 7 * 86_400_000) return "Previous 7 days";
  return "Older";
}

/** One saved chat: it leaves on a fade when deleted and the rows below close the gap (the list recipe); on its way out it can't be
 *  tabbed to. Right-click opens actions (Regenerate title, Delete). */
function ChatRow({ chat, current, idle, titling, now, onOpen, onRetitle, onRemove }: {
  chat: ChatLine;
  current: boolean;
  idle: boolean;
  titling: boolean;
  now: number;
  onOpen: () => void;
  onRetitle: () => void;
  onRemove: () => void;
}) {
  const li = useLeaving<HTMLLIElement>("[data-chats]");
  const move = useTempoTransition(spring.reflow), fade = useTempoTransition(transition.fade);
  return (
    <motion.li ref={li} layout="position" transition={move} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: { ...move, opacity: fade } }}
      exit={{ opacity: 0, scale: 0.96, transition: fade }} className="group relative">
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <button type="button" disabled={!idle && !current} onClick={onOpen} aria-current={current ? "true" : undefined}
            className={cn("flex w-full flex-col gap-0.5 rounded-lg px-3 py-2 pr-9 text-left transition-colors disabled:opacity-50", current ? "bg-accent" : "hover:bg-muted")}>
            <span className="flex min-w-0 items-center gap-1.5">
              {titling ? <Loader2 className="size-3.5 shrink-0 animate-spin text-brand" /> : null}
              <span className={cn("truncate text-sm", current ? "font-semibold text-brand" : "font-medium text-fg")}>{chat.title || "Untitled"}</span>
            </span>
            <span className="text-[11px] tabular-nums text-faint">{ago(ms(chat.updated), now)}</span>
          </button>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-48">
          <ContextMenuItem disabled={titling} onSelect={onRetitle}>
            <Sparkles /> Regenerate title
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" disabled={!idle && current} onSelect={onRemove}>
            <Trash2 /> Delete
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${chat.title || "chat"}`} disabled={!idle && current} onClick={onRemove}
        className="absolute right-1 top-1/2 -translate-y-1/2 text-dim opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 any-pointer-coarse:opacity-100">
        <Trash2 />
      </Button>
    </motion.li>
  );
}

/** `current`: the open chat. `idle`: false while a reply is coming, which switching would cut off. `onDone`: a chat was picked.
 *  `grouped`: group chats into Today / Yesterday / Previous 7 days / Older. `query`: filter by title. */
export function ChatList({ current, idle, onDone, grouped = false, query = "" }: {
  current: string;
  idle: boolean;
  onDone?: () => void;
  grouped?: boolean;
  query?: string;
}) {
  const { openChat, newChat } = useAssistant();
  const { data, isPending, isError } = useChats();
  const remove = useRemoveChat();
  const retitle = useRetitleChat();
  const now = useNow(30_000);
  const [removing, setRemoving] = useState<ChatLine>();
  const [titling, setTitling] = useState<ReadonlySet<string>>(new Set());

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = fold(query.trim());
    return q ? data.filter((c) => fold(c.title || "Untitled").includes(q)) : data;
  }, [data, query]);

  const sections = useMemo(() => {
    if (!grouped) return null;
    const map = new Map<Bucket, ChatLine[]>();
    for (const c of filtered) {
      const b = bucketOf(ms(c.updated), now);
      const list = map.get(b);
      if (list) list.push(c);
      else map.set(b, [c]);
    }
    return BUCKETS.flatMap((b) => {
      const items = map.get(b);
      return items?.length ? [{ label: b, items }] : [];
    });
  }, [grouped, filtered, now]);

  const confirm = async () => {
    if (!removing) return;
    try { await remove.mutateAsync(removing.id); if (removing.id === current) newChat(); } catch (e) { toast.error(message(e)); }
    setRemoving(undefined);
  };

  const regenerate = async (id: string) => {
    setTitling((s) => new Set(s).add(id));
    try { await retitle.mutateAsync(id); } catch (e) { toast.error(message(e)); }
    finally { setTitling((s) => { const n = new Set(s); n.delete(id); return n; }); }
  };

  const open = (id: string) => {
    if (id !== current) openChat(id);
    onDone?.();
  };

  return (
    <section data-chats className="flex h-full min-h-0 flex-col" aria-label="Chats">
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <Loaded loading={isPending} skeleton={Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="mb-1.5 h-12 rounded-lg" />)}>
          {isError ? <p className="px-3 py-8 text-center text-sm text-down">The chats can't be loaded.</p>
            : filtered.length ? (
              sections ? (
                <div className="space-y-3">
                  {sections.map((s) => (
                    <div key={s.label}>
                      <h3 className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">{s.label}</h3>
                      <ul className="relative flex flex-col gap-0.5">
                        <AnimatePresence mode="popLayout" initial={false}>
                          {s.items.map((c) => (
                            <ChatRow key={c.id} chat={c} current={c.id === current} idle={idle} titling={titling.has(c.id)} now={now}
                              onOpen={() => open(c.id)} onRetitle={() => { void regenerate(c.id); }} onRemove={() => setRemoving(c)} />
                          ))}
                        </AnimatePresence>
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
                <ul className="relative flex flex-col gap-0.5">
                  <AnimatePresence mode="popLayout" initial={false}>
                    {filtered.map((c) => (
                      <ChatRow key={c.id} chat={c} current={c.id === current} idle={idle} titling={titling.has(c.id)} now={now}
                        onOpen={() => open(c.id)} onRetitle={() => { void regenerate(c.id); }} onRemove={() => setRemoving(c)} />
                    ))}
                  </AnimatePresence>
                </ul>
              )
            ) : query.trim() ? (
              <p className="px-3 py-8 text-center text-sm text-faint">No chats match “{query.trim()}”.</p>
            ) : <Empty icon={MessageSquare} className="px-3 py-8"><p className="text-sm text-faint">No saved chats yet. A chat lands here with its first message.</p></Empty>}
        </Loaded>
      </div>
      <AlertDialog open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(undefined); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{removing?.title || "Untitled"}”?</AlertDialogTitle>
            <AlertDialogDescription>The chat goes from every device. Notes it wrote stay.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirm}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
