// A note's tags as badges and an add box that completes from every known name (scoped to the active lens by default so
// unrelated or excluded tags can't be added while a lens is on; pass `unscoped` when editing a lens's own tag rules).
// One editor for the open note and for the list's tag dialog, which may hold many notes: `dim` marks the tags only some
// of them carry. It reports a tag added or removed; the caller writes it (applyTags, at the note's rev). At phone width the add
// button opens a sheet instead of an inline box: the tags in use as switches and a field for a new one, as the phone's picker is.
import { spring, transition, useTempoTransition } from "@animate-ui/react/utils/motion";
import { Check, Plus } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { lensAllowedTags, tagAllowedInLens, type Lens } from "@/core/lens";
import { fold } from "@/core/notes";
import { Pick } from "@/components/pick";
import { TagBadge } from "@/components/tag-badge";
import { useRowDrag, type RowDrag } from "@/hooks/drag";
import { useActiveLens } from "@/hooks/lens";
import { useNarrow } from "@/hooks/media";
import { useLeaving } from "@/hooks/presence";
import { useTagNames } from "@/hooks/tag-names";
import { cn } from "@/lib/utils";

/** The tags in the sheet: every allowed name as a switch (on: the item has it), and a field to find or (when allowed) make one. */
function TagSheet({ names, tags, lens, onAdd, onRemove }: {
  names: string[]; tags: string[]; lens: Lens | null; onAdd: (name: string) => void; onRemove: (name: string) => void;
}) {
  const [v, setV] = useState("");
  const typed = v.trim().replace(/^#/, ""), f = fold(typed);
  const known = names.filter((n) => !f || fold(n).includes(f));
  const has = (n: string) => tags.some((t) => fold(t) === fold(n));
  const allowed = !typed || tagAllowedInLens(lens, typed);
  const fresh = typed && allowed && !names.some((n) => fold(n) === f) && !has(typed);
  const add = () => {
    if (!typed) return;
    if (!allowed) { toast.error(`“${typed}” isn't allowed while the “${lens!.name}” lens is on.`); return; }
    onAdd(names.find((n) => fold(n) === f) ?? typed);
    setV("");
  };
  return (
    <div className="space-y-3">
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder={lens?.tags.length ? `Filter tags in ${lens.name}` : "Find or make a tag"} aria-label="Tag" enterKeyHint="done"
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
        className="h-11 w-full rounded-lg border border-line bg-card px-3 text-base outline-none focus:border-brand/60" />
      <div className="flex flex-wrap gap-2">
        {fresh ? <button type="button" onClick={add} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-dashed border-brand px-3 text-sm text-brand"><Plus className="size-3.5" />Make “{typed}”</button> : null}
        {known.map((n) => (
          <button key={n} type="button" aria-pressed={has(n)} onClick={() => (has(n) ? onRemove(tags.find((t) => fold(t) === fold(n)) ?? n) : onAdd(n))}
            className={cn("inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm", has(n) ? "border-brand bg-brand/10 text-brand" : "border-line text-dim")}>
            {has(n) ? <Check className="size-3.5" /> : null}{n}
          </button>
        ))}
        {!allowed ? <p className="text-sm text-faint">Only tags in the “{lens!.name}” lens can be added while it is on.</p>
          : !known.length && !fresh ? <p className="text-sm text-faint">{lens?.tags.length ? `No tags matching in “${lens.name}”.` : "No tags yet. Type a name to make one."}</p> : null}
      </div>
    </div>
  );
}

/** A tag popping in from half its size with a fade, shrinking out when taken off (and then out of the tab order, its focus handed on). */
function Chip({ drag, children }: { drag?: RowDrag; children: ReactNode }) {
  const ref = useLeaving<HTMLSpanElement>();
  const pop = useTempoTransition(spring.pop), reflow = useTempoTransition(spring.reflow), fade = useTempoTransition(transition.fade), out = useTempoTransition(transition.popOut);
  const half = { opacity: 0, scale: 0.5 };
  return (
    <motion.span ref={ref} layout="position" {...drag?.props}
      className={cn("relative inline-flex", drag && "cursor-grab select-none")}
      initial={half} animate={{ opacity: drag?.dragging ? 0.4 : 1, scale: 1, transition: { ...pop, opacity: fade } }}
      exit={{ ...half, transition: out }} transition={{ layout: reflow }}>
      {drag?.mark ? (
        <span aria-hidden className={cn("pointer-events-none absolute inset-y-0.5 z-10 w-0.5 rounded-full bg-brand", drag.mark === "before" ? "-left-1.5" : "-right-1.5")} />
      ) : null}
      {children}
    </motion.span>
  );
}

export function TagEditor({ tags, dim = [], unscoped = false, onAdd, onRemove, onReorder, onTag }: {
  tags: string[]; dim?: string[]; unscoped?: boolean; onAdd: (name: string) => void; onRemove: (name: string) => void;
  /** Passed inside a note so its tags can be dragged into order (deciding which coloured tag tints the note). */
  onReorder?: (name: string, over: string, after: boolean) => void;
  onTag?: (name: string) => void;
}) {
  const activeLens = useActiveLens();
  const lens = unscoped ? null : activeLens;
  const allNames = useTagNames(), list = useId();
  const group = `tags:${list}`;
  const chipDrag = useRowDrag((_g, id, over, after) => onReorder?.(id, over, after), "x");
  const reorderable = !!onReorder && tags.length > 1;
  const names = useMemo(() => {
    if (!lens) return allNames;
    const merged = [...allNames];
    for (const t of lens.tags) if (!merged.some((x) => fold(x) === fold(t))) merged.push(t);
    return lensAllowedTags(lens, merged);
  }, [allNames, lens]);
  const [adding, setAdding] = useState(false), [v, setV] = useState("");
  const narrow = useNarrow();
  const reflow = useTempoTransition(spring.reflow);
  const add = () => {
    const t = v.trim().replace(/^#/, "");
    if (t) {
      if (lens && !tagAllowedInLens(lens, t)) {
        toast.error(`“${t}” isn't allowed while the “${lens.name}” lens is on.`);
      } else {
        onAdd(names.find((d) => fold(d) === fold(t)) ?? t);
      }
    }
    setV(""); setAdding(false);
  };
  // A tag added pops in, one taken off shrinks out, and the others (and the add button) close the gap
  return (
    <>
      <AnimatePresence mode="popLayout" initial={false}>
        {tags.map((t) => (
          <Chip key={t} drag={reorderable ? chipDrag(group, t) : undefined}>
            <TagBadge name={t} onClick={onTag && (() => onTag(t))} onRemove={() => onRemove(t)}
              className={cn("h-6 text-xs", dim.some((d) => fold(d) === fold(t)) && "border-dashed opacity-60")} />
          </Chip>
        ))}
      </AnimatePresence>
      <motion.span layout="position" className="inline-flex items-center" transition={{ layout: reflow }}>
      {narrow ? (
        <Pick title="Tags" trigger={<button type="button" className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-faint hover:bg-muted hover:text-dim"><Plus className="size-3" /> tag</button>}>
          <TagSheet names={names} tags={tags} lens={lens} onAdd={onAdd} onRemove={onRemove} />
        </Pick>
      ) : adding ? (
        <>
          <input autoFocus list={list} value={v} onChange={(e) => setV(e.target.value)} onBlur={add} placeholder="tag"
            onKeyDown={(e) => { if (e.key === "Enter") add(); if (e.key === "Escape") { setV(""); setAdding(false); } }}
            className="h-6 w-24 rounded-md border border-line bg-card px-2 text-xs outline-none focus:border-brand/60" />
          <datalist id={list}>{names.map((n) => <option key={n} value={n} />)}</datalist>
        </>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-faint hover:bg-muted hover:text-dim">
          <Plus className="size-3" /> tag
        </button>
      )}
      </motion.span>
    </>
  );
}
