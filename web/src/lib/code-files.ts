// A note's code file read for showing: its text off the server, coloured by ./highlight (loaded with the first one). The
// note's card of it (src/editor/files.ts, through components/note-editor.tsx) and the viewer (components/code-viewer.tsx).
import { codeLanguage, headOf } from "@/core/code-files";

/** The file's text at `url`. */
export async function codeText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/** `text` as `name`'s language, coloured, as a `<pre>`. */
export async function codeBlock(text: string, name: string): Promise<HTMLPreElement> {
  const hl = await import("./highlight");
  return hl.codeBlock(await hl.tokens(text, codeLanguage(name) ?? "text"));
}

/** The file's first lines, coloured, and how many it has: the note's card of it. */
export async function codeHead(url: string, name: string): Promise<{ block: HTMLElement; lines: number }> {
  const { head, lines } = headOf(await codeText(url));
  return { block: await codeBlock(head, name), lines };
}
