// Code coloured for reading: a note's code files (their card in the note, src/editor/files.ts, and the viewer,
// components/code-viewer.tsx). Shiki on Oniguruma, the grammars' own regex engine as WebAssembly (inlined in its chunk, so
// the service worker keeps it for offline): shiki's JavaScript engine colours wrongly on JavaScriptCore (Bun, Safari), a
// comment read as code. Each language is a chunk of its own, loaded the first time a file of it is shown, and this module
// is itself loaded only when the first code file is. Only the languages a note shows code in (core's `CODE_LANGUAGES`) are
// here, never shiki's whole bundle: every chunk is precached by the service worker, and all of shiki's grammars are 9 MB. The theme is
// shiki's CSS-variables one: every colour is a `var(--shiki-…)` that index.css sets from the app's palette, so code follows
// the owner's theme and accent and no colour is written here. Built as DOM, never as an HTML string.
import { createCssVariablesTheme, createHighlighterCore, type HighlighterCore, type LanguageRegistration, type ThemedToken } from "shiki/core";
import { createOnigurumaEngine } from "shiki/engine/oniguruma";

const THEME = "tefnotes";
/** Past this much text a file is shown plain: shiki colours on the main thread, and a big file isn't read for its colours. */
const COLOUR_MAX = 200_000;

let highlighter: Promise<HighlighterCore> | null = null;
const shiki = () => (highlighter ??= createHighlighterCore({
  themes: [createCssVariablesTheme({ name: THEME, variablePrefix: "--shiki-", fontStyle: true })],
  langs: [],
  engine: createOnigurumaEngine(import("shiki/wasm")),
}));

/** The grammar of each language a code file may be shown in (core's `CODE_LANGUAGES`, test/highlight.test.ts holds them
 *  equal); `text` is plain and has none. */
export const GRAMMARS: Record<string, () => Promise<{ default: LanguageRegistration[] }>> = {
  "astro": () => import("shiki/langs/astro.mjs"),
  "bat": () => import("shiki/langs/bat.mjs"),
  "c": () => import("shiki/langs/c.mjs"),
  "clojure": () => import("shiki/langs/clojure.mjs"),
  "cpp": () => import("shiki/langs/cpp.mjs"),
  "csharp": () => import("shiki/langs/csharp.mjs"),
  "css": () => import("shiki/langs/css.mjs"),
  "csv": () => import("shiki/langs/csv.mjs"),
  "dart": () => import("shiki/langs/dart.mjs"),
  "diff": () => import("shiki/langs/diff.mjs"),
  "docker": () => import("shiki/langs/docker.mjs"),
  "elixir": () => import("shiki/langs/elixir.mjs"),
  "erlang": () => import("shiki/langs/erlang.mjs"),
  "fish": () => import("shiki/langs/fish.mjs"),
  "go": () => import("shiki/langs/go.mjs"),
  "graphql": () => import("shiki/langs/graphql.mjs"),
  "groovy": () => import("shiki/langs/groovy.mjs"),
  "haskell": () => import("shiki/langs/haskell.mjs"),
  "hcl": () => import("shiki/langs/hcl.mjs"),
  "html": () => import("shiki/langs/html.mjs"),
  "ini": () => import("shiki/langs/ini.mjs"),
  "java": () => import("shiki/langs/java.mjs"),
  "javascript": () => import("shiki/langs/javascript.mjs"),
  "json": () => import("shiki/langs/json.mjs"),
  "json5": () => import("shiki/langs/json5.mjs"),
  "jsonc": () => import("shiki/langs/jsonc.mjs"),
  "jsx": () => import("shiki/langs/jsx.mjs"),
  "julia": () => import("shiki/langs/julia.mjs"),
  "just": () => import("shiki/langs/just.mjs"),
  "kotlin": () => import("shiki/langs/kotlin.mjs"),
  "less": () => import("shiki/langs/less.mjs"),
  "log": () => import("shiki/langs/log.mjs"),
  "lua": () => import("shiki/langs/lua.mjs"),
  "makefile": () => import("shiki/langs/makefile.mjs"),
  "markdown": () => import("shiki/langs/markdown.mjs"),
  "mdx": () => import("shiki/langs/mdx.mjs"),
  "nim": () => import("shiki/langs/nim.mjs"),
  "nix": () => import("shiki/langs/nix.mjs"),
  "objective-c": () => import("shiki/langs/objective-c.mjs"),
  "ocaml": () => import("shiki/langs/ocaml.mjs"),
  "perl": () => import("shiki/langs/perl.mjs"),
  "php": () => import("shiki/langs/php.mjs"),
  "powershell": () => import("shiki/langs/powershell.mjs"),
  "prisma": () => import("shiki/langs/prisma.mjs"),
  "properties": () => import("shiki/langs/properties.mjs"),
  "proto": () => import("shiki/langs/proto.mjs"),
  "python": () => import("shiki/langs/python.mjs"),
  "r": () => import("shiki/langs/r.mjs"),
  "ruby": () => import("shiki/langs/ruby.mjs"),
  "rust": () => import("shiki/langs/rust.mjs"),
  "sass": () => import("shiki/langs/sass.mjs"),
  "scala": () => import("shiki/langs/scala.mjs"),
  "scss": () => import("shiki/langs/scss.mjs"),
  "shellscript": () => import("shiki/langs/shellscript.mjs"),
  "sql": () => import("shiki/langs/sql.mjs"),
  "svelte": () => import("shiki/langs/svelte.mjs"),
  "swift": () => import("shiki/langs/swift.mjs"),
  "toml": () => import("shiki/langs/toml.mjs"),
  "tsv": () => import("shiki/langs/tsv.mjs"),
  "tsx": () => import("shiki/langs/tsx.mjs"),
  "typescript": () => import("shiki/langs/typescript.mjs"),
  "vue": () => import("shiki/langs/vue.mjs"),
  "xml": () => import("shiki/langs/xml.mjs"),
  "yaml": () => import("shiki/langs/yaml.mjs"),
  "zig": () => import("shiki/langs/zig.mjs"),
};

/** `code`'s lines as coloured tokens in `lang`; plain (one token a line) for `text`, a language without a grammar here, or a big file. */
export async function tokens(code: string, lang: string): Promise<ThemedToken[][]> {
  const text = code.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const grammar = GRAMMARS[lang];
  if (!grammar || text.length > COLOUR_MAX) return text.split("\n").map((content) => [{ content, offset: 0 }]);
  const hl = await shiki();
  if (!hl.getLoadedLanguages().includes(lang)) await hl.loadLanguage(grammar);
  return hl.codeToTokens(text, { lang, theme: THEME }).tokens;
}

/** Shiki's font style bits: italic 1, bold 2, underline 4. */
const ITALIC = 1, BOLD = 2, UNDERLINE = 4;

/** The lines as a `<pre class="code-lines"><code>`, a `<span class="line">` each (index.css numbers them). */
export function codeBlock(lines: ThemedToken[][]): HTMLPreElement {
  const pre = document.createElement("pre"), code = document.createElement("code");
  pre.className = "code-lines";
  for (const line of lines) {
    const row = document.createElement("span");
    row.className = "line";
    for (const t of line) {
      const s = document.createElement("span");
      s.textContent = t.content;
      if (t.color) s.style.color = t.color;
      const f = t.fontStyle ?? 0;
      if (f & ITALIC) s.style.fontStyle = "italic";
      if (f & BOLD) s.style.fontWeight = "600";
      if (f & UNDERLINE) s.style.textDecoration = "underline";
      row.append(s);
    }
    code.append(row, "\n");
  }
  pre.append(code);
  return pre;
}
