import { describe, expect, it } from "bun:test";
import { codeLanguage, codeName, headOf, isCode } from "../src/code-files";

describe("codeLanguage", () => {
  it("knows a file by its extension, any case", () => {
    expect(codeLanguage("app.ts")).toBe("typescript");
    expect(codeLanguage("Data.JSON")).toBe("json");
    expect(codeLanguage("README.md")).toBe("markdown");
    expect(codeLanguage("a/b/main.py")).toBe("python");
  });
  it("knows a few by their whole name", () => {
    expect(codeLanguage("Dockerfile")).toBe("docker");
    expect(codeLanguage("dockerfile")).toBe("docker");
    expect(codeLanguage("Makefile")).toBe("makefile");
  });
  it("null for anything else: a picture, a PDF, a drawing, a dotfile, no extension", () => {
    for (const n of ["a.jpg", "a.pdf", "a.excalidraw", ".env", "notes", "a.exe", "a.zip"]) expect(isCode(n), n).toBe(false);
  });
});

describe("codeName", () => {
  it("the stem's slug and its own extension, lowercased", () => {
    expect(codeName("My Script.TS", new Set())).toBe("my-script.ts");
    expect(codeName("Dockerfile", new Set())).toBe("dockerfile");
  });
  it("-2, -3 when taken", () => {
    expect(codeName("a.json", new Set(["a.json", "a-2.json"]))).toBe("a-3.json");
  });
  it("a stem with nothing a slug keeps is a file", () => {
    expect(codeName("???.py", new Set())).toBe("file.py");
    expect(codeName("notes.md", new Set())).toBe("notes.md");
  });
  it("keeps the language it was attached for", () => {
    for (const n of ["Ρύθμιση.yaml", "x.d.ts", "Makefile"]) expect(codeLanguage(codeName(n, new Set()))).toBe(codeLanguage(n));
  });
});

describe("headOf", () => {
  it("the first lines and the count, a final newline no line of its own, CRLF read", () => {
    expect(headOf("a\r\nb\nc\n", 2)).toEqual({ head: "a\nb", lines: 3 });
    expect(headOf("", 2)).toEqual({ head: "", lines: 1 });
  });
});
