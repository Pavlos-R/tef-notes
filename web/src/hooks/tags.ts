// The tag definitions as TanStack Query state: one list, refetched after every change made here.
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";
import { lensAllowedTags } from "@/core/lens";
import { noteColor, tagColor, tagDescription, tagGuesser, type TagDef, type TagFields } from "@/core/tags";
import type { Color } from "@/core/notes";
import { syncNow } from "@/lib/records";
import * as tags from "@/services/tags";
import { LENSES, useActiveLens } from "./lens";
import { pullPrefs } from "./prefs";

export const TAGS = ["tags"] as const;

export const tagsQuery = queryOptions({ queryKey: TAGS, queryFn: tags.list, refetchOnWindowFocus: true });

export const useTags = () => useQuery(tagsQuery);

/** A tag name's badge colour (gray when it has no definition). Stable across renders until the definitions change. */
export function useTagColor(): (name: string) => Color {
  const { data } = useTags();
  return useCallback((name) => tagColor(data ?? [], name), [data]);
}

/** A tag name's saved description, trimmed (empty when undefined or blank). Stable across renders until the definitions change. */
export function useTagDescription(): (name: string) => string {
  const { data } = useTags();
  return useCallback((name) => tagDescription(data ?? [], name), [data]);
}

/** A note's tile colour derived from its tags and the active lens (undefined when neutral). */
export function useNoteColor(): (tags: readonly string[]) => Color | undefined {
  const { data } = useTags(), lens = useActiveLens();
  return useCallback((tags) => noteColor(tags, data ?? [], lens), [data, lens]);
}

function useChange<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: TAGS }) });
}

export const useCreateTag = () => useChange((t: TagFields) => tags.create(t));
export const useUpdateTag = () => useChange((v: { rec: string; fields: TagFields }) => tags.update(v.rec, v.fields));
/** A tag renamed everywhere (or merged into one by that name): the definitions and lenses are refetched; the notes and tasks
 *  are not queries but the local copy, so they come down by a sync (which redraws them), and the preferences (the folded
 *  groups) by a pull. Nothing else the rename leaves alone is refetched. */
export function useRenameTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { from: string; to: string }) => tags.rename(v.from, v.to),
    onSuccess: () => {
      void syncNow();
      void pullPrefs();
      return Promise.all([qc.invalidateQueries({ queryKey: TAGS }), qc.invalidateQueries({ queryKey: LENSES })]);
    },
  });
}
export const useRemoveTag = () => useChange((t: TagDef) => tags.remove(t.rec));

/** A description written from the notes that carry a tag: nothing is saved, the editor shows it. */
export const useDescribeTag = () => useMutation({ mutationFn: (name: string) => tags.describe(name) });

/** A new task's tags, guessed by the server while its title and notes are typed (@/core/tags tagGuesser): they land on
 *  the form through `setTags`; call `dismiss` with a tag taken off by hand. Scoped to the active lens so unrelated or
 *  excluded tags are never guessed while a lens is on. Nothing lands once the form is gone. */
export function useGuessedTags(title: string, notes: string, setTags: (next: (tags: string[]) => string[]) => void) {
  const lens = useActiveLens();
  const guess = useMemo(() => async (draft: { title: string; notes: string }, signal: AbortSignal) =>
    lensAllowedTags(lens, await tags.guess(draft, signal)), [lens]);
  const g = useMemo(() => tagGuesser(guess, setTags), [guess, setTags]);
  useEffect(() => g.update(title, notes), [g, title, notes]);
  useEffect(() => g.stop, [g]);
  return g.dismiss;
}
