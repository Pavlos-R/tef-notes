<p align="center">
  <img src="docs/assets/mark.svg" width="64" height="64" alt="">
</p>

<h1 align="center">TEF Notes</h1>

<!-- reviewed: 2026-12-09 -->

<p align="center">
  <strong>Your notes and tasks. On your own server.</strong><br>
  Write in Markdown, link tasks to your notes, and work with an optional assistant that asks before it writes.
</p>

<p align="center">
  <a href="#get-started">Get started</a> ·
  <a href="#demo">Watch the demo</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-ffa070?style=flat-square" alt="License: AGPL-3.0"></a>
  <a href="web/README.md"><img src="https://img.shields.io/badge/client-Web-403d52?style=flat-square" alt="Web client"></a>
  <a href="web/README.md#offline"><img src="https://img.shields.io/badge/client-Phone%20(PWA)-403d52?style=flat-square" alt="Phone client: the installed web app"></a>
</p>

![TEF Notes web app beside an illustration of its phone interface, with sample notes and tasks](docs/assets/overview.png)

*The web app and an illustrated phone screen, using sample content. Rosé Pine theme, orange accent.*

## Notes and tasks, together

### Capture what you want to keep

Write Markdown notes with checkboxes, tables and code. Add photos, PDFs, code files (shown highlighted) and Excalidraw drawings. Save pages and
pictures with the Chrome clipper, and open articles in a distraction-free Reader view. Or say it: a mic wherever you type
turns speech into text through Fish Audio, with your own key; the server keeps no recording.

### Keep tasks close to their context

Work through Inbox, Today, This Evening, Upcoming and Logbook. Add checklists, deadlines, reminders and repeating
tasks. Give a task a place, with its map and directions. Link a task to the notes it belongs with, and find those
tasks again from the note.

### Ask an assistant that knows what is open

Search and discuss your notes, or ask the assistant to add a task or edit a note. Chats have a dedicated full-screen
page as well as the assistant dock, which stays beside whatever is open; titles are generated for you, can be
regenerated from a chat's context menu, and Talk titles itself when a conversation ends. On desktop, Settings → Hotkeys
lists the keyboard shortcuts. Select words in a note to ask about them, or have them rewritten in place as an edit you
can undo. Buttons on a note run prompts you saved, with no chat to open: Tidy and Make a task come with the app, you
write the rest, and you choose which sit in the note's header. Talk is the same assistant as a spoken conversation. Ask
for a diagram and it draws it on the open
Excalidraw canvas, checks its own work and leaves it for you to keep. It sees the page you are on and shows changes for approval
before saving by default. Choose your model provider, including a local model through
Ollama. Scanned PDFs are read on your server too, so the assistant can read them and search can find their notes.
Auto-tagging and web search are optional too.

### Keep control of your data

Run the server yourself. The web app, installed on your phone from Chrome, keeps an offline copy and merges edits when it
reconnects. Export notes and their attachments as files with the CLI. When a release is out, Settings offers it, and with the opt-in updater one tap pulls it, snapshots `pb_data` and restarts
the server. Notes and tasks remain usable without configuring an AI provider. Share one server with your household:
each profile has its own notes, tasks, lenses, chats and settings, and a PIN if it wants one.

### Focus with lenses

A lens filters **notes and tasks together**. Give each one a name and choose the tags it includes or hides:

| Lens | What you see |
|---|---|
| Work | Notes and tasks tagged `work` |
| Life | Notes and tasks tagged `home` or `travel` |

Switch the lens to change your focus. A new note or task inherits the lens’s first tag, and the assistant keeps to the
lens too, with a memory of its own for each one.

## Demo

![60-second TEF Notes demo: notes with photos and PDFs, the assistant, task creation from Home and lenses](docs/demo.gif)

*A one-minute tour with sample data. The assistant interaction uses the real agent.*

There is also [a short film](https://spyrosbazios.github.io/tef-notes/) of the app at the top of the site, drawn in
code and re-cut with each release.

## Get started

> [!IMPORTANT]
> **TEF Notes is a personal app for a private network. There is no sign-in.** Anyone who can reach the server can
> read, edit and delete its data. Keep its ports on loopback, use a private-network reverse proxy for your devices,
> and never expose it to the public internet. Profiles keep a household's notes apart, not private: a PIN locks the
> app, not the data. Read the [security model](SECURITY.md) before deploying.

You need Docker with Compose. `docker compose up -d` pulls the published images (the server with the web app, and the
agent) for amd64 and arm64; building from source, which is also how the
signed clipper is made, is in the [server setup](server/README.md). Want an AI agent to do the install for you? Give it the [self-host skill](skills/self-host/SKILL.md).

```sh
git clone https://github.com/spyrosbazios/tef-notes.git
cd tef-notes/server
cp .env.example .env
mkdir -p keys/typesafe keys/deepseek keys/exa keys/push
# Edit .env: set TEF_NOTES_URL to your private origin and choose TZ.
docker compose up -d
```

On the server machine, open [localhost:8097](http://localhost:8097). To use the app from your phone or another
computer, configure the private reverse proxy described in the [server setup](server/README.md#security-model-read-first).
Both `/api` and `/agent` must reach the same private origin, and it must be HTTPS for a phone to install the app
(Tailscale Serve gives you one). AI keys are optional; add them when you want those features. Task reminders on the phone
need a push key and your `TZ`: [Push reminders](server/README.md#push-reminders).

### Use it where you are

| Client | How to get it |
|---|---|
| **Web** | Included in the server build; open your server’s URL on a laptop. [Web guide](web/README.md) |
| **Phone** | Open your server’s HTTPS address in Chrome on Android and choose **Install app**. It works offline, is in the Share sheet of other apps and sends task reminders as notifications. [Web guide](web/README.md#offline) |
| **Android companion** | Optional, beside the installed app: home-screen widgets for tasks and notes with lens switching and a shortcut to the assistant, Save to TEF Notes in the share sheet and over selected text, a New task tile. Install the APK from the [releases](https://github.com/spyrosbazios/tef-notes/releases). [Companion guide](android/README.md) |
| **Chrome clipper** | Build and sign it with the server, then install from its private HTTPS origin. [Clipper guide](extension/README.md) |
| **CLI** | Run `tefnotes` with Bun to read, edit and export notes and tasks. [CLI guide](cli/README.md) |
| **Coding agents** | Claude Code, Codex and others drive the CLI through the `tefnotes` skill. [Skill](skills/tefnotes/SKILL.md) |

The UI is in English. Notes can be in any language.

## AI providers

All AI features are optional. The assistant runs on your server and uses the model provider you configure; the
clients hold no model keys. You can choose DeepSeek, Anthropic, OpenAI, Gemini, Grok, Qwen, Z.ai or Ollama.

Voice input and Talk use a Fish Audio key of their own.

See [AI providers and configuration](docs/ai-providers.md) for models, key files, auto-tagging and web search.
Content sent to a configured provider leaves your server. Leave its key out to keep that feature off.

## Backups

Back up `server/pb_data/`: it holds the database and attachments. TEF Notes does not provide automatic backups.
Use PocketBase’s backup API, or stop the containers before copying the directory. Test a restore before relying on
it. See the [backup guide](server/README.md#backups).

## Documentation

| Start here | What it covers |
|---|---|
| [Server setup](server/README.md) | Installation, private proxy, configuration, voice input, scanned PDFs, upgrades and backups |
| [Security](SECURITY.md) | Network access, AI data handling and vulnerability reports |
| [AI providers](docs/ai-providers.md) | Optional models and keys, auto-tagging and web search |
| [Chat agent](server/agent/README.md) | Assistant context, approval cards, widgets and external harnesses |
| [Architecture](ARCHITECTURE.md) | Repository layout, note format, links, sync and the write contract |
| [Contributing](CONTRIBUTING.md) | Development setup, module checks and contribution rules |

## Contributing

Bug reports, feature ideas and code contributions are welcome. [Open an issue](https://github.com/spyrosbazios/tef-notes/issues)
with what you expected, what happened and how to reproduce it. For code changes, start with [CONTRIBUTING.md](CONTRIBUTING.md).
Report security issues through the process in [SECURITY.md](SECURITY.md).

**Roadmap:** what is planned next is the [open `planned` issues](https://github.com/spyrosbazios/tef-notes/issues?q=is%3Aissue+is%3Aopen+label%3Aplanned).

## License

[GNU AGPL-3.0](LICENSE). Contributions require a one-time [Contributor License Agreement](CLA.md).
The Atkinson Hyperlegible fonts use the [SIL Open Font License](assets/fonts/OFL.txt).
