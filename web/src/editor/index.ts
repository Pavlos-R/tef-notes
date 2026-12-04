// A WYSIWYG markdown editor in plain DOM: `createEditor(element, { markdown, onChange })`. It edits a note's body
// (the frontmatter is the caller's) and hands back the body as markdown. Nothing here knows React, the page, or
// the server: the caller wires those in. The note format lives in ./markdown, the keys and
// shortcuts in ./commands, the `/` menu in ./slash, the node views in ./views.
import { dropCursor } from "prosemirror-dropcursor";
import { gapCursor } from "prosemirror-gapcursor";
import { history } from "prosemirror-history";
import { Slice } from "prosemirror-model";
import type { Node } from "prosemirror-model";
import { EditorState, Plugin, Selection, TextSelection } from "prosemirror-state";
import { cellAround, tableEditing } from "prosemirror-tables";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import { base, commands, isActive, keys, linkAt, setLink, typed } from "./commands";
import type { CommandName } from "./commands";
import { chipHref, drawingPreviewSrc, fileChips, isDrawingLink, isFileLink, redrawChips, type CodeHead, type PdfPage, type PdfPages } from "./files";
import { changedRanges, fresh, FRESH_MS, tinted } from "./fresh";
import { heldMark, heldRange, hold, type Held } from "./held";
import { markdownSlice, normalizeBody, parse, schema, serialize, sliceMarkdown } from "./markdown";
import { cardUrl, linkCards } from "./link-cards";
import type { ResolveLink } from "./link-cards";
import { readLinks } from "./link-read";
import type { Summarize } from "./link-tools";
import { outlineOf, sameOutline, type OutlineItem } from "./outline";
import { pending } from "./pending";
import { slashMenu } from "./slash";
import { ImageView, ListItemView } from "./views";
import { noteLinkPath, safeHref } from "@/core/hyperlinks";
import { spliced } from "@/core/voice";
import type { ResolveImage } from "./views";

export { normalizeBody };
export { isCodeLink, isDrawingLink } from "./files";
export type { CodeHead, CommandName, Held, OutlineItem, PdfPage, PdfPages, ResolveImage, ResolveLink, Summarize };

/** A picture the note shows, for the viewer: an image, or a drawing's preview. `src` is the file's own path (`../attachments/<id>/<name>`). */
export type GalleryItem = { src: string; alt: string };

export type EditorOptions = {
  /** The body to open with. Opening never calls `onChange`. */
  markdown: string;
  /** The body as markdown after the edits the user makes (not after `setMarkdown`), and only when it changed. It is read
   *  out of the document once per `REPORT` ms of typing, not once per key; `flush` (and a blur, a shortcut chord, the page
   *  going away, `destroy`) reports what waits now. */
  onChange: (markdown: string) => void;
  /** The URL to show for an image's `src` (a note's `../attachments/<id>/<name>.jpg`); null: not available, a placeholder shows. Default: `src` itself. */
  resolveImage?: ResolveImage;
  /** The picture of a PDF link's first page, shown above its chip. Without it a PDF is only its chip. */
  pdfPage?: PdfPage;
  /** How many pages a PDF link's file has, shown on its first page. */
  pdfPages?: PdfPages;
  /** A code file link's first lines, drawn, shown above its chip. Without it a code file is only its chip. */
  codeHead?: CodeHead;
  /** Files (images, PDFs, code files) pasted or dropped. The caller stores them, then `insertMarkdown`s the lines that show them. */
  onFiles?: (files: File[]) => void;
  /** A PDF, drawing or code file chip tapped or clicked: the link's href (`../attachments/<id>/<name>.pdf`, `.excalidraw`, `.ts`). The caller opens the file. */
  onFile?: (href: string) => void;
  /** A photo (or a drawing's thumbnail) tapped or clicked: its `src`, and its place among the note's pictures (`gallery()`). The caller opens a viewer. */
  onImage?: (src: string, index: number) => void;
  /** A link opened with Ctrl or Cmd held, a link to another note clicked, or a link card clicked. Return true when handled; otherwise the link opens in a new tab. */
  onLink?: (href: string) => boolean;
  /** A link's Reader view button clicked: the page's URL. Every http(s) link in the note gets one (./link-read); the
   *  card under a paragraph that is only a URL gets its own. Without it there are no such buttons. */
  onRead?: (url: string) => void;
  /** A link's Summary button clicked: the page's summary block, which the editor puts under the link (./link-tools). Without
   *  it there are no such buttons. */
  summarize?: Summarize;
  /** The preview of a URL, for the card under a paragraph that is only that URL. Without it there are no cards. */
  resolveLink?: ResolveLink;
  placeholder?: string;
};

export type Editor = {
  /** The body now, as markdown. */
  markdown(): string;
  /** Report an edit still waiting for its `onChange` now; nothing when none waits. */
  flush(): void;
  /** Replace the body with one that came from elsewhere (the assistant's write, another device, a settled conflict). Not an
   *  edit: no `onChange`. What it changed is tinted for a moment (./fresh) and, unless the owner is typing, brought into view.
   *  False when typing not yet reported was there: the body predates it and is not taken. */
  setMarkdown(markdown: string): boolean;
  /** Insert markdown at the cursor (the end, if the editor was never touched). */
  insertMarkdown(markdown: string): void;
  /** Insert plain text at the cursor (the end, if never touched), spaced from a word before it: what dictation types. */
  insertText(text: string): void;
  focus(at?: "start" | "end"): void;
  setResolveImage(resolve: ResolveImage): void;
  /** Every picture the note shows, in order: its images and the previews of its drawings. */
  gallery(): GalleryItem[];
  /** The note's headings in order (./outline). The same array until one of them, or the words under it, changes. */
  outline(): OutlineItem[];
  /** The outline's heading at `index`, on the page: what a jump scrolls to, and what tells which section is being read. */
  headingElement(index: number): HTMLElement | null;
  /** A toolbar or shortcut action. `link` takes an href, or none to take the link off. False when it doesn't apply here. */
  run(name: CommandName, arg?: string): boolean;
  isActive(name: CommandName): boolean;
  inTable(): boolean;
  /** The cursor is in a list item that has a neighbour to swap with (`moveUp`, `moveDown`). */
  canMove(): boolean;
  /** The href of the link under the cursor. */
  linkHref(): string | null;
  /** The selected text's box on screen, for a bar floating over it. Null when nothing is selected, the selection isn't
   *  text (a picture, cells), it sits in code, the editor hasn't the focus, or a mouse is still dragging it out. */
  selectionBox(): DOMRect | null;
  /** Hold the selected words for an ask about them (./held): marked while the focus is elsewhere, changed only while
   *  unchanged. Null without a text selection. */
  hold(): Held | null;
  /** The held words' box on screen (they may have changed since: an answer replaced them), for what is anchored to them. */
  heldBox(): DOMRect | null;
  /** The editor's element: what a bar floating over the selection tracks the scrolling of. */
  readonly dom: HTMLElement;
  /** Called after every state change (edit or cursor move), focus change and the end of a mouse drag: redraw what depends on `isActive`. */
  subscribe(listener: () => void): () => void;
  destroy(): void;
};

const EXTERNAL = "tefnotes-external";
/** The longest an edit waits before `onChange` is told of it, ms. */
const REPORT = 150;
/** How long after a key the owner still counts as typing, ms: a change from elsewhere doesn't move the page under them. */
const TYPING = 3000;
/** How near the screen's edge a change still counts as out of view, px: the app's bars lie over that much of the page. */
const EDGE = 96;

/** Grey hint in an empty note. */
function placeholder(text: string) {
  return new Plugin({
    props: {
      decorations: (state) => {
        const { doc } = state, only = doc.firstChild;
        return doc.childCount === 1 && only?.type === schema.nodes.paragraph && only.content.size === 0
          ? DecorationSet.create(doc, [Decoration.node(0, only.nodeSize, { class: "is-empty", "data-placeholder": text })])
          : null;
      },
    },
  });
}

/** A paragraph drawn as something other than text (a link's card or player, pictures, PDF pages, drawings, code files): the caret
 *  has no line in it to land on. */
export function drawnOver(p: Node): boolean {
  if (p.type !== schema.nodes.paragraph || !p.childCount) return false;
  if (cardUrl(p)) return true;
  let file = false;
  for (let i = 0; i < p.childCount; i++) {
    const c = p.child(i);
    if (c.type === schema.nodes.image) { file = true; continue; }
    if (c.type === schema.nodes.hard_break || (c.isText && !c.text?.trim())) continue;
    const href = schema.marks.link.isInSet(c.marks)?.attrs.href;
    if (c.isText && href && isFileLink(href)) { file = true; continue; }
    return false;
  }
  return file;
}

/** The note always ends on a paragraph to type in, so there is somewhere to write after a table, a rule, a code block
 *  or an attachment. */
const trailingParagraph = new Plugin({
  appendTransaction: (_trs, _old, state) => {
    const last = state.doc.lastChild;
    return last?.type === schema.nodes.paragraph && !drawnOver(last) ? null : state.tr.insert(state.doc.content.size, schema.nodes.paragraph.create());
  },
});

export function createEditor(el: HTMLElement, options: EditorOptions): Editor {
  let resolve: ResolveImage = options.resolveImage ?? ((src) => src);
  let last = "", touched = false, dragging = false, typedAt = 0;
  let fading: ReturnType<typeof setTimeout> | undefined;
  const images = new Set<ImageView>(), listeners = new Set<() => void>();
  // `now` is the outline as the document stands; `shown` the array handed out, kept while it would draw the same
  let outlined: { doc: Node; now: OutlineItem[]; shown: OutlineItem[] } | null = null;
  const outline = () => {
    const doc = view.state.doc;
    if (outlined?.doc !== doc) {
      const now = outlineOf(doc);
      outlined = { doc, now, shown: outlined && sameOutline(outlined.shown, now) ? outlined.shown : now };
    }
    return outlined;
  };

  /** The note's pictures in order, from the document: what a tap on one pages through. */
  const gallery = (doc: Node): GalleryItem[] => {
    const out: GalleryItem[] = [];
    doc.descendants((n) => {
      if (n.type === schema.nodes.image) out.push({ src: n.attrs.src, alt: n.attrs.alt ?? "" });
      else if (n.isText) {
        const href = schema.marks.link.isInSet(n.marks)?.attrs.href;
        if (href && isDrawingLink(href) && !out.some((i) => i.src === drawingPreviewSrc(href))) out.push({ src: drawingPreviewSrc(href), alt: n.text ?? "" });
      }
    });
    return out;
  };

  /** A range's box on screen: over one line, its words; over several, the text's width from the first line's top to the last's foot. */
  const boxOf = (from: number, to: number): DOMRect => {
    const a = view.coordsAtPos(from, 1), b = view.coordsAtPos(to, -1);
    if (Math.abs(a.top - b.top) < 2) return new DOMRect(Math.min(a.left, b.left), Math.min(a.top, b.top), Math.abs(b.left - a.left), Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top));
    const box = view.dom.getBoundingClientRect();
    return new DOMRect(box.left, a.top, box.width, b.bottom - a.top);
  };

  // Focus lands after the event that reports it: tell the listeners once it has
  const notify = () => { queueMicrotask(() => listeners.forEach((l) => l())); };
  // The body is read out of the document once per burst of typing, and at once whenever something is about to read it
  const report = pending(() => {
    const md = serialize(view.state.doc);
    if (md !== last) { last = md; options.onChange(md); }
  }, REPORT);
  const leaving = () => report.flush();
  const hidden = () => { if (el.ownerDocument.visibilityState === "hidden") report.flush(); };
  window.addEventListener("pagehide", leaving, true);
  window.addEventListener("beforeunload", leaving, true);
  el.ownerDocument.addEventListener("visibilitychange", hidden, true);
  const open = (raw: string) => {
    const href = safeHref(raw);
    if (href !== null && !options.onLink?.(href)) window.open(href, "_blank", "noopener,noreferrer");
  };

  const stateFor = (doc: Node) => EditorState.create({
    doc,
    plugins: [
      history(), slashMenu, typed, keys, base, heldMark, fresh, dropCursor({ color: false, width: 2 }), gapCursor(), tableEditing(),
      placeholder(options.placeholder ?? ""), trailingParagraph, fileChips(() => resolve, options.pdfPage, options.pdfPages, options.codeHead),
      ...(options.onRead ? [readLinks(options.onRead, options.summarize)] : []),
      ...(options.resolveLink ? [linkCards(options.resolveLink, open, options.onRead, options.summarize)] : []),
    ],
  });

  // What the plugins keep true of the document (a paragraph to type in at its end) holds from the start, not from the first edit
  const opened = stateFor(parse(options.markdown));
  const view: EditorView = new EditorView(el, {
    state: opened.apply(opened.tr.setMeta("addToHistory", false)),
    attributes: { class: "md pm-editor", spellcheck: "true", "aria-label": "Note body", role: "textbox", "aria-multiline": "true" },
    nodeViews: {
      image: (node, v, getPos) => new ImageView(node, v, getPos, () => resolve, images),
      list_item: (node, v, getPos) => new ListItemView(node, v, getPos),
    },
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      if (tr.docChanged && !tr.getMeta(EXTERNAL)) { typedAt = Date.now(); report.poke(); }
      listeners.forEach((l) => l());
    },
    handleDOMEvents: {
      focus: () => { touched = true; notify(); return false; },
      blur: () => { report.flush(); notify(); return false; },
      // A selection being dragged out with the mouse isn't settled yet: what floats over it waits for the button's release
      mousedown: (_v, e) => {
        if (e.button !== 0) return false;
        dragging = true;
        document.addEventListener("mouseup", () => { dragging = false; notify(); }, { once: true });
        return false;
      },
      // A chip is a link's text: its click must not follow the href, which is no address
      click: (_v, e) => { if (chipHref(e.target)) e.preventDefault(); return false; },
    },
    // A chord may act on the saved note (Ctrl+S): what was typed before it is reported first
    handleKeyDown(_v, event) { if (event.metaKey || event.ctrlKey) report.flush(); return false; },
    handleClick(v, _pos, event) {
      const file = chipHref(event.target);
      if (file && options.onFile) { options.onFile(file); return true; }
      const src = (event.target as HTMLElement).closest<HTMLElement>(".pm-image img")?.dataset.src;
      if (src && options.onImage) { options.onImage(src, Math.max(0, gallery(v.state.doc).findIndex((i) => i.src === src))); return true; }
      const a = (event.target as HTMLElement).closest("a");
      const href = a?.getAttribute("href");
      // A link to another note opens on a plain click: it is for moving between notes; any other link needs Ctrl or Cmd
      if (!href || !(event.metaKey || event.ctrlKey || noteLinkPath(href))) return false;
      open(href);
      return true;
    },
    handlePaste(v, event) {
      const data = event.clipboardData;
      if (data?.files.length) { event.preventDefault(); options.onFiles?.([...data.files]); return true; }
      // A URL pasted over selected text links it
      const text = data?.getData("text/plain").trim() ?? "";
      if (!v.state.selection.empty && /^https?:\/\/\S+$/.test(text)) { setLink(text)(v.state, v.dispatch); return true; }
      return false;
    },
    handleDrop(v, event) {
      const files = [...(event.dataTransfer?.files ?? [])];
      if (!files.length) return false;
      event.preventDefault();
      event.stopPropagation();
      const at = v.posAtCoords({ left: event.clientX, top: event.clientY });
      if (at) v.dispatch(v.state.tr.setSelection(Selection.near(v.state.doc.resolve(at.pos))));
      options.onFiles?.(files);
      return true;
    },
    // Pasted plain text is markdown: a pasted list is a list
    clipboardTextParser: (text) => markdownSlice(text),
    clipboardTextSerializer: (slice) => sliceMarkdown(slice),
  });
  last = serialize(view.state.doc);

  /** The first of the words just tinted, brought to the middle of the screen when it lies outside it or under the app's bars. */
  const reveal = () => {
    const first = view.dom.querySelector(".pm-fresh"), win = el.ownerDocument.defaultView;
    if (!first || !win || Date.now() - typedAt < TYPING) return;
    const box = first.getBoundingClientRect();
    if (box.top >= EDGE && box.bottom <= win.innerHeight - EDGE) return;
    first.scrollIntoView({ block: "center", behavior: win.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };

  return {
    markdown: () => serialize(view.state.doc),
    flush: report.flush,

    setMarkdown(markdown) {
      // What was typed is the caller's before a body from elsewhere is weighed against it. When there was some, that body was
      // worked out without it: replacing the text with it would throw away the words typed and move the cursor back. It is left
      // alone; the draft merges it with the typing on its next save, and the merged body comes back here.
      const before = last;
      report.flush();
      if (last !== before) return false;
      // Parsing loses what typing leaves mid-word, a trailing space above all: a body that differs from the editor's only by
      // that (the save of "hello " read back, or the copy from before it) is the same text, and replacing it would eat the space.
      const doc = parse(markdown), next = serialize(doc), now = serialize(view.state.doc);
      if (next === now || next === normalizeBody(now)) { last = now; return true; }
      const at = view.state.selection.from;
      const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content).setMeta(EXTERNAL, true).setMeta("addToHistory", false);
      tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size))));
      const changed = changedRanges(view.state.doc, tr.doc);
      last = next;
      view.dispatch(tinted(tr, changed));
      clearTimeout(fading);
      if (changed.length) {
        fading = setTimeout(() => view.dispatch(tinted(view.state.tr, []).setMeta(EXTERNAL, true)), FRESH_MS);
        reveal();
      }
      return true;
    },

    insertMarkdown(markdown) {
      const doc = parse(markdown);
      if (!touched) view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
      view.dispatch(view.state.tr.replaceSelection(new Slice(doc.content, 0, 0)).scrollIntoView());
    },

    insertText(text) {
      if (!text) return;
      if (!touched) view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
      const { $from } = view.state.selection;
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
      view.dispatch(view.state.tr.insertText(spliced(before, text)).scrollIntoView());
      touched = true;
      view.focus();
    },

    focus(at) {
      if (at) view.dispatch(view.state.tr.setSelection(at === "start" ? Selection.atStart(view.state.doc) : Selection.atEnd(view.state.doc)));
      touched = true;
      view.focus();
    },

    setResolveImage(fn) {
      resolve = fn;
      images.forEach((v) => v.refresh());
      view.dispatch(view.state.tr.setMeta(EXTERNAL, true).setMeta(redrawChips, true));     // a drawing's thumbnail follows the resolver: draw the chips again
    },

    gallery: () => gallery(view.state.doc),

    outline: () => outline().shown,
    headingElement(index) {
      const item = outline().now[index];
      const el = item ? view.nodeDOM(item.pos) : null;
      return el instanceof HTMLElement ? el : null;
    },

    run(name, arg) {
      const ok = name === "link" ? setLink(arg ?? null)(view.state, view.dispatch) : commands[name](view.state, view.dispatch, view);
      if (ok) view.focus();
      return ok;
    },
    isActive: (name) => isActive(view.state, name),
    inTable: () => cellAround(view.state.selection.$from) !== null,
    canMove: () => commands.moveUp(view.state) || commands.moveDown(view.state),
    linkHref: () => linkAt(view.state),
    selectionBox() {
      const sel = view.state.selection;
      if (dragging || sel.empty || !(sel instanceof TextSelection) || sel.$from.parent.type.spec.code || !view.hasFocus()) return null;
      return boxOf(sel.from, sel.to);
    },
    heldBox() {
      const r = heldRange(view.state);
      return r && r.to > r.from ? boxOf(r.from, r.to) : null;
    },
    hold: () => hold(view),
    dom: view.dom,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    destroy() {
      clearTimeout(fading);
      report.flush();
      window.removeEventListener("pagehide", leaving, true);
      window.removeEventListener("beforeunload", leaving, true);
      el.ownerDocument.removeEventListener("visibilitychange", hidden, true);
      listeners.clear();
      view.destroy();
    },
  };
}
