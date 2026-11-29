// Settings → Hotkeys: the desktop's keyboard shortcuts, read only. The keys themselves live where they act
// (components/shell.tsx, note-pane.tsx, drawing-layer.tsx, editor/commands.ts); a key changed there is changed here too.
import { Group, Page } from "@/components/settings/kit";
import { Kbd, KbdGroup } from "@/components/ui/kbd";

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
const MOD = mac ? "⌘" : "Ctrl", ALT = mac ? "⌥" : "Alt", SHIFT = mac ? "⇧" : "Shift";

type Hotkey = { keys: string[]; what: string };
const GROUPS: { title: string; hint?: string; keys: Hotkey[] }[] = [
  { title: "Anywhere", hint: "The single keys work when you aren't typing.", keys: [
    { keys: [MOD, "K"], what: "Search and commands" },
    { keys: ["/"], what: "Search" },
    { keys: [MOD, "/"], what: "Open or close the assistant" },
    { keys: ["A"], what: "Open or close the assistant" },
    { keys: ["N"], what: "New note" },
    { keys: ["Q"], what: "Quick add" },
    { keys: ["["], what: "Show or hide the sidebar" },
    { keys: ["Esc"], what: "Close, or clear the selection" },
  ] },
  { title: "Notes list", keys: [
    { keys: [MOD, "Click"], what: "Add a note to the selection" },
    { keys: [SHIFT, "Click"], what: "Select a range" },
  ] },
  { title: "Editor", keys: [
    { keys: [MOD, "S"], what: "Save now (a drawing too)" },
    { keys: [MOD, "B"], what: "Bold" },
    { keys: [MOD, "I"], what: "Italic" },
    { keys: [MOD, "E"], what: "Code" },
    { keys: [MOD, SHIFT, "X"], what: "Strikethrough" },
    { keys: [MOD, ALT, "1–3"], what: "Heading 1–3" },
    { keys: [MOD, ALT, "0"], what: "Paragraph" },
    { keys: [MOD, SHIFT, "7"], what: "Numbered list" },
    { keys: [MOD, SHIFT, "8"], what: "Bulleted list" },
    { keys: [MOD, SHIFT, "9"], what: "Checklist" },
    { keys: [ALT, "↑ / ↓"], what: "Move the block up or down" },
    { keys: ["Tab"], what: "Indent, or next table cell" },
    { keys: [SHIFT, "Tab"], what: "Outdent, or previous table cell" },
    { keys: [SHIFT, "Enter"], what: "Line break" },
    { keys: [MOD, "Z"], what: "Undo" },
    { keys: [MOD, SHIFT, "Z"], what: "Redo" },
    { keys: ["/"], what: "Insert menu, at a line's start" },
    { keys: [MOD, "Click"], what: "Open a link" },
  ] },
  { title: "Pictures", keys: [{ keys: ["← / →"], what: "Previous or next picture" }] },
];

export function Hotkeys() {
  return (
    <Page title="Hotkeys">
      {GROUPS.map((g) => (
        <Group key={g.title} title={g.title} hint={g.hint}>
          {g.keys.map((k) => (
            <div key={k.what + k.keys.join()} className="flex min-h-11 items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">{k.what}</span>
              <KbdGroup>{k.keys.map((key) => <Kbd key={key}>{key}</Kbd>)}</KbdGroup>
            </div>
          ))}
        </Group>
      ))}
    </Page>
  );
}
