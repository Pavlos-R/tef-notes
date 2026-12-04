// A code or text file attached to a note (a .ts, a .json, a .md, a Dockerfile): kept as it is under a cleaned name with its
// extension, shown in the body as a link whose text is its original name, as a PDF is, and drawn by the web app as a card
// of its first lines, highlighted. Which files those are is decided here, by name: a browser's `File.type` is no help
// (`.ts` is `video/mp2t`, most others empty), and the server checks the content is text (pb_migrations/1795900000_code_files.js).
import { slugify } from "./notes";

/** The largest code file a note takes: a source file is a few KB, a lockfile or a data dump more; past this it is not for reading. */
export const MAX_CODE = 2 * 1024 * 1024;

/** How many lines a note's card of the file shows before "more". */
export const CODE_PREVIEW_LINES = 14;

/** Extension (lowercase, no dot) → the highlighter's language; `text` is shown plain. */
const BY_EXT: Record<string, string> = {
  ts: "typescript", mts: "typescript", cts: "typescript", tsx: "tsx",
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx",
  json: "json", jsonc: "jsonc", json5: "json5", ndjson: "json", geojson: "json",
  md: "markdown", markdown: "markdown", mdx: "mdx",
  py: "python", rb: "ruby", go: "go", rs: "rust", java: "java", kt: "kotlin", kts: "kotlin", swift: "swift",
  c: "c", h: "c", cpp: "cpp", cc: "cpp", cxx: "cpp", hpp: "cpp", cs: "csharp", m: "objective-c",
  php: "php", lua: "lua", pl: "perl", r: "r", dart: "dart", scala: "scala", ex: "elixir", exs: "elixir", erl: "erlang",
  hs: "haskell", clj: "clojure", ml: "ocaml", zig: "zig", nim: "nim", jl: "julia",
  sh: "shellscript", bash: "shellscript", zsh: "shellscript", fish: "fish", ps1: "powershell", bat: "bat",
  sql: "sql", graphql: "graphql", gql: "graphql", proto: "proto", prisma: "prisma",
  yaml: "yaml", yml: "yaml", toml: "toml", ini: "ini", cfg: "ini", conf: "ini", properties: "properties",
  xml: "xml", plist: "xml", html: "html", htm: "html", vue: "vue", svelte: "svelte", astro: "astro",
  css: "css", scss: "scss", sass: "sass", less: "less",
  tf: "hcl", hcl: "hcl", nix: "nix", gradle: "groovy", groovy: "groovy",
  diff: "diff", patch: "diff", csv: "csv", tsv: "tsv", log: "log", txt: "text",
};

/** Files known by their whole name, which have no extension (lowercase). */
const BY_NAME: Record<string, string> = { dockerfile: "docker", makefile: "makefile", justfile: "just", gemfile: "ruby", procfile: "text" };

/** Every language a code file may be shown in: the web's highlighter is held to having each (web/test/highlight.test.ts). */
export const CODE_LANGUAGES: ReadonlySet<string> = new Set([...Object.values(BY_EXT), ...Object.values(BY_NAME)]);

/** A file's extension, lowercase without the dot; "" for none (a dotfile's name is not its extension). */
const extOf = (name: string) => /.\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";

/** The highlighter's language for a file of this name; null when it isn't a code or text file a note shows as one. */
export function codeLanguage(name: string): string | null {
  const base = name.split(/[/\\]/).pop() ?? name, ext = extOf(base);
  return (ext ? BY_EXT[ext] : undefined) ?? BY_NAME[base.toLowerCase()] ?? null;
}

export const isCode = (name: string) => codeLanguage(name) !== null;

/** What a file picker offers for these: every extension, and the names without one. */
export const CODE_ACCEPT = Object.keys(BY_EXT).map((e) => `.${e}`).join(",");

/** A code file's name as the note stores it: its stem's slug as a note id's is made (ASCII, lowercase, dashes) and its own
 *  extension, so it is safe in a link and a URL and keeps its language; `-2`, `-3` when the note has that one already. A
 *  file known by its whole name (Dockerfile) keeps that name, lowercased. The original stays as the link's text. */
export function codeName(original: string, taken: ReadonlySet<string>): string {
  const ext = extOf(original), base = ext ? original.slice(0, -(ext.length + 1)) : original;
  const slug = slugify(base), stem = slug === "note" && !/note/i.test(base) ? "file" : slug, dot = ext ? `.${ext}` : "";
  let n = `${stem}${dot}`;
  for (let i = 2; taken.has(n); i++) n = `${stem}-${i}${dot}`;
  return n;
}

/** The first `max` lines of `text` and how many it has in all (a final newline ends a line, it doesn't start one). */
export function headOf(text: string, max = CODE_PREVIEW_LINES): { head: string; lines: number } {
  const all = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  return { head: all.slice(0, max).join("\n"), lines: all.length };
}
