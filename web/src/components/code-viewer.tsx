// A note's code file read in the app: the whole file coloured (lib/code-files.ts), its lines numbered, in a dialog, with Copy and
// Download. In a window and not a browser tab because the server serves attachments as downloads under a sandboxing CSP.
import { Check, Copy, Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Boundary } from "@/components/boundary";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { codeLanguage, headOf } from "@/core/code-files";
import { useNarrow } from "@/hooks/media";
import { codeBlock, codeText } from "@/lib/code-files";
import { message } from "@/services/api";

/** `url`: the file on the server; `name`: its file name, which says its language. Null `url` is closed. */
export function CodeViewer({ url, name, onClose }: { url: string | null; name: string; onClose: () => void }) {
  const narrow = useNarrow();
  return (
    <Dialog open={url !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent aria-describedby={undefined} data-side={narrow ? "bottom" : undefined} className="flex h-[92dvh] w-[min(64rem,96vw)] max-w-none flex-col gap-0 p-0 sm:max-w-none">
        <DialogTitle className="truncate border-b border-line py-3 pr-12 pl-4 font-mono text-sm font-semibold">{name}</DialogTitle>
        <DialogDescription className="sr-only">The file's text</DialogDescription>
        {url ? <Boundary what="The file" resetKey={url}><Lines key={url} url={url} name={name} /></Boundary> : null}
      </DialogContent>
    </Dialog>
  );
}

function Lines({ url, name }: { url: string; name: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [text, setText] = useState<string | null>(null), [err, setErr] = useState(""), [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      const t = await codeText(url);
      const block = await codeBlock(t, name);
      if (!live) return;
      host.current?.replaceChildren(block);
      setText(t);
    })().catch((e) => { if (live) setErr(message(e)); });
    return () => { live = false; };
  }, [url, name]);

  const copy = async () => {
    if (text === null) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const lines = text === null ? null : headOf(text, 0).lines;

  return (
    <>
      <div className="relative min-h-0 flex-1 overflow-auto">
        <p role="status" className="sr-only">{text === null && !err ? "Opening…" : ""}</p>
        {text === null && !err ? <div className="space-y-2 p-4">{[70, 45, 85, 60, 30].map((w) => <Skeleton key={w} className="h-4 rounded-sm" style={{ width: `${w}%` }} />)}</div> : null}
        {err ? <p className="p-6 text-center text-down text-sm">Couldn’t open it: {err}</p> : null}
        <div ref={host} className="code-file" />
      </div>
      <footer className="flex h-12 shrink-0 items-center gap-2 border-t border-line px-3 text-dim text-sm">
        <span className="min-w-0 flex-1 truncate tabular-nums">{codeLanguage(name)}{lines === null ? "" : ` · ${lines === 1 ? "1 line" : `${lines} lines`}`}</span>
        <Button variant="ghost" size="sm" disabled={text === null} onClick={() => { void copy(); }}>{copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}</Button>
        <Button variant="ghost" size="sm" asChild><a href={url} download={name}><Download /> Download</a></Button>
      </footer>
    </>
  );
}
