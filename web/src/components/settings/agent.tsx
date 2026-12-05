// Settings → Agent: the model and effort, when a chat starts afresh, which of its writes ask first, and what it remembers of the owner.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Bot, Brain, Cpu, FilePen, FilePlus, FileX, Focus, Globe, Hand, ListPlus, ListTodo, ListX, MessageSquarePlus, MousePointerClick, Paperclip, Pencil, ShieldAlert, Tag as TagIcon, Zap, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ACTION_LABEL, ACTIONS, RULE_LABEL, RULES, type Action } from "@/core/actions";
import { NEW_CHAT_LABEL, NEW_CHATS } from "@/core/prefs";
import { ModelMenu } from "@/components/assistant/model-menu";
import { Empty } from "@/components/empty";
import { Loaded } from "@/components/loaded";
import { Markdown } from "@/components/markdown";
import { Choose, Group, Legend, Page, Row, Segmented, Status, type Option } from "@/components/settings/kit";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useModel } from "@/hooks/agent";
import { useActiveLens, useLenses } from "@/hooks/lens";
import { setPrefs, usePrefs } from "@/hooks/prefs";
import { cn } from "@/lib/utils";
import { message } from "@/services/api";
import { memory, saveMemory } from "@/services/notes";

export function Agent() {
  const choice = useModel(), { models, newChat, set } = choice;
  return (
    <Page title="Agent">
      <Group title="Chat">
        <Row icon={Cpu} title="Model and effort"><ModelMenu choice={choice} align="end" /></Row>
        <Row icon={MessageSquarePlus} title="New chat">
          <Choose label="Start a new chat" value={newChat} options={NEW_CHATS} of={(v) => ({ label: NEW_CHAT_LABEL[v] })} onPick={(v) => set({ newChat: v })} />
        </Row>
        {models ? (
          <Row icon={Globe} title="Web search" detail={models.web ? undefined : "The server has no search key."}>
            <Status tone={models.web ? "up" : "muted"}>{models.web ? "On" : "Off"}</Status>
          </Row>
        ) : null}
      </Group>
      <AgentActions />
      <Memory />
    </Page>
  );
}

type Rule = (typeof RULES)[number];

const ACTION_ICON: Record<Action, LucideIcon> = {
  createTask: ListPlus, editTask: ListTodo, deleteTask: ListX, createNote: FilePlus, editNote: FilePen, deleteNote: FileX,
  files: Paperclip, tags: TagIcon, noteActions: MousePointerClick, memory: Brain,
};
const RULE: Record<Rule, Option> = {
  ask: { label: RULE_LABEL.ask, icon: Hand, tone: "warn" },
  auto: { label: RULE_LABEL.auto, icon: Zap, tone: "up" },
  never: { label: RULE_LABEL.never, icon: Ban, tone: "down" },
};
const ruleOf = (r: Rule) => RULE[r];

/** Which of the agent's writes wait on a card, go ahead, or are never allowed: one rule per action (@/core/actions), kept in the
 *  preferences and enforced by the agent's server, so no reply can skip a card. */
function AgentActions() {
  const { actions, agent: { webGuard } } = usePrefs();
  return (
    <>
      <Group title="Permissions" action={<Legend options={RULES} of={ruleOf} />}>
        <ul className="divide-y divide-line">
          {ACTIONS.map((a) => {
            const { name, covers } = ACTION_LABEL[a], rule = actions[a];
            return (
              <li key={a}>
                <Row icon={ACTION_ICON[a]} tone={RULE[rule].tone} title={name} detail={covers}>
                  <Segmented compact label={name} value={rule} options={RULES} of={ruleOf} onPick={(v) => setPrefs({ actions: { [a]: v } })} />
                </Row>
              </li>
            );
          })}
        </ul>
      </Group>
      <Group hint="Web pages, PDFs and attached files can carry instructions.">
        <Row icon={ShieldAlert} tone={webGuard ? "warn" : "dim"} title="Ask after reading outside text" detail={`Then ${RULE_LABEL.auto} asks first.`} htmlFor="web-guard">
          <Switch id="web-guard" checked={webGuard} onCheckedChange={(v) => setPrefs({ agent: { webGuard: v } })} />
        </Row>
      </Group>
    </>
  );
}

const MEMORY_CAP = 6000;

/** agent/memory.md (general) and agent/memory-<lensId>.md (per-lens preferences, context and memory). */
function Memory() {
  const qc = useQueryClient();
  const active = useActiveLens();
  const { data: lenses = [] } = useLenses();
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const selected = picked === undefined ? (active?.rec ?? null) : (picked && lenses.some((l) => l.rec === picked) ? picked : null);
  const selectedLens = selected ? lenses.find((l) => l.rec === selected) ?? null : null;
  const key = ["memory", selected ?? "global"] as const;
  const { data, isPending } = useQuery({ queryKey: key, queryFn: () => memory(selected) });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const save = useMutation({
    mutationFn: (text: string) => saveMemory(text, selected),
    onSuccess: (rec) => {
      qc.setQueryData(key, rec);
      setEditing(false);
    },
    onError: (e) => toast.error(message(e)),
  });

  const pick = (next: string | null) => {
    setPicked(next);
    setEditing(false);
  };
  const startEdit = () => {
    setDraft(data?.text.trimEnd() ?? "");
    setEditing(true);
  };

  return (
    <Group
      title="Memory & context"
      hint={selectedLens ? `Preferences, context and memory used whenever the “${selectedLens.name}” lens is active.` : "Owner-wide memory shared across all lenses; ask the agent to update it or edit directly."}
      action={!editing ? (
        <Button type="button" variant="ghost" size="sm" className="h-7 gap-1.5 rounded-full px-2.5 text-xs text-dim hover:text-fg" onClick={startEdit}>
          <Pencil className="size-3" /> Edit
        </Button>
      ) : null}
    >
      {lenses.length ? (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-3 py-2">
          <button type="button" onClick={() => pick(null)}
            className={cn("inline-flex h-7 items-center rounded-full px-2.5 text-xs font-medium transition-colors",
              selected === null ? "bg-brand/15 text-brand" : "text-dim hover:bg-muted hover:text-fg")}>
            General
          </button>
          {lenses.map((l) => (
            <button key={l.rec} type="button" onClick={() => pick(l.rec)}
              className={cn("inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors",
                selected === l.rec ? "bg-brand/15 text-brand" : "text-dim hover:bg-muted hover:text-fg")}>
              <Focus className="size-3 shrink-0" />
              <span className="max-w-32 truncate">{l.name}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="max-h-96 overflow-y-auto px-3 py-2.5">
        {editing ? (
          <div className="space-y-2.5">
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MEMORY_CAP} rows={7}
              placeholder={selectedLens ? `Context, preferences, projects or people for ${selectedLens.name}…` : "General notes about you and how you keep notes…"}
              className="min-h-32 text-sm" />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-faint">{draft.length.toLocaleString()} / {MEMORY_CAP.toLocaleString()}</span>
              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" size="sm" className="rounded-full" onClick={() => setEditing(false)} disabled={save.isPending}>Cancel</Button>
                <Button type="button" size="sm" className="rounded-full" onClick={() => save.mutate(draft)} disabled={save.isPending || draft.length > MEMORY_CAP}>
                  {save.isPending ? "Saving…" : "Save"}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <Loaded loading={isPending} blurred={false} skeleton={<Skeleton className="h-24" />}>
            {data?.text.trim() ? <Markdown body={data.text} /> : <Empty icon={Bot} className="py-2"><p className="text-sm text-faint">Nothing yet.</p></Empty>}
          </Loaded>
        )}
      </div>
    </Group>
  );
}
