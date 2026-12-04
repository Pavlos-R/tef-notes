// A link to a PDF or a drawing attached to the note (`[name.pdf](../attachments/<id>/<name>.pdf)`, `[sketch](../attachments/<id>/<name>.excalidraw)`)
// drawn as a chip. The markdown is untouched: the link's own text is decorated, so the chip edits, copies and round-trips
// like any link, and a tap on it hands the href to the caller (which opens the file) instead of placing the cursor.
// A drawing's chip sits under the drawing itself, the PNG kept beside it, shown full width when the page can show it; a
// PDF's under its first page, the server's picture of it (`pdfPage`), with its page count (`pdfPages`) on it once known:
// so the note reads like the document, or shows the diagram, not an icon of it. That picture carries a Delete button on its
// corner, as a photo does (./views): a tap takes the link out of the note. A code file's chip sits under its first lines,
// coloured (`codeHead`, the caller's: the editor knows no highlighter), with its line count on them: a card of the file.
import type { Mark, Node } from "prosemirror-model";
import type { EditorView } from "prosemirror-view";
import { PluginKey } from "prosemirror-state";
import { Decoration } from "prosemirror-view";
import { isCode } from "@/core/code-files";
import { attachmentLink, drawingPreview, isDrawing, isPdf } from "@/core/photos";
import { blockDecorations } from "./incremental";
import { schema } from "./markdown";
import { cornerDelete, onCornerDelete } from "./views";
import type { ResolveImage } from "./views";

export const FILE_CHIP = "file-chip", DRAWING_CHIP = "drawing-chip", DRAWING_PAGE = "drawing-page", PDF_PAGE = "pdf-page", PDF_COUNT = "pdf-count";
export const CODE_CHIP = "code-chip", CODE_PAGE = "code-page";

/** The picture of a PDF link's first page, by href; null when there is none to show (no server, not a note's PDF). */
export type PdfPage = (href: string) => string | null;
/** How many pages a PDF link's file has, by href; null when unknown. */
export type PdfPages = (href: string) => Promise<number | null>;
/** A code file link's first lines, drawn, and how many lines it has, by href; null when it can't be read (yet). */
export type CodeHead = (href: string) => Promise<{ block: HTMLElement; lines: number } | null>;

/** Whether `href` is a PDF in this note's attachments. */
export const isPdfLink = (href: string) => {
  const a = attachmentLink(href);
  return !!a && isPdf(a.name);
};

/** Whether `href` is a drawing in this note's attachments. */
export const isDrawingLink = (href: string) => {
  const a = attachmentLink(href);
  return !!a && isDrawing(a.name);
};

/** Whether `href` is a code or text file in this note's attachments. */
export const isCodeLink = (href: string) => {
  const a = attachmentLink(href);
  return !!a && isCode(a.name);
};

/** Whether `href` is a file the note draws as a chip: a PDF, a drawing or a code file. */
export const isFileLink = (href: string) => isPdfLink(href) || isDrawingLink(href) || isCodeLink(href);

/** The picture of a drawing's link: the PNG beside it, as an image's `src` (so the page's resolver finds it). */
export const drawingPreviewSrc = (href: string) => drawingPreview(href);

const kindOf = (href: string) => (isPdfLink(href) ? FILE_CHIP : isDrawingLink(href) ? `${FILE_CHIP} ${DRAWING_CHIP}` : isCodeLink(href) ? `${FILE_CHIP} ${CODE_CHIP}` : null);

/** A file's picture: not editable, a click on it is a click on the chip. */
function thumb(url: string, href: string, label: string) {
  const img = document.createElement("img");
  img.src = url;
  img.alt = label;
  img.draggable = false;
  img.contentEditable = "false";
  img.dataset.href = href;
  return img;
}

/** Take the file link starting at `from` out of the note: every run of text under that same link. */
function removeLink(view: EditorView, from: number | undefined, href: string) {
  if (view.isDestroyed || from === undefined) return;
  const $from = view.state.doc.resolve(from), block = $from.parent;
  let to = from;
  for (let i = $from.index(); i < block.childCount; i++) {
    if (schema.marks.link.isInSet(block.child(i).marks)?.attrs.href !== href) break;
    to += block.child(i).nodeSize;
  }
  if (to > from) view.dispatch(view.state.tr.delete(from, to));
}

/** A PDF's first page, its page count on its corner once `count` answers, or a drawing (`className` DRAWING_PAGE). A picture
 *  that can't be had (yet) goes: just the chip. */
function page(url: string, href: string, label: string, count: Promise<number | null> | undefined, remove: () => void, className = PDF_PAGE) {
  const box = document.createElement("span");
  box.className = className;
  box.contentEditable = "false";
  box.dataset.href = href;
  const img = thumb(url, href, label);
  img.onerror = () => box.remove();
  box.append(img, cornerDelete(className === PDF_PAGE ? "Delete the PDF from the note" : "Delete the drawing from the note", remove));
  count?.then((n) => {
    if (!n) return;
    const tag = document.createElement("span");
    tag.className = PDF_COUNT;
    tag.textContent = n === 1 ? "1 page" : `${n} pages`;
    box.append(tag);
  }, () => {});
  return box;
}

/** A code file's first lines, once `head` has them, with its line count and the Delete button; a file that can't be read
 *  leaves just the chip. Each card draws its own copy of the lines, so one file linked twice shows twice. */
function codePage(href: string, head: ReturnType<CodeHead>, remove: () => void) {
  const box = document.createElement("span");
  box.className = CODE_PAGE;
  box.contentEditable = "false";
  box.dataset.href = href;
  box.hidden = true;
  head.then((h) => {
    if (!h) return;
    const tag = document.createElement("span");
    tag.className = PDF_COUNT;
    tag.textContent = h.lines === 1 ? "1 line" : `${h.lines} lines`;
    box.append(h.block.cloneNode(true), tag, cornerDelete("Delete the file from the note", remove));
    box.hidden = false;
  }, () => {});
  return box;
}

/** One chip per run of text under the same PDF, drawing or code link in a text block, so a name with bold in it is still one chip. */
function chipsIn(block: Node, at: number, doc: Node, resolve: ResolveImage, pdfPage: PdfPage | undefined, counted: (href: string) => Promise<number | null> | undefined, headed: (href: string) => ReturnType<CodeHead> | undefined): Decoration[] {
  const out: Decoration[] = [];
  let run: { mark: Mark; from: number; to: number } | null = null;
  const close = () => {
    if (run) {
      const href: string = run.mark.attrs.href, label = doc.textBetween(run.from, run.to);
      out.push(Decoration.inline(run.from, run.to, { class: kindOf(href) ?? FILE_CHIP, "data-href": href }));
      const url = isDrawingLink(href) ? resolve(drawingPreviewSrc(href)) : null;
      if (url) out.push(Decoration.widget(run.from, (view, getPos) => page(url, href, label, undefined, () => removeLink(view, getPos(), href), DRAWING_PAGE), { side: -1, key: `drawing\n${url}`, ignoreSelection: true, stopEvent: onCornerDelete }));
      const first = isPdfLink(href) ? pdfPage?.(href) : null;
      if (first) out.push(Decoration.widget(run.from, (view, getPos) => page(first, href, label, counted(href), () => removeLink(view, getPos(), href)), { side: -1, key: `page\n${first}`, ignoreSelection: true, stopEvent: onCornerDelete }));
      const head = isCodeLink(href) ? headed(href) : undefined;
      if (head) out.push(Decoration.widget(run.from, (view, getPos) => codePage(href, head, () => removeLink(view, getPos(), href)), { side: -1, key: `code\n${href}`, ignoreSelection: true, stopEvent: onCornerDelete }));
    }
    run = null;
  };
  block.forEach((child, offset) => {
    const mark = schema.marks.link.isInSet(child.marks);
    const from = at + 1 + offset;
    if (mark && kindOf(mark.attrs.href)) {
      if (run && run.mark.eq(mark)) run.to = from + child.nodeSize;
      else { close(); run = { mark, from, to: from + child.nodeSize }; }
    } else close();
  });
  close();
  return out;
}

/** Tells the chips plugin to draw every drawing's picture again: the page's resolver changed. */
export const redrawChips = new PluginKey("fileChips");

/** `ask` once per href for as long as the editor lives (a stored file never changes); asked again after a failure. */
function once<T>(ask: ((href: string) => Promise<T>) | undefined) {
  const asked = new Map<string, Promise<T>>();
  return (href: string) => {
    if (!ask) return undefined;
    let p = asked.get(href);
    if (!p) { p = ask(href); p.catch(() => asked.delete(href)); asked.set(href, p); }
    return p;
  };
}

/** The chips plugin; `resolve` is asked for a drawing's preview, `pdfPage` for a PDF's first page, as a chip is read
 *  (every chip again on `redrawChips`); `pdfPages` and `codeHead` once per file. */
export function fileChips(resolve: () => ResolveImage, pdfPage?: PdfPage, pdfPages?: PdfPages, codeHead?: CodeHead) {
  const counted = once(pdfPages), headed = once(codeHead);
  return blockDecorations((block, at, _parent, doc) => chipsIn(block, at, doc, resolve(), pdfPage, counted, headed), { redraw: redrawChips });
}

/** The file link a click (on its chip, thumbnail, page or lines) landed on, as its href; null when it landed anywhere else. */
export const chipHref = (target: EventTarget | null) =>
  (target as HTMLElement | null)?.closest<HTMLElement>(`.${FILE_CHIP}, .${DRAWING_PAGE}, .${PDF_PAGE}, .${CODE_PAGE}`)?.dataset.href ?? null;
