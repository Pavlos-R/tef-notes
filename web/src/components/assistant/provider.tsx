// Holds the assistant above the routes. The `Chat` is made here and lives as long as the page, so navigating never
// unmounts it, closing the dock keeps the thread and the stream going, and a card or a tool call is answered whether or not
// the panel is on screen. A request carries only the chat's newest message (the owner's, or the reply they answered): the
// server holds the history and saves it. What it adds to the plain chat of the AI SDK:
//  - `context` in every request: where the owner is and what is open, read when the request goes out (so a step resumed by
//    an answered card sees the screen as it is then), from the URL's nav, the query cache and the selected text;
//  - the UI tools (core/assistant.ts): a call to open a note, a task or a view is done in the app through the nav
//    and answered with `addToolOutput`, always, even when it fails;
//  - a note the dock's chat just made is opened (`createdNote`), as the assistant's own `open_note` would;
//  - `sendAutomaticallyWhen` (`resumes`): the turn resumes after a card's answer and after a UI tool's answer;
//  - chats of their own beside the dock's (`transient`, hooks/transient-chat.ts), saved and listed like any: an ask from the
//    selection bar, whose context is the words it holds in the note (the selection tools change them), and a note action's run
//    (core/note-actions.ts), its requests carrying `action` (which action, on which note) so the server narrows the turn to it,
//    each for as long as its panel holds it; `adopt` hands one to the dock. The dock's own doings (its badge, opening for a card)
//    are for the dock's chat only: these show their reply where they were made.
//  - each chat's queued messages (`queues`, lib/chat-queue.ts), so the dock moving to another chat and back keeps them.
// The writes the agent makes reach the screen through `useLive` (realtime), as any other client's do.
import { Chat } from "@ai-sdk/react";
import { useQueryClient } from "@tanstack/react-query";
import { PROFILE_HEADER } from "@/core/profiles";
import { PROFILE } from "@/lib/profile";
import { DefaultChatTransport, type FileUIPart, type UIMessage } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { choiceFrom, isAskTool, isUiTool, uiError, uiToolsFor, type UiToolName } from "@/core/assistant";
import { newChatDue } from "@/core/prefs";
import { chatTitle } from "@/core/share";
import type { NoteRef } from "@/core/handoff";
import type { ActionRun } from "@/core/note-actions";
import { CHATS, settingsNow } from "@/hooks/agent";
import { AssistantContext, type Assistant, type Binding } from "@/hooks/assistant";
import { answered } from "@/hooks/ask-badge";
import { dockNow, onDock, setDock } from "@/hooks/dock";
import { prefsNow } from "@/hooks/prefs";
import { openDrawingNow, useNavNow, useUiHost } from "@/hooks/ui-host";
import { activeLensOf } from "@/hooks/lens";
import { NOTES } from "@/hooks/notes";
import { persisted } from "@/hooks/store";
import { TASKS } from "@/hooks/todo";
import type { Held } from "@/editor";
import { closeUnfinished, createdNote, notOffered, pageContext, resumes, runUiTool } from "@/lib/assistant";
import { isTool } from "@/lib/ask";
import { added, requeued, type ChatQueue, type Queues } from "@/lib/chat-queue";
import { STORAGE } from "@/lib/storage-keys";
import { message } from "@/services/api";
import { chat as loadChat, createChat, removeChat } from "@/services/agent";
import type { NoteRec } from "@/services/notes";
import type { TaskRec } from "@/services/todo";
import { recordId } from "@/core/client/ids";

/** Stop the reply, and close the calls it left open (lib/assistant.ts `closeUnfinished` says why). */
async function halt(chat: Chat<UIMessage>) {
  await chat.stop();
  chat.messages = closeUnfinished(chat.messages);
}

// When the dock was last on screen (kept across a reload) and whether the app was left since: a page loaded fresh counts as
// left, so a killed PWA does too
const chatSeen = persisted<{ at: number }>(STORAGE.chatSeen, (p) => ({ at: typeof p.at === "number" ? p.at : 0 }));
const seen = {
  left: true,
  at: () => chatSeen.read().at,
  mark: () => chatSeen.replace({ at: Date.now() }),
};

export function AssistantProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const navNow = useNavNow();

  // The text selected on the page, kept while the owner clicks into the dock (which would clear the browser's own)
  const selected = useRef("");
  useEffect(() => {
    const track = () => {
      const s = getSelection(), at = s?.anchorNode;
      if (!s || (at instanceof Element ? at : at?.parentElement)?.closest("[data-assistant]")) return;
      selected.current = s.isCollapsed ? "" : s.toString();
    };
    document.addEventListener("selectionchange", track);
    return () => document.removeEventListener("selectionchange", track);
  }, []);

  const host = useUiHost(navNow);

  // The dock's chat, for the callbacks of every chat (an ask's included) to tell it apart
  const docked = useRef<Chat<UIMessage> | null>(null);

  /** A chat; `held`: an ask's, the words it holds while it does (null once let go: a plain chat from then on); `scope`: a note
   *  action's run, while its panel holds it. */
  const build = useCallback((id: string, messages: UIMessage[], held?: () => Held | null, scope?: () => ActionRun | null): Chat<UIMessage> => {
    // The UI tools the request in flight offered (what its `context` allows): a call to any other is refused, not run
    let offered: readonly UiToolName[] = [];
    // The `create_note` calls already answered for: a saved chat's own are none of this page's doing
    const created = new Set<string>();
    for (const m of messages) createdNote(m.parts, created);
    const chat: Chat<UIMessage> = new Chat<UIMessage>({
      id, messages,
      transport: new DefaultChatTransport<UIMessage>({
        api: "/agent/chat",
        headers: { [PROFILE_HEADER]: PROFILE },                // the chat and what it reads are this page's profile's
        prepareSendMessagesRequest: ({ id, messages }) => {
          const { view, open, task } = navNow.current, words = held?.();
          const context = pageContext({ view, open, task }, {
            notes: qc.getQueryData<NoteRec[]>(NOTES), tasks: qc.getQueryData<TaskRec[]>(TASKS),
          }, words ? words.markdown() : selected.current, activeLensOf(qc), !!words, openDrawingNow(qc.getQueryData<NoteRec[]>(NOTES)));
          offered = uiToolsFor(context);
          const action = scope?.();
          // Only the newest message goes: the server holds the chat's history (server/agent/src/history.ts)
          return { body: { id, message: messages.at(-1), ...settingsNow(qc), context, ...(action ? { action } : {}) } };
        },
      }),
      sendAutomaticallyWhen: resumes,
      onToolCall: ({ toolCall }) => {
        const { toolName, toolCallId } = toolCall;
        if (!isUiTool(toolName)) return;
        const refusal = notOffered(offered, toolName);
        if (refusal) return chat.addToolOutput({ tool: toolName, toolCallId, output: refusal });
        // The question is the owner's to answer (choice.tsx); one that can never be drawn is answered here, so the call isn't left open
        if (isAskTool(toolName)) {
          if (!choiceFrom(toolCall.input)) return chat.addToolOutput({ tool: toolName, toolCallId, output: uiError("The question was malformed: it needs a question and 2 to 6 options.") });
          return;
        }
        // Not awaited (the SDK's rule); answered once the app has done it, unless a Stop closed the call meanwhile
        void runUiTool(toolName, toolCall.input, held ? { ...host, held } : host)
          .catch((e: unknown) => uiError(message(e)))
          .then((output) => {
            const open = chat.lastMessage?.parts.some((p) => isTool(p) && p.toolCallId === toolCallId && p.state === "input-available");
            if (open) return chat.addToolOutput({ tool: toolName, toolCallId, output });
          });
      },
      onFinish: ({ message: m, isAbort, isError, isDisconnect }) => {
        void qc.invalidateQueries({ queryKey: CHATS });
        if (docked.current !== chat) return;
        // The note it made is what the owner asked for: shown, not left as a card to click
        const path = createdNote(m.parts, created);
        if (path) void runUiTool("open_note", { path }, host).catch(() => undefined);
        if (!isAbort) answered();
        // A card waits for its answer: a closed dock would leave the write waiting with nobody to see it
        if (!isAbort && !isError && !isDisconnect && m.parts.some((p) => isTool(p) && p.state === "approval-requested")) setDock({ open: true });
      },
    });
    return chat;
  }, [qc, host, navNow]);

  const [chat, setChat] = useState<Chat<UIMessage> | null>(null);
  useEffect(() => { docked.current = chat; }, [chat]);
  const made = useRef(new Set<string>());                    // the chats the server has a record of
  const opening = useRef(0);                                  // which openChat is the latest, so a slow one can't land late

  // The current chat comes back on a reload; one that is gone (deleted on another device) starts a new one
  useEffect(() => {
    let current = true;
    const id = dockNow().chat, fresh = () => { if (current) setChat(build(recordId(), [])); };
    if (!id) { fresh(); return () => { current = false; }; }
    loadChat(id).then((c) => {
      if (!current) return;
      if (!c) { setDock({ chat: undefined }); fresh(); return; }
      made.current.add(id);
      setChat(build(id, closeUnfinished(c.messages)));
    }, fresh);
    return () => { current = false; };
  }, [build]);

  // `focusKey` counts the asks for the field: a new chat, a chat opened, a handoff (and the panel leaves the chat list for it)
  const [input, setInput] = useState(""), [about, setAbout] = useState<NoteRef[]>([]), [focusKey, setFocusKey] = useState(0);

  const newChat = useCallback(() => {
    opening.current++;
    setDock({ chat: undefined });
    setChat(build(recordId(), []));
    setFocusKey((k) => k + 1);
  }, [build]);

  // The dock back on screen (opened, or the app come back to with it open) starts a new chat when the owner's setting says
  // it is due (core/prefs.ts `newChatDue`); the last one stays in the list. Not while a reply runs or a card waits: then the
  // dock was opened for that conversation (a card, a UI tool), not by the owner for a new one; nor when it opens on a
  // chat handed to it (`handed`, `adopt`)
  const handed = useRef(false);
  const latest = useRef({ chat, newChat });
  useEffect(() => { latest.current = { chat, newChat }; });
  useEffect(() => {
    let wasOpen = dockNow().open;
    const enter = () => {
      const { chat: c, newChat: fresh } = latest.current, left = seen.left;
      seen.left = false;
      if (handed.current) { handed.current = false; return; }
      if (!c?.messages.length || c.status === "submitted" || c.status === "streaming") return;
      if (c.lastMessage?.parts.some((p) => isTool(p) && p.state === "approval-requested")) return;
      if (newChatDue(prefsNow().agent.newChat, left, seen.at(), Date.now())) fresh();
    };
    const off = onDock(() => {
      const open = dockNow().open;
      if (open && !wasOpen) enter();
      if (!open && wasOpen) seen.mark();
      wasOpen = open;
    });
    const vis = () => {
      if (document.visibilityState === "hidden") { seen.left = true; if (dockNow().open) seen.mark(); }
      else if (dockNow().open) enter();
    };
    document.addEventListener("visibilitychange", vis);
    return () => { off(); document.removeEventListener("visibilitychange", vis); };
  }, []);

  const openChat = useCallback((id: string) => {
    const mine = ++opening.current;
    loadChat(id).then((c) => {
      if (mine !== opening.current) return;
      if (!c) { toast.error("That chat is gone: deleted on another device."); void qc.invalidateQueries({ queryKey: CHATS }); return; }
      made.current.add(id);
      setDock({ chat: id });
      setChat(build(id, closeUnfinished(c.messages)));
      setFocusKey((k) => k + 1);
    }, (e: unknown) => { if (mine === opening.current) toast.error(message(e)); });
  }, [build, qc]);

  const show = useCallback((draft?: { text?: string; about?: NoteRef[] }) => {
    setDock({ open: true });
    if (draft?.text != null) setInput(draft.text);
    if (draft?.about) setAbout(draft.about);
    setFocusKey((k) => k + 1);
  }, []);

  const send = useCallback(async (raw: string, files: FileUIPart[] = []) => {
    const text = raw.trim();
    if (!chat || (!text && !files.length)) return false;
    if (!made.current.has(chat.id)) {
      try { await createChat(chat.id, chatTitle(text || files[0].filename || "Attachment")); } catch (e) { toast.error(message(e)); return false; }
      made.current.add(chat.id);
      setDock({ chat: chat.id });
      void qc.invalidateQueries({ queryKey: CHATS });
    }
    void chat.sendMessage(text ? { text, files } : { files });
    return true;
  }, [chat, qc]);

  const stop = useCallback(async () => { if (chat) await halt(chat); }, [chat]);

  const transient = useCallback(async (title: string, { held, scope }: Binding, wanted: () => boolean) => {
    const id = recordId();
    try { await createChat(id, chatTitle(title)); } catch (e) { toast.error(message(e)); return null; }
    // Its panel closed while the record was being made: nothing goes, and the empty record goes again
    if (!wanted()) { void removeChat(id).finally(() => qc.invalidateQueries({ queryKey: CHATS })); return null; }
    made.current.add(id);
    void qc.invalidateQueries({ queryKey: CHATS });
    return build(id, [], held, scope);
  }, [build, qc]);

  // Each chat's queued messages, here rather than in the panel's thread, which a chat switch remounts
  const [queues, setQueues] = useState<Queues>({}), queuedId = useRef(0);
  const requeue = useCallback((id: string, change: (q: ChatQueue) => ChatQueue) => setQueues((all) => requeued(all, id, change)), []);
  const enqueue = useCallback((id: string, text: string, files: FileUIPart[]) => requeue(id, added({ id: queuedId.current++, text, files })), [requeue]);

  const adopt = useCallback((c: Chat<UIMessage>) => {
    opening.current++;
    if (!dockNow().open) handed.current = true;
    setChat(c);
    setDock({ open: true, chat: c.id });
    setFocusKey((k) => k + 1);
  }, []);

  const value = useMemo<Assistant>(() => ({ chat, input, setInput, about, setAbout, focusKey, show, send, stop, newChat, openChat, transient, queues, requeue, enqueue, adopt, halt }),
    [chat, input, about, focusKey, show, send, stop, newChat, openChat, transient, queues, requeue, enqueue, adopt]);
  return <AssistantContext value={value}>{children}</AssistantContext>;
}
