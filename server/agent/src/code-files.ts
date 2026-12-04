// A note's code and text files for the agent (read_attachment, notes.ts): which they are (core's `isCode`, by name), their text
// off the server, and a range of lines numbered as the model is handed them. A file is someone else's content, like a web page:
// reading one taints the chat (guard.ts), as a PDF does.
import { headOf, isCode } from "@/core/code-files";
import * as pb from "@/core/client/pocketbase";
import { type Server, photoUrl } from "@/core/server-urls";

export type CodeFile = { rec: string; name: string; file: string };

/** The note's code files (`note`: its own id, parseNote's). */
export async function codeFilesOf(server: Server, note: string): Promise<CodeFile[]> {
  return (await pb.attachments.list(server, note)).filter((p) => isCode(p.name)).map(({ rec, name, file }) => ({ rec, name, file }));
}

/** The file's text. */
export async function codeText(server: Server, f: Pick<CodeFile, "rec" | "file">): Promise<string> {
  const res = await fetch(photoUrl(server, f));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/** Lines `from` to `to` (1-based, inclusive) of `text`, each after its number, cut at `cap` characters on a line's end
 *  (a first line longer than that is cut inside it); `to` is the last line handed back. */
export function lineRange(text: string, from: number, to: number, cap: number): { text: string; lines: number; to: number; cut: boolean } {
  const { lines } = headOf(text, 0), all = text.replace(/\r\n?/g, "\n").split("\n").slice(0, lines);
  const out: string[] = [];
  let size = 0, last = from - 1;
  for (let i = from; i <= Math.min(to, lines); i++) {
    const row = `${i}| ${all[i - 1]}`;
    if (size + row.length > cap) {
      if (!out.length) { out.push(row.slice(0, cap)); last = i; }
      return { text: out.join("\n"), lines, to: last, cut: true };
    }
    out.push(row);
    size += row.length + 1;
    last = i;
  }
  return { text: out.join("\n"), lines, to: last, cut: false };
}
