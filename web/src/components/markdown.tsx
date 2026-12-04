// Markdown read, not edited (Reader view, a task's notes, a confirm card): GitHub-flavoured, a typed line break kept (as on
// the phone), checkboxes shown as they are (a note's own are ticked in its editor). A photo opens in the lightbox, a PDF chip
// in the PDF viewer, a code file's in the code viewer, a drawing chip as its picture.
import type { Element, Root, RootContent } from "hast";
import { ImageOff } from "lucide-react";
import { memo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { noteLinkPath } from "@/core/hyperlinks";
import { noteIdOf } from "@/core/notes";
import { Lightbox, type LightboxItem } from "@/components/lightbox";
import { CodeViewer } from "@/components/code-viewer";
import { PdfViewer } from "@/components/pdf-viewer";
import { isCode } from "@/core/code-files";
import { attachmentLink, drawingPreview, isDrawing, isPdf } from "@/core/photos";
import { noteHref } from "@/lib/nav";
import { cn } from "@/lib/utils";

/** Task checkboxes drawn in full colour: remark-gfm draws them disabled, greyed. They stay read-only. */
function plainBoxes() {
  return (tree: Root) => {
    const walk = (n: Root | RootContent) => {
      if (n.type === "element") {
        const e = n as Element;
        if (e.tagName === "input" && e.properties.type === "checkbox") delete e.properties.disabled;
      }
      if ("children" in n) n.children.forEach(walk);
    };
    walk(tree);
  };
}

type Props = {
  body: string;
  className?: string;
  onNote?: (id: string) => void;
};

export const Markdown = memo(function Markdown({ body, className, onNote }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [pictures, setPictures] = useState<{ items: LightboxItem[]; index: number | null }>({ items: [], index: null });
  // The file open in a viewer: a PDF or a code file
  const [file, setFile] = useState<{ url: string; name: string; code: boolean } | null>(null);

  /** The photos on the page (a placeholder isn't one), `img` the one in view. */
  const look = (img: HTMLImageElement) => {
    const all = [...(root.current?.querySelectorAll("img") ?? [])];
    setPictures({ items: all.map((i) => ({ url: i.currentSrc || i.src, alt: i.alt })), index: Math.max(0, all.indexOf(img)) });
  };

  return (
    <div ref={root} className={cn("md", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[plainBoxes]}
        components={{
          input: (p) => (p.type === "checkbox" ? <input type="checkbox" checked={!!p.checked} readOnly onClick={(e) => e.stopPropagation()} /> : null),
          a: ({ href = "", title, children }) => {
            // A PDF, drawing or code file of this note's: a chip, opening in its viewer once its href is a server URL, plain until then
            const att = attachmentLink(href);
            if (att && (isPdf(att.name) || isDrawing(att.name) || isCode(att.name))) {
              const drawing = isDrawing(att.name), code = isCode(att.name), shown = /^https?:/.test(href);
              const kind = cn("file-chip", drawing && "drawing-chip", code && "code-chip");
              return shown
                ? <a className={kind} href={href} title={title}
                    onClick={(e) => {
                      e.preventDefault(); e.stopPropagation();
                      if (drawing) setPictures({ items: [{ url: drawingPreview(href), alt: att.name }], index: 0 });
                      else setFile({ url: href, name: att.name, code });
                    }}>{children}</a>
                : <span className={kind} title="Not on the server yet">{children}</span>;
            }
            const note = noteLinkPath(href);
            return note ? (
              <a href={noteHref(noteIdOf(note))} title={title} onClick={(e) => { e.preventDefault(); e.stopPropagation(); onNote?.(noteIdOf(note)); }}>{children}</a>
            ) : <a href={href} title={title} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{children}</a>;
          },
          img: ({ src, alt }) =>
            // A photo of this note's that the server doesn't list (yet) still reads `attachments/…`: a placeholder, not a broken image
            typeof src === "string" && !/^(\.\.?\/|\/)?attachments\//.test(src) ? (
              <img src={src} alt={alt ?? ""} loading="lazy" className="cursor-zoom-in" onClick={(e) => { e.stopPropagation(); look(e.currentTarget); }} />
            ) : (
              <span className="inline-flex items-center gap-2 rounded-xl border border-dashed border-line px-3 py-6 text-faint text-xs">
                <ImageOff className="size-4" /> {alt || "photo"}
              </span>
            ),
        }}
      >
        {body}
      </ReactMarkdown>
      <Lightbox items={pictures.items} index={pictures.index} onIndex={(index) => setPictures((p) => ({ ...p, index }))} />
      <PdfViewer url={file && !file.code ? file.url : null} name={file?.name ?? ""} onClose={() => setFile(null)} />
      <CodeViewer url={file?.code ? file.url : null} name={file?.name ?? ""} onClose={() => setFile(null)} />
    </div>
  );
});
