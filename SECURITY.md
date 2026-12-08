# Security

<!-- reviewed: 2026-12-08 -->

## The model: no sign-in, a private network

TEF Notes has **no authentication**. The migration `server/pb_migrations/1792400000_open.js` opens every collection
(notes, attachments, tasks, chats and the rest) to unauthenticated requests, and file URLs are public so a
photo needs no token. Anyone who can reach the server's port can read, write and delete everything, and the chat agent
(which has tools over your notes) is reachable the same way. This is deliberate: the network is the only gate. A login
on every device would add friction without keeping out anyone the network does not already.

## What "private network" means in practice

- PocketBase (`PB_PORT`) and the agent (`AGENT_PORT`) are published on `127.0.0.1` only. Keep it that way; do not change
  the compose file to bind `0.0.0.0`.
- Reach the server from your devices through a reverse proxy that is itself only reachable from a network you control,
  such as a VPN or a Tailscale tailnet (the author uses Tailscale Serve over HTTPS).
- Every device that can reach that proxy, and every other service on the same network that could be compromised, can
  read and delete your notes. Share the network only with people you would hand your notes to.
- **Never** expose it publicly: no router port forward, no public reverse proxy or tunnel, no Tailscale Funnel.
- Docker's published ports are not filtered by every host firewall. Check from another machine on your LAN that the
  ports are not reachable unless you meant them to be.
- The PocketBase admin dashboard (`/_/`) has its own superuser sign-in. Set a strong password.
- Notes, photos you attach, and pages you clip go to the AI providers you configure (see the README's "AI providers");
  leave a provider's key out to keep that traffic off. Provider keys are files under `server/keys/` or the paths in
  `server/.env`, mounted read-only; keep them out of git and out of backups you share.
- Place search sends what you type in a note's Where, and the assistant's place queries, to OpenStreetMap's public
  services (Photon, Nominatim; the map's tiles by position); the place picked is kept in the note's frontmatter. A place
  typed by name alone sends nothing.
- Voice input leaves your server: the browser posts the recording to your agent, which sends it to Fish Audio to be
  transcribed. Neither keeps it, and the text goes only into the field you dictated into. Leave the `fish` key out to keep
  the mic and Talk off entirely.
- Talk leaves your server too: what you say, and what the assistant says back, go to Fish Audio for as long as a
  conversation is open; the turns themselves go to your model provider as a chat's do. No audio is stored on your server.
  A write still asks with a card unless you ruled otherwise in Settings, and only a tap answers one: nothing that is heard
  counts as a confirmation.
- The agent's routes that take a body or change something refuse another website's browser: the body must be JSON (raw
  bytes for dictation), which a page cannot send across sites without a preflight that nothing here answers, and an
  `Origin` other than the server's own host, or `Sec-Fetch-Site: cross-site`, is refused (`server/agent/src/request-guard.ts`).
  A client that is not a browser sends no `Origin` and is let through. Talk's WebSocket, which has no preflight at all, gets
  the same `Origin` check. A proxy in front must pass `Host` or `X-Forwarded-Host` through. A confirm card's answer runs its
  write only if this agent issued the card: the agent holds each chat's history itself (a request carries only the newest
  message, `server/agent/src/history.ts`), takes an answer only for a card the saved reply is waiting on, by its id, and runs
  the call as it was issued; each card is also signed with a secret kept in the agent's data volume. So a request body cannot
  approve a call the model never made, change one it did, or edit what the chat read (its taint). A page that reaches the agent under a name it controls (DNS
  rebinding) is not stopped by any of this: the network is the gate.
- Scanned PDFs are read on your server: Tesseract runs inside the agent, and the text it read stays in the agent's
  data volume until the PDF is deleted. The only traffic is the one-time download of each language's data file from
  raw.githubusercontent.com (pinned to one commit).
- The link-preview and clip-image routes fetch URLs from your server. They refuse private and loopback addresses at every
  redirect hop; report any bypass. The push route posts to a subscribed browser's push-service URL (https, and its name
  resolved and checked as public before every send); it stores at most 20 devices.
- Other websites you visit can't write to your notes. With no sign-in, a page could otherwise post to the server from
  your browser, so PocketBase refuses any request that changes something, or makes the server fetch a URL, when the
  browser says it comes from another site (`server/pb_hooks/origin.pb.js`): only the web app (same origin), the
  extension (the one your server serves, by its id) and clients that aren't browsers (CLI, agent, Android companion)
  get through. CORS names only the extension, so no other site can read an answer either. A browser too old to send
  `Sec-Fetch-Site` is judged by its `Origin`, so a proxy in front must pass `Host` or `X-Forwarded-Host` through.
- The updater (opt-in, `COMPOSE_PROFILES=updater`) mounts the Docker socket, which is root on the host. It publishes no
  port, only the agent reaches it over the compose network, and it takes one input: a version, which it checks is a
  published GitHub release newer than the running one before it pulls this repository's images
  (`server/agent/src/updater/update.ts`). Anyone who can reach the app can therefore move the server to a newer official
  release, and nothing else. Leave it off if that is too much.
- TEF Notes has no backups of its own. See the README's "Backups". The updater's snapshot before an update is the only
  copy it makes.

## Profiles and their PINs

Profiles (`server/pb_migrations/1796100000_profiles.js`) keep a household's members out of each other's way; they are not
a boundary between them. A request names its profile with the `X-Tef-Profile` header and the API rules trust it, so
anyone on the network can read or write any profile by naming it. A profile's four-digit PIN locks it in the web app
only: the server checks it (salted SHA-256 in a hidden field, five wrong ones then a wait that doubles up to 15 minutes)
before the app opens the profile or changes its name, PIN, picture or colour, but nothing else asks for it. The owner's
profile can take another profile's PIN off or delete it with everything it holds, never asked for that profile's PIN; the
only check is the owner's own PIN, when it has one, and a request that names no profile acts as the owner (the CLI, the
clipper and the Android companion do). With no PIN on the owner's profile, anyone at the app can delete any other
profile, and nothing backs a deleted one up. What a browser kept of a profile for offline use (IndexedDB, localStorage)
stays readable to anyone at that browser until the profile is deleted. Photos, files attached to chats and link previews
are shared by every profile, found by an id that is hard to guess. A browser's push subscription belongs to the last
profile opened on it, so a shared device shows that profile's reminders and no one else's, and none once it logs out.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting: on this repository, open the **Security** tab and choose **Report a
vulnerability** (a security advisory). Please do not open a public issue for a vulnerability. There is no email address
for reports.

In scope: bypasses of the loopback-only binding or the link-preview address check, ways a web page can make the chat agent
write without confirmation, ways a CLI write made with `TEF_NOTES_AGENT=1` escapes the `tainted` mark, key disclosure, and flaws in the `rev` write contract that lose data. Out of scope: the
absence of sign-in, which is the documented model, and writes the owner let go unasked by turning the web guard off in Settings.
