import { describe, expect, it } from "bun:test";
import { CODE_LANGUAGES } from "@/core/code-files";
import { GRAMMARS, tokens } from "@/lib/highlight";

describe("highlight", () => {
  it("has a grammar for every language a code file may be shown in, and no other", () => {
    expect(Object.keys(GRAMMARS).sort()).toEqual([...CODE_LANGUAGES].filter((l) => l !== "text").sort());
  });
  it("colours with the theme's variables, never a colour of its own", async () => {
    const lines = await tokens("const a = 'x'; // note\n", "typescript");
    expect(lines).toHaveLength(1);
    const colours = new Set(lines.flat().map((t) => t.color).filter(Boolean));
    expect(colours).toContain("var(--shiki-token-comment)");
    expect(colours).toContain("var(--shiki-token-string-expression)");
    for (const c of colours) expect(c).toMatch(/^var\(--shiki-[a-z-]+\)$/);
  });
  it("text is plain, a line a token, CRLF and a final newline read", async () => {
    expect(await tokens("a\r\nb\n", "text")).toEqual([[{ content: "a", offset: 0 }], [{ content: "b", offset: 0 }]]);
  });
});
