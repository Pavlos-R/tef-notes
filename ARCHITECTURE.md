# Architecture

<!-- reviewed: 2026-12-08 -->

How TEF Notes fits together: the pieces, the note format, the write contract, tasks, links, and the server's jobs. For setup see
[README.md](README.md) and the module READMEs.

## The pieces

```
 Web app     ─┐                          ┌─ PocketBase (collections, rev hook, jobs, routes) ─ pb_data/
 CLI         ─┼─ reverse proxy ─ HTTP ───┤        also serves the web app and the extension
 Clipper     ─┤  (private network)       └─ agent sidecar (bun): /agent/chat, /agent/models, /agent/transcribe
 Companion   ─┘                                   /agent/talk, /agent/companion/* (the Android app's widgets)
                                                │
                                          Fish Audio ─┘ speech to text and the spoken voice, reached by the agent only
```

- `server/`: PocketBase with JS hooks (`pb_hooks/`) and migrations (`pb_migrations/`). It holds the data, enforces the
  write contract and runs the server-side jobs below. `server/agent/` is the chat agent, a separate bun process because
  PocketBase hooks cannot stream. Speech — dictation's transcripts and Talk's ears and voice — is Fish Audio's, reached
  from the agent with the `fish` key (`server/README.md`, "Voice input" and "Talk").
- `packages/core/`: dependency-free TypeScript shared by the web app, CLI, extension and agent, imported as
  `@/core/*`. It holds the note format, the merge, task logic, agent card shapes and the theme
  palettes, all pure; its one I/O is the fetch client under `src/client/` (the CLI's, the agent's), which nothing else in the
  core loads (`scripts/check-boundaries.ts`). `record-contracts.ts` holds transport-free record types, the typed failures (`Conflict`, `Gone`, `Refused`,
  `Unavailable`) and derived note columns; `record-protocol.ts` holds every collection's requests (notes, tasks, links, lenses, tags, attachments, chats) over an injected transport and
  maps PocketBase's answers to those failures (`outcomeOf`: a relation to a deleted record is `Gone`). The fetch client
  (`client/pocketbase.ts`) and the web's axios adapter (`web/src/services/records.ts`) share that protocol. The sync engine imports
  the contracts, not the HTTP client, and switches on those types, never on status codes: a `Refused` change is parked
  (`refused`) and shown to the owner instead of being retried. The server's hooks run in PocketBase's JS VM and import no TypeScript, so what they use of the core (the note
  format, the share text, links) and of the agent (the notes index, the provider table) is bundled for it, at image build
  and before the tests and the integration run: `server/pb_hooks/bundle/core.ts` → `lib/core.js` (generated, never
  committed). One copy of each rule.
- Clients own merging. The server stays thin: schema, rules, the `rev` contract and a few jobs.
- There is no sign-in; see [SECURITY.md](SECURITY.md).

## Note file format

A note is one markdown file, stored whole in the record's `text`. Its record is keyed by `path`
(`notes/YYYYMMDD-<slug>.md`; the filename is the note's stable id, and a note's path never changes). A client names a new
note's record itself (`recordId`), as it does a task's: a create whose reply was lost is found again by that id, and a note
deleted and made again at the same path is another record, never mistaken for the old one. The record
`agent/memory.md` is not a note: it is the chat agent's memory of you (who you are, how you keep notes), rewritten by
the agent without asking, under 6000 characters.

```markdown
---
title: Garage door codes
created: 2026-10-05
pinned: false
tags: [home]
---
Body in GitHub-flavored markdown: links, `- [ ]` checkboxes, bullets, tables, code, images.
```

- `title` is always present, and `created` whenever the note has a day: a new note is given its own, and a file without one in its frontmatter or its name (`YYYYMMDD-…`) gets none rather than the day it was edited. `pinned`, `archived` and `tags` appear only when set. Notes have no colour or place of their own: a note inherits its tile tint from its tags (`noteColor` in `packages/core/src/tags.ts`: the first coloured tag in order, with the active lens's tag winning when one is on; neutral when none has a colour), and only tasks have a place (`where`, below).
- `archived: true` puts a note away: out of the notes lists (the list's archive button shows them, `?archived=1`), the agent's
  notes index and a clip's choice of where to file, but still found by search, its links and the agent's tools
  (`list_notes "archived"`). Archiving unpins it (`archivePatch`, `packages/core/src/bulk.ts`).
- There is no `updated` field on purpose: both sides would touch it on every edit and the line merge would conflict every
  time. The server's own `updated` column tracks it.
- Tag colours are one of `yellow orange red pink purple blue teal green gray` (`COLORS`, `packages/core/src/notes.ts`), set on tag definitions (`tags.color`) and inherited by notes (`noteColor`, `packages/core/src/tags.ts`). Inside a note, tags can be dragged to reorder them and choose which coloured tag leads.
- A photo is a record in `attachments` (note id and name). The body shows it as
  `![caption](../attachments/<note-id>/<name>.jpg)`, downscaled by the client (max 1600 px, JPEG).
- A PDF is a record in the same collection, kept as it is (max 25 MB), named by the slug of its filename. The body links
  it as `[original name.pdf](../attachments/<note-id>/<name>.pdf)`. The editors draw that link as a file chip and open
  the PDF in a viewer (a pdf.js page).
- A code or text file (`.ts`, `.json`, `.md`, `.py`, a Dockerfile…: `packages/core/src/code-files.ts` decides by name,
  max 2 MB) is linked the same way, under the slug of its name with its own extension. The server takes it when its bytes
  sniff as text (`1795900000_code_files.js`); a binary under a code name is refused. The web editor draws it as a card of
  its first lines, coloured in the theme's colours (shiki, `web/src/lib/highlight.ts`), and opens the whole file in a viewer
  with Copy and Download. The agent's `read_attachment` reads it by numbered lines, tainting like a PDF.
- A drawing is an Excalidraw scene, `<name>.excalidraw` (JSON), stored with a `<name>.png` preview beside it. The body
  links only the scene, as a PDF is linked. The web app opens it in Excalidraw on a layer over the note, the assistant's
  dock beside it (a lazy chunk; a save replaces both files, a new drawing's first save links it into the note). The agent draws on the open canvas with the `draw` UI tool: its shapes land unsaved and
  undoable, and the owner's Save is what writes them, so the server never writes a scene (`packages/core/src/drawing.ts`).
  Each `draw` answers with a picture of the drawing after it, which the model looks at to fix what is off; a saved chat
  keeps no picture. A drawing's PNG is also a tile picture of its note, like a photo.
- The `title`, `day`, flag and `tags` columns are copies of the frontmatter, written by the client beside `text`. Edit the
  text; never set those columns alone (`noteColumns` in `packages/core/src/record-contracts.ts` builds them for every writer).
- `autotagged` and `tagged` belong to the server's auto-tagger and are never written by a client. The auto-tagger suggests nothing: every tag it judges likely enough (p >= 0.7, more for a tag you keep taking off) it adds
  itself, at most 3 of its own on a note, and a wrong one is removed by hand. `autotagged` holds every name it ever added to the note, which it never
  adds again, so a tag you removed by hand stays removed; the ones no longer on the note are what it learns from. `tagged` is
  `"<rev>:<hash of the tag definitions>:<hash of the title and text>"`, the state the note was last evaluated at: a new
  `rev` with the same title and text (a tag taken off, a pin) is re-stamped, never asked about again. The server's tag additions are ordinary `rev` bumps (the 3-way merge absorbs them); a
  verdict with nothing to add (`tagged` alone) changes neither `rev` nor `updated`, nor reaches realtime.
- `tainted` marks a note holding text the owner didn't write, set in the same write by whoever wrote it: the chat agent
  with web text in view, the CLI under `TEF_NOTES_AGENT=1`, the clip routes (a clip or a share is someone else's text,
  `server/pb_hooks/lib/records.js`), the web app when a link's Summary is put in (the local copy holds the mark until the write
  goes up, `packages/core/src/sync.ts`). Never cleared: `server/pb_hooks/tainted.pb.js` keeps it on every later save. A
  tainted note read back counts as reading the web, so that chat's next write asks first.
- `kind` says what the note is: `note`, the only kind today; a select that grows as kinds are added
  (`server/pb_migrations/1793300000_note_kind.js`). It is set when the note is made and never changes (`notes.pb.js`: a
  create without one is a `note`). It is the only test of what a note is: nothing reads a kind out of a path. Clients get it
  with every listing (`Listed`, `Remote` in `packages/core/src/record-contracts.ts`, `NoteLine` in `packages/core/src/client/pocketbase.ts`; `noteKindOf`). The removed screenshot
  captures' `capture` is still in old data and reads as `note`.
- A `- [ ]` box in a note is only a box, ticked in the note's editor. Tasks are
  records (below), never lines in a note.

## Tasks

Things-style to-dos, records of their own (`tasks`; schema in
`server/pb_migrations/1792900000_todo.js`, shape in code in `packages/core/src/todo.ts`).

- `tasks`: `title`, `notes`, `checklist` (`[{id, text, done}]`, ids unique within the task), `when`, `evening`,
  `due`, `every`, `remind`, `done`, `order`, `tags`, `where` (its place, `packages/core/src/places.ts` `Place`: name, address, lat/lng, place_id, or null; picked over OpenStreetMap through the agent, or typed by name; shown with its map, Directions and Open in Maps; one value
  in a merge). The notes a task is about are links (below), not a field.
  Unset text is `""`.
- Tags (`server/pb_migrations/1793500000_task_tags.js`): `tags` is the one copy of a task's tag names (a task has no
  frontmatter), an ordinary `rev` write; two edits merge as a set (`mergeRecord`). The server never tags a saved task: the
  new-task forms (`web/src/components/quick-add.tsx`) ask the guess route as the title and notes are typed
  (`tagGuesser` in `packages/core/src/tags.ts`, 0.8 s debounce) and put its answer on the draft; a tag taken off there is
  not guessed again. What the form holds on save is the task's.
- Values: days are `YYYY-MM-DD`, and there is no "today" value: a past `when` is Today. `evening` (This Evening) only goes
  with `when`. `remind` is `HH:MM` on the `when` day. `every` is `Nd Nw Nm Ny` fixed (next from
  the scheduled day, skipping to after today), `+Nd` and so on from the day it was done, or `mon,thu` weekdays. A
  monthly or yearly repeat keeps the day of the month it was set for: a short month clamps one round to its last day and
  the `every` of that round carries the anchor (`1m@30`, `1y@29`; `everyOn` in `packages/core/src/dates.ts`), so the next
  counts from it (Jan 30, Feb 28, Mar 30). An anchor stays only while the task sits on that clamped day (`everyAt`, in
  `normalizeTask`); move the task and its new day is the anchor. The `every` pattern in
  `server/pb_migrations/1795600000_every_anchor.js` allows `@29` to `@31` on `m` and `y` only.
- `tainted`, as on notes: set by the chat agent with web text in view, the CLI under `TEF_NOTES_AGENT=1`, and the clip
  routes' new task or append; never cleared (`taskOf` drops it from a read, and `tainted.pb.js` keeps it on every save).
- A client names a new record itself (`recordId`, 15 characters of `[a-z0-9]`), so a record made
  offline already has its id. A create whose id is taken is a `Conflict` (the same upload landed before).
- Deleting a note deletes its attachments
  (`server/pb_hooks/notes.pb.js`) and its links (cascade); no task changes.
- Ticking a repeating task marks it done without `every` and makes its next round a new record (`complete`), linked to
  what the done one was linked to (`linksForNextRound` in `packages/core/src/record-links.ts`).
- Transport: `packages/core/src/record-protocol.ts` `revCollection`, bound by `packages/core/src/client/pocketbase.ts` (`tasks`: `revs`, `list`, `get`, `getMany`, `create`,
  `update`, `remove`).

## Lenses

A lens (`packages/core/src/lens.ts`) is a name and a set of tags: a global filter. While one is on, a note or task is shown
only if it carries any of its tags (`inLens`, tonos and case ignored) in every list, count, search and tag view, and a note
or task made meanwhile gets the lens's first tag (`inheritTags`; for a clip, from any client, the server adds it: `lib/clip.js`
`savedTags`). A record opened by its address stays reachable whatever the
lens says; only lists are narrowed.

- The definitions are the `lenses` collection (`server/pb_migrations/1793600000_lenses.js`: `name`, unique ignoring case, and
  `tags` as JSON), so every device has the same ones. Like the `tags` definitions it has open rules and no `rev`: a lens is
  edited whole and the last save wins. Calls: `packages/core/src/record-protocol.ts` `lenses`.
- Which lens is on is a preference every device shares (`packages/core/src/prefs.ts` `lens`), and none is the unfiltered app. A lens deleted elsewhere is none (`activeLens`).
  The web switcher is at the bottom of the rail; on a phone it is on Home, and the lens filters every tab.
- The assistant is told: the web app sends the lens as the request context's `filter` (`lens: Work (tags: work, clients)`,
  `contextFilter`), and the agent's instructions say to scope what it lists, counts and summarises to those tags unless asked
  otherwise (`server/agent/src/systemPrompt.ts`). The scoping is the model's, not a server filter.

## Links

One `links` record per relation between two records, `from` → `to` with a `role` (schema:
`server/pb_migrations/1793300001_links.js`; shape in code: `packages/core/src/record-links.ts`; calls:
`packages/core/src/record-protocol.ts` `links`). It replaced the single `tasks.note`: a task about several notes, what links to a
note (its backlinks), a task made from a clipped picture (about the new note holding it).

- Ends are typed relations, one column per kind of record on each side: `fromNote` `fromTask`, `toNote` `toTask` (the
  collection also has `fromShot` and `toShot`, from the removed screenshot captures: never set, refused by the hook). Exactly
  one of each side is set, and a record is never linked to itself (`server/pb_hooks/links.pb.js`,
  on every save). Typed rather than a free `(type, id)` pair so that PocketBase checks an end exists, deletes the link when
  either end is deleted (`cascadeDelete`) and can expand them.
- `role`: `about` (from is about to: a task about a note, a task made from a clipped picture) or `source` (from was made
  from to: a note or task made from another note). One link per (from, to, role): a unique index over every end column and the role
  (empty relations are stored as `""`).
- A link is never edited, only made or deleted (no update rule), and carries no `rev`: it holds nothing to merge, and making
  or removing one changes neither end, so neither end's `rev` moves. Both calls are idempotent: a create whose id, or whose
  (from, to, role), the server has already is the link meant (`links.add` returns the server's copy); a delete of one gone
  is done. A client names a new link itself (`recordId`), and syncs links as a set of ids: an id never changes what it
  points at.
- A client that predates links may still send a task's `note`: PocketBase ignores a body field the collection does not
  have, so the write lands without it.

## Profiles

One server holds several profiles (`profiles`, `server/pb_migrations/1796100000_profiles.js`): notes, tasks, links, lenses,
tags, chats and push subscriptions carry a `profile`, and the preferences record of a profile is keyed by its id. A request
names its profile with the `X-Tef-Profile` header (`packages/core/src/profiles.ts`); without one it is `owner`'s, the
profile every record had before, so a client that sends none goes on as it was. The API rules scope by the header; a
create takes its profile from the request and an update never moves a record (`server/pb_hooks/profiles.pb.js`). The
hooks bypass the rules, so each scopes by hand (`lib/profiles.js` `of`; the crons loop `all`). A note's path stays unique
across the server, since its photos are keyed by it (`lib/photos.js`); only `agent/…` repeats, once per profile. A name
is one profile's, whatever its case. The CLI, the clipper and the Android companion send no header: they act as the owner's
profile.

- The owner's profile manages the others (`lib/profiles.js` `managed`): `POST /api/tefnotes/profiles/{id}/reset` takes a
  forgotten PIN off, and `…/delete` erases a profile in one transaction: its records in every scoped collection, its notes'
  photos, its preferences, then the profile (`erase`; chat files and screenshots go by cascade; link previews, clip saves
  and `push_sent` stay). Both refuse a request that doesn't act as the owner, and while the owner has a PIN they need it;
  the managed profile's own PIN is never asked, so a forgotten one can't block either. The owner can't be deleted.
- Agent: every route reads the header (`?profile=` on Talk's socket) and works on a `Server` with that `profile`, only for
  a profile that exists (`server/agent/src/profile-scope.ts`: an id it doesn't know reads the profiles again, then is
  answered 404, so a made-up one leaves nothing behind); the semantic index is one per profile (`semantic-<id>.sqlite`,
  the owner's `semantic.sqlite`), and reminders and indexing run for each, one profile's failure leaving the others'.
  The 10-minute indexing pass's listing is how a deleted profile is let go: the scope stops serving it (`sync`), its index
  and file go (`semantic.ts` `forgetIndexesExcept`) and its reminder state with them (`reminders.ts` `trackProfiles`).
- Push: an endpoint is one browser's, so it belongs to one profile, the last that handed it over: a create under one
  drops every other profile's record of it (`lib/profiles.js` `takeEndpoint`), and the browser remembers whose it is
  (`packages/core/src/push.ts` `PUSH_OWNER`). A device's reminders follow the profile it is on: a page opened on another
  hands it over again (`web/src/hooks/push.ts` `useKeepReminders`), and the service worker renews it under the same one.
  Logging out lets the server forget the device and the browser forget whose it was (`releaseReminders`), keeping the
  subscription for the next profile opened there; the worker hands a renewed one to no one meanwhile, so a device nobody
  is on gets no one's reminders. Locking keeps them.
- Web: `web/src/lib/profile.ts` holds the profile the page is on (localStorage), sends it on every request, and keeps
  each profile's local copy (and the lock and channel its tabs share), query cache, preferences and dock under its own
  names (`own`). Switching reloads the page, and every other tab with it (`lib/profile-leave.ts`). `components/profile-gate.tsx` mounts the app only once a profile is chosen and, when it
  is locked, its PIN was given in this tab (sessionStorage); a page that has shown the app counts as chosen until it
  reloads, so adding a profile never sends it to the picker. Nothing of a locked profile is read before its PIN: the
  preferences and the look mount with the app (`root.tsx` `Look`), the gate paints the stored look itself, and a fresh list
  that turns the gate away from the app after it mounted reloads the page. The list is read when the page starts and on
  every change the realtime feed reports (`services/profiles.ts` `refreshProfiles`), reaches the other tabs, and logs a page
  out of a profile deleted elsewhere; each fresh list sweeps this browser's data of profiles it no longer holds
  (`lib/profile-sweep.ts`: names matched by `own`'s shape, never the owner's or the page's own, only from a list that has
  the owner). The profile has one face at each width: the phone's page header, the narrow app bar from `md`, the rail's
  foot from `lg` (`components/profile-menu.tsx`: switch, lock, log out to the picker, manage; the only place to switch or
  lock), shown once there is another profile or a PIN. Locking reloads every tab of the profile to the pad. Settings →
  Profiles changes this profile's face, name and PIN (entered twice), adds one, and on the owner's page takes another's
  PIN off or deletes it (its name typed, the owner's PIN while it has one). A profile's face is its picture (a 256 px
  JPEG data URL in the record, cut and shrunk in the browser by `lib/picture.ts` `face`) or its initials in a note colour,
  one it picked or one its id picks (`color: ""`, "Automatic"). Switching, locking or logging out drops a curtain with
  the face it goes to (`profile-gate.tsx` `Curtain`) before the page reloads. The server update and Fish Audio's spending
  show on the owner's profile only.
- The PIN is an app lock (SECURITY.md): `POST /api/tefnotes/profiles/{id}/unlock` checks it, and so does a change to
  a locked profile (`current`), and the owner's for reset and delete; nothing else asks for it. Five wrong ones in a row
  make the next wait, 30 s doubling to 15 min (in memory), and the refusal says how long.

## The write contract

Every write to a note or task carries the `rev` it was based on, and so does one to the preferences record (`prefs`, whose `data`
holds every setting: a device that is refused re-reads and puts the paths it changed over the newer record, `packages/core/src/prefs-sync.ts`;
the agent writes it the same way). Links are outside it (above).

- `server/pb_hooks/rev.pb.js` (logic in `lib/rev.js`) is a compare-and-swap: a write whose `rev` is not the record's
  current one is refused, and a successful write bumps it.
- A write is never sent twice by the transport (`packages/core/src/client/http.ts`: only a GET or DELETE is retried), since a reply lost
  after the server acted would make it act twice. What must survive a lost reply is idempotent by construction: every create
  carries an id its client made (notes, tasks, links, lenses, tags, a push claim, a companion's task, a clip save: the clip
  routes record each save under its `id` in `clip_saves` and answer a repeat as the first), and a create sent again that finds
  its own id taken reads that record back (`createdUnder`); an edit that adds (an append) whose answer was lost is checked
  against the note before it is made again (`landed`), never redone on top of itself.
- A client that is refused re-reads and merges, then retries with the new `rev`. Notes use a line-level 3-way merge
  against the version the client last had (`packages/core/src/notes.ts`; it refuses on overlap). Tasks merge
  field by field (`mergeRecord` in `packages/core/src/todo.ts`): each side's changes are kept, a checklist is merged by
  item id, and a field both sides changed goes to the side doing the merging, there being one user. A task's tags merge as a set (an addition on either side is
  kept, a removal on either side goes). A task's exclusion (`evening` needs `when`) is mended after a merge (`normalizeTask`).
- The server's own writers follow the same rule. The hooks' (auto-tagger, clip, tag rename) fire no request hook, so
  each goes through one helper, `server/pb_hooks/lib/records.js` `casWrite`: re-read inside a transaction, drop the write
  if `rev` moved, copy a note's columns out of its text, bump `rev`. The agent writes over HTTP like any client.

## The chat agent

`server/agent/` is a bun sidecar, loopback-only like PocketBase; the reverse proxy maps `/agent` on your origin to it.

- `POST /agent/chat` streams an [AI SDK](https://ai-sdk.dev) UI message stream (`useChat` with `DefaultChatTransport` on
  the clients). `GET /agent/models` lists the provider's models and says whether the server holds a key (`available`).
- The prompt, the notes context, the memory, the owner's rules and the model's timeout are in `src/turn.ts`, one turn of the
  agent that the chat (`src/agent.ts`, which also saves the chat) and Talk share. Its tools work on PocketBase through
  the same `rev` compare-and-swap. `src/application/notes.ts` and `todo.ts` own persistence, revision retries, merges,
  links and recurrence, returning domain records/text. The tool modules (`src/notes.ts`, `todoTools.ts`, …) expose them as tools
  and add the assistant's cards. Companion routes, direct search and index warming use the
  application services directly. Import boundaries are checked by `scripts/check-boundaries.ts` in CI.
- `search_notes` finds a note by its words and by meaning (`src/semantic.ts`): a small multilingual embedding model
  (bekko-embedding-v1-a8m, MIT) runs in the agent on the CPU, so a Greek question finds an English note; no key, nothing
  leaves the host. Each note is cut into chunks and embedded when its text changes; the vectors and the model live in the
  agent's `agent_data` volume (derived: deleting it costs one re-embed). The two rankings are fused by reciprocal rank.
  A note's PDFs are embedded with it (first 50 pages; a scanned page as OCR read it, below). A match inside a PDF returns
  only its name, never its text: reading it is `read_attachment`, which taints like the web.
- A scanned PDF page (one with under 50 characters of its own) is read by OCR (`src/ocr.ts`): Tesseract, in the
  languages of `TEF_NOTES_OCR`, run by a child process per PDF (`src/ocr-run.ts`, which draws the page at 200 dpi) so a
  chat is never held up. Every minute the agent queues the scans of PDFs attached since (`src/pdfs.ts` `readScans`, the
  first 50 pages of each); `read_attachment` has the pages it was asked for read ahead of that queue and waits for them.
  What was read lives in `ocr.sqlite` in `agent_data` (derived; a deleted PDF's text goes with it; other languages read
  everything again). The page's line tells the model the text is OCR's, and when it read poorly. Setup and limits:
  `server/README.md`, "Scanned PDFs".
- Each write belongs to an action (create, change or delete tasks; create, edit or delete notes; files; tags and lenses;
  note actions; memory: `packages/core/src/actions.ts`), and the owner's rule for it in Settings decides: Ask first (a confirm card, AI SDK
  tool approval), Just do it (no card unless the turn is tainted), or Never (withdrawn from the model, a call refused). The
  agent reads the rules from the preferences for every turn, never from the request. Defaults: every write asks but memory. The chat draws
  notes and tasks as cards: every write's result carries its `card`, and `show_items` is how the agent puts
  what it found in front of you. Card shapes (`NoteCard`, `TaskCard`) and builders are in
  `packages/core/src/agent.ts`.
- Tool policy lives beside each tool-definition module in typed tables (`src/tool-policy.ts`): approval and validation,
  result provenance, availability after taint, the Exa requirement, whether Talk is offered it and which note action
  runs are (and the run's scope). A module is its tools and their policies (`toolModule`), and `src/tools.ts` registers
  the modules once; the agent derives
  approvals from them and supplies policy lookup to the pure guard and loop utilities.
- Web-taint guard: once a chat has read the web (a search result, a fetched page, or a note marked `tainted`), the
  next write asks first even with cards off, and what it writes is marked `tainted`. See `src/guard.ts`. The owner can turn
  the asking off in Settings (prefs `agent.webGuard`, `src/turn.ts` `guarded`): their rules then hold as set, while the
  `tainted` mark and the withdrawal of memory, `save_note_action` and the selection tools stay. A tag's description counts
  as read from the web unless `describedBy` says the owner wrote it (the auto-tagger's and the agent's were written by a
  model): `list_tags` marks those `unverified` and reading one taints the turn (policy `result: "marked"`).
- Note actions (`packages/core/src/note-actions.ts`): a button on a note runs a prompt the owner saved, as a chat of its own
  whose requests carry `action` (which action, on which note). The agent reads the action from the preferences and narrows
  the turn to it (`src/note-action.ts`): only the tools its result needs (rewrite this note, add a task, or read and
  answer), a write to another note refused, a new task refused unless linked to the note. The write itself is the chat's:
  the same card, rule and taint check. The agent saves an action itself only through `save_note_action`
  (`src/noteActionTools.ts`), which a tainted turn is never offered: a saved prompt runs later with write tools.
- Always-on assistant: a client that stays with you (the web's docked panel, its Ask tab on a phone) sends the page it is on as
  `context` with each message (`packages/core/src/assistant.ts`). The agent reads it as the last part of the newest message's
  `<context>` (never the instructions), resolves "this note" from it, and gets UI tools (`open_note`, `open_task`,
  `go_view`) that the client does itself: no server `execute`, no confirm card, answered through `addToolOutput`.
- A chat is a record in `chats`: a client creates it empty, and from then on the agent is its one writer: it holds the
  history (a client sends only its newest message, or the reply with its answers to a card or a UI tool:
  `server/agent/src/history.ts`), runs one turn per chat at a time (a Talk conversation holds its chat throughout), and writes
  `messages`, `title` and `model` as the reply streams and when it ends, each save in order under the `rev` compare-and-swap
  (`server/agent/src/chats.ts`, `1795700000_chats_rev.js`). A final save that fails ends the reply's stream with the error.
  A file the owner attaches is stored as a `chat_files` record under the chat (`1795700001_chat_files.js`) and the message
  points at it; older chats keep theirs inline as data URLs. `packages/core/src/chat-history.ts` owns the persistence envelope: `historyVersion`
  is additive, missing/zero versions read as legacy, and newer unsupported versions fail without replacing history.
  Historical tool inputs and outputs remain intact for display and export. Schema repair and prompt trimming operate
  on an execution copy; taint is classified before repair, and both streaming and final saves retain the historical parts.
- Providers: one model provider per server, `TEF_NOTES_PROVIDER` (DeepSeek by default; `server/agent/src/models.ts`, with
  `server/agent/src/providers.ts` the table both it and the hooks' plain-HTTP caller, `server/pb_hooks/lib/llm.js`, read); `exa` powers web search. Without the provider's key a chat is refused; without
  `exa` the web tools are left out of the prompt.
- Places (`src/places.ts`, `src/placeTools.ts`): `GET /agent/places/suggest`, `place` and `map` are a task's place search
  over OpenStreetMap's free services, no key: Photon for suggestions (each a whole place) and the assistant's `find_place`
  (taints the chat like the web, a business names itself), Nominatim for a place by its OSM id, and OSM's tiles composed
  into an SVG in the owner's theme (tiles cached in memory). Their policies ask for an identifying User-Agent, light use
  and the credit shown. `set_place` writes a task's `where` from the details by `place_id`, or
  a name alone.
- Voice input (`src/transcribe.ts`): `POST /agent/transcribe` takes a clip as raw mono 16 kHz float32 samples, wraps it in
  a WAV and has Fish Audio write it down (`src/fish.ts`). Nothing is stored. Contract: `packages/core/src/voice.ts`;
  without the `fish` key the route answers 404.
- Talk (`src/talk.ts`, `src/talkAgent.ts`, `src/fish.ts`): one WebSocket at `/agent/talk`. Fish's realtime ear decides what
  each turn is (the owner's, a backchannel over the voice, or noise) and Fish's streaming voice speaks the reply, while the
  turn itself is the chat's own (`src/turn.ts`, the runner both share) — the same cards, actions rules and taint checks, read
  every turn; a card's tap and the app's answer to its own tools come up the socket. Billing is the voice's bytes and the
  ear's seconds, never the whole context again per turn; a conversation ends after a few idle minutes or an hour in all
  (`TALK_LIMITS`). Contract: `packages/core/src/talk.ts`.

## Server jobs and routes

All custom routes live under `/api/tefnotes/` (PocketBase serves its own API beside them). Hooks run in their own
JS VM: a handler sees none of its file's top-level scope, so shared code is `require`d from `server/pb_hooks/lib/`.

| Route | Hook | Does |
|---|---|---|
| `POST /api/tefnotes/clip/suggest` | `clip.pb.js` | JEV ranks up to 4 notes and open tasks a page or picture fits; writes nothing |
| `POST /api/tefnotes/clip/tags` | `clip.pb.js` | JEV scores every defined tag for a page and preselects the likely ones; writes nothing |
| `POST /api/tefnotes/clip` | `clip.pb.js` | Saves the clip to the chosen target; no JEV |
| `GET /api/tefnotes/clip/image` | `clip.pb.js` | Fetches a public picture for the extension, through the link-preview guard |
| `POST /api/tefnotes/tags/guess` | `autotag.pb.js` | JEV's tags for a task being typed (`{title, notes}` → `{tags}`); writes nothing |
| `POST /api/tefnotes/tags/describe` | `tags.pb.js` | The model drafts a tag's description; returned, never saved (the hourly job below saves its own) |
| `GET /api/tefnotes/link-preview?url=` | `link-preview.pb.js` | Page title, description and picture for link cards; cached in `link_previews` |
| `POST /agent/chat`, `GET /agent/models`, `GET /agent/search` | `server/agent/` | The chat agent and its search by meaning (a separate process) |
| `GET /agent/companion/hello`, `tasks`, `notes`; `POST /agent/companion/tasks`, `tasks/:id/done`, `lens` | `server/agent/src/companion.ts` | What the native companion (`android/`) draws and its three writes (a new task, a tick, the lens on): feeds ready to draw, in the owner's colours and under the lens on. Contract: `packages/core/src/companion.ts` |

**Auto-tagger** (`autotag.pb.js`, `lib/autotag.js`). A cron that runs every minute asks JEV about notes whose title,
text or tag definitions changed since they were last evaluated, looking at up to 3 of a note's photos (`lib/images.js`).
It learns from what you did: each tag's question names a few notes you filed under it by hand and a few you took it off,
and a tag needs p >= 0.7 to be added, up to 0.92 as you take it off more of what it was given (`cutOf`). A note carries
at most 3 of its tags. Each one is written into the note's frontmatter as a `rev`-bumping compare-and-swap (re-read in
a transaction, dropped if `rev` moved); nothing is only suggested. A new or renamed tag, or a description you edit,
re-evaluates every note, up to 50 a minute; a description the server wrote does not. The clipper's preselection and a
new task's guess use the same questions and cuts. Tasks are tagged only while typed (the guess route, Tasks above). Without a `typesafe` key it tags nothing.

**Clip flow** (`clip.pb.js`, `lib/clip.js`). Two steps. `suggest` takes the page's URL, title and text, or pictures and PDFs (up to 10; JEV sees the first picture and the PDFs' names), and
your optional note as context, and returns up to 4 candidates, each `{kind: "note" | "task", ...}`, plus the page's own
one-line description. `clip` then takes a `target`: `{kind: "note", path}` (appended to the note), `{kind: "task", id}`
(added to the task's `notes`; a picture only as an image line to its address and a PDF by its name, a task having no attachments),
`{kind: "new"}` or `{kind: "newtask"}` (a new task with the clip's text as its `notes`; its files then go into a new note
of the whole clip, which the task is `about`, all in one transaction). A screenshot is no feature of its own: it is a
picture clip like any other. Each picture is stored as an attachment and embedded as any photo is, each PDF attached and linked as the web app attaches one. Your own note is
written up by the model, which tidies and adds nothing. Only when you ticked "Add a summary" (`summary: true`, off by
default, remembered by each client) does the model add a short summary under the link or picture, from the page's text
(fetched through the link-preview guard for a link that came with none; a picture's only from the words it came with).
The answer's `summary` is `"added"`, `"skipped"` or `"failed"`, and the clip is saved in every case. The note edit is
re-read and `rev`-bumped in one transaction; a picture's attachment is removed again if that fails. Shapes are in `packages/core/src/clip.ts`. Without a
`typesafe` key `suggest` returns nothing (`pick: "new"`); without the model provider's key a note goes in as typed.

**Link previews** (`link-preview.pb.js`, `lib/link-preview.js`). Link cards are bare-URL paragraphs only: the markdown
never changes. The route fetches arbitrary URLs from a host on your private network, so it is an SSRF risk, and the guard
is strict: every hop (redirects are followed by hand) must pass the public-address check, and the address it checked
is pinned for the connection. The image installs `curl` for this. Never switch it to PocketBase's `$http.send`, which
follows redirects unseen, or loosen the check.

**Tag descriptions** (`tags.pb.js`, `lib/tags.js`). `{tag}` or `{all: true}`; the model writes a description (up to 400
characters, the auto-tagger's hint) from up to 12 notes you filed under the tag by hand, spread over its history (any that
carry it when there are none), and the titles of notes you took it off. Clients save it with the tag. An hourly job
(`tags.pb.js`) writes one itself only for a tag with no description or one it wrote itself (`tags.describedBy`: `owner`, `auto`
the job's, or `agent`, one a request marked an outside agent's, as the CLI does under `TEF_NOTES_AGENT=1`; the server
decides it on every save, a request can't claim `owner` or `auto`, and only `owner` is trusted): first at 3 hand-tagged notes, then each time they double, at least 10 more (`tags.described`).
It re-reads the tag where it saves, and drops its answer when the tag was renamed or described meanwhile. It never draws on the
auto-tagger's own tags: a description drawn from them described its mistakes, and spread them.

**Where AI is allowed to write.** JEV only decides (tags, suggestions). The writing model (the server's provider) only tidies your own note on a clip,
writes a summary when you asked, and drafts a tag description when you asked (returned, not saved) or for a tag whose description you didn't write, as you tag more notes with it (saved). Only the chat agent
writes text of its own, and only with your confirmation.

## Web app

`web/` is built by the server image into `pb_public`, so the web app and the API share an origin (no CORS, one URL to
configure). It uses shadcn, TanStack Query and axios services (`web/src/services/`), with errors mapped to the core's
`Conflict`. The web sync controller (`web/src/lib/sync-controller.ts`) owns its mutable status and timers over an injected
store and transport; a round that fails is tried again after 5 s, doubling to at most 5 minutes, and Settings lists the
changes the server refused, to send again or let go. One tab of the app runs it, with the realtime feed and the writes to
IndexedDB; the others mirror that tab's copy and hand it their changes (`web/src/lib/tab-sync.ts`, a Web Lock and a
BroadcastChannel). An edit goes up by a push alone; what other devices change comes record by record from the realtime feed,
rev-checked as a pull of that record would be (`packages/core/src/sync.ts` `takeHeard`), and a full pull is only for a gap in
the feed. The root frame's `hooks/live.ts` owns realtime and browser lifecycle subscriptions; `lib/local-records.ts`
owns the notes/tasks/links query projections, shared by feature edits and sync redraws; `lib/records.ts` is the one writer of
the local copy (changes handed to the controller's `apply`) and owns an open note's unsaved typing (web/README.md, Offline). On a phone it is the installed PWA, in its own layout below `md`.

Colours live in one place, `packages/core/src/theme.ts` (`THEMES`: sixteen themes, nine dark and seven light, each a palette,
tints and note colours, and `ACCENTS`). The web app, the site and the extension get the
default theme as `--tf-*` CSS variables from one Vite plugin, `packages/core/vite.ts`. The web app lets the
user pick a theme and an accent (it re-sets the variables at runtime); the site and the extension show the
default. The brand mark is `packages/core/src/brand.ts`, generated from `assets/mark.svg` by `assets/icons.ts`,
and every client draws that path.

## Deploys

One `docker compose up -d --build` from `server/` deploys everything:

- The image builds `web/` into `pb_public` and `extension/` into a signed `pb_public/extension/` once its signing key
  exists, then adds PocketBase. The agent sidecar has its own image (same repo-root build context, its own allowlist).
- Hooks and migrations are baked into the image, never bind-mounted. PocketBase restarts on a hook change and applies
  every pending migration, so a mounted checkout would deploy whatever was saved, unreviewed, to your only copy of the
  data. They reach the server with `up --build` only.
- A schema change is a new file in `pb_migrations/`, never an edit to an applied one.
- Provider keys are bind-mounted read-only and re-read on every use; a new key needs no restart.

Per-module setup and verification: [server/README.md](server/README.md).
