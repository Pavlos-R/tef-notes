# TEF Notes CLI

<!-- reviewed: 2026-12-04 -->

TEF Notes from a terminal: notes and tasks, for you and for coding agents. It is the same client the web app uses (`packages/core/src/client/pocketbase.ts`), so every write is a compare-and-swap on the record's `rev`: nothing here
overwrites an edit it has not seen. The note format and the write contract are in
[`../ARCHITECTURE.md`](../ARCHITECTURE.md).

A coding agent can read and append to your notes with it, and tick tasks, without any access to files in this
repository.

## Setup

You need [bun](https://bun.sh), the whole repository cloned (the CLI imports [`../packages/core`](../packages/core/README.md)),
and a running server ([`../server/README.md`](../server/README.md)).

```sh
cd cli && bun install
bun tefnotes.ts server https://your-server:port    # once per machine
bun tefnotes.ts ls
```

`server` checks that the address answers like a TEF Notes server, then keeps it in
`${XDG_STATE_HOME:-~/.local/state}/tefnotes/server.json`.

To get a plain `tefnotes` command, symlink the script onto your `PATH` (it starts with a `bun` shebang and is
executable):

```sh
ln -s "$PWD/tefnotes.ts" ~/.local/bin/tefnotes
```

or use a shell alias, `alias tefnotes='bun /path/to/cli/tefnotes.ts'`. The package also declares a `bin`, so
`bun link` should work too; the symlink is what has been tested.

## Commands

`tefnotes --help` prints this list. `<id>` is `20261005-lidl`, `notes/20261005-lidl.md`, or `memory`.

| Command | Does |
|---|---|
| `server <url>` | Where the notes are |
| `ls [tag]` | Notes, pinned first then newest: id, title, tags, pinned |
| `tags` | The defined tags: name, colour, description |
| `tag <name> [--color <c>] [--about <text>]` | Defines a tag, or changes its definition |
| `tags --describe [--write]` | Descriptions the server writes from each tag's notes; printed, or with `--write` saved over the existing ones |
| `cat <id>` | A note's whole file; its `rev` goes to stderr |
| `links <id>` | What is linked to a note and from it: `← task <task-id> · title · about` for a task about it, `→ <type> <id> · role` for what it points at |
| `grep <words…>` | Notes holding every word |
| `search <words…>` | Notes by their words and meaning, best first: id, title, `words`/`meaning`/`both`, snippet. The agent\'s own search (`GET /agent/search`) |
| `new <title> [< body]` | A new note, body from stdin; prints its id |
| `append <id> [< text]` | Adds text at the end (one line becomes a bullet) |
| `attach <id> <file…>` | Adds code or text files (`.ts`, `.json`, `.md`, `.py`, a Dockerfile…) and PDFs to the note as they are, each linked at the end by its own name; the web app shows a code file highlighted. A photo goes in from the web app or the phone, which shrink it |
| `draw <id> <file> [--label …] [--replace <name>]` | Adds an Excalidraw scene to the note as a drawing, with a PNG the server draws of it (needs the server's agent) |
| `put <id> <rev> [< file]` | Replaces the whole file, if the note is still at `<rev>` |
| `edit <id>` | Opens `$EDITOR`; edits made meanwhile are merged in |
| `rm <id> <rev>` | Deletes the note, photos and all, if it is still at `<rev>` |
| `memory` | The in-app agent's memory file |
| `chats` | The assistant's saved chats, newest first: id, title, last active |
| `drop-chat <id…>` | Deletes those chats from every device; the notes they wrote stay |
| `export <dir>` | Every note as `<dir>/notes/<file>.md`, and the files they link (photos, PDFs, code files) as `<dir>/attachments/<note-id>/<name>` |
| `import <dir> [--dry-run] [--update]` | Every `.md` under `<dir>` as a note (an export comes back unchanged; any Markdown folder works), the files its links point at as its attachments. A note whose id is already there is skipped; `--update` writes over it at its current rev |
| `today` | Tasks to do today (and overdue), then this evening's |
| `tasks [view]` | `inbox` (default), `today`, `upcoming`, or `logbook`; each task line ends `about <note ids>` when it is linked to notes |
| `add <title> [options]` | A task, to the Inbox; prints its id |
| `done <task-id>` | Ticks a task (a repeating one gets its next round, linked to the same notes); the first letters of an id do |
| `set <task-id> [options]` | Changes a task: `--title` and `add`\'s options but `--note`; `none` clears a value, `--tag` replaces the tags, `--no-evening` |
| `drop <task-id>` | Deletes a task, if nobody changed it meanwhile |
| `link <task-id> <id…>` | Makes a task about these notes |
| `unlink <task-id> <id…>` | The task is no longer about them |

`add` takes `--when <day>`, `--evening`, `--due <day>`, `--every <1d|2w|1m|1y|+3d|mon,thu>`,
`--remind <HH:MM>`, `--notes <text>`, `--tag <name>` and `--note <id>`, which can be repeated: the task is about every note given
(a link per note, see Links in [`../ARCHITECTURE.md`](../ARCHITECTURE.md)); a `<day>` is `YYYY-MM-DD`,
`today` or `tomorrow`.

Links carry no `rev` (making or removing one changes neither end), so `add --note`, `link` and `unlink` need none, and
each is safe to repeat: a link already there stays, and one already gone is done.

## Coding agents

Agents drive the CLI through the [`tefnotes` skill](../skills/tefnotes/SKILL.md). They run it with `TEF_NOTES_AGENT=1`:
every note and task they write (`new`, `append`, `put`, `edit`, `attach`, `draw`, `import`, `add`, `set`, `done`) is then marked
`tainted`, so the in-app assistant treats it like web text and asks before writing once it has read it; `draw --replace`
marks the note before it swaps the scene. A tag description they write (`tag --about`, `tags --describe --write`) is sent
`describedBy: "agent"`, so the server and the auto-tagger don't take it for yours. Deletions, links, attachments and tag
renames carry no mark of their own. Every writing command goes through [`writes.ts`](writes.ts), which applies the mark;
`tefnotes.ts` never calls core's note, task or tag writers directly, and `test/marks.test.ts` checks both that and what each
command sends.

## Concurrency: the rev rules

- `cat` prints the note's `rev` on stderr. `put` and `rm` take it back and refuse if the note moved since. That
  refusal is the point: read the note again and redo the change; never retry with the newer `rev` without looking.
- `append` re-reads and retries, since adding at the end cannot clash; if a write's answer never came it reads the note
  again first and, when the text is already there, does not add it twice. `edit` merges an edit made meanwhile the way
  the web app does, and refuses on overlap. It works on a file in a folder of its own (owner-only), removed once the text
  is saved; any refusal, a second one after the merge included, keeps it and prints its path.
- Creates (`new`, `add`) carry an id made once: a create whose answer was lost is sent again under it and lands once, and
  a path taken meanwhile moves a new note aside under the same id. `done` on a repeating task makes the next round (its id is
  made from the task's) before it ticks, so running it again after a failure loses no round. `draw --replace` uploads the new
  scene under the next free name, moves the note's link to it, and only then removes the old files. `put` refuses an empty
  text.
- `grep` is the server's case-insensitive `LIKE`; Greek accents (tonos) must match. It lists the first 20 matches and
  says when there are more.
- Notes are yours: append or edit what you mean to, and do not reorganise unasked, least of all from an agent.

## Development

```sh
cd cli && bun run typecheck && bun test
```

## Security

There is no sign-in: anything that can reach the server can read, write and delete every note. Keep the server on a
private network, and never expose it to the public internet.
