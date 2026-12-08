// The agent sidecar: the chat agent's loop, beside PocketBase in the same compose (server/docker-compose.yml), because
// PocketBase's JS hooks can't stream. Served same-origin under /agent/* by a reverse proxy on a private network (e.g.
// a tunnel such as `tailscale serve`); no sign-in, like PocketBase: that network is the gate, so it listens on loopback only on the host.
// Every route that takes a body or changes something is wrapped in `own` (request-guard.ts): another website's browser is refused.
import { chat } from "./agent";
import { addTaskRoute, helloRoute, lensRoute, notesRoute, tasksRoute, tickRoute } from "./companion";
import { drawingPictureRoute } from "./drawing-picture";
import { connectFishEar, connectFishVoice, fallbackVoice, fishVoices } from "./fish";
import { find } from "./find";
import { catalog } from "./models";
import { ocrRoute, startOcr } from "./ocr";
import { allPdfs, pagesRoute, readScans, thumbRoute } from "./pdfs";
import { mapRoute, placeRoute, suggestRoute } from "./places";
import { NoteService } from "./application/notes";
import { keyRoute, subscribeRoute, unsubscribeRoute } from "./push";
import { NoSuchProfile, profileScope } from "./profile-scope";
import { own } from "./request-guard";
import { startReminders } from "./reminders";
import { reader } from "./reader";
import { releases } from "./release";
import { versionOf } from "@/core/release";
import { search } from "./search";
import { steerRoute } from "./steer";
import { talkRoute, talkSocket, talkVoicesRoute, type Fish } from "./talk";
import { forgetIndexesExcept, semantic } from "./semantic";
import { chatTitleRoute, titleRoute } from "./title";
import { transcribe } from "./transcribe";
import { fishUsageRoute } from "./fish-usage";
import { profiles, type Profile } from "@/core/profiles";
import * as pb from "@/core/client/pocketbase";
import type { Server } from "@/core/server-urls";

const server: Server = { url: process.env.TEF_NOTES_PB ?? "http://127.0.0.1:8097" };
/** The server as the profile a request names (profile-scope.ts): one that doesn't exist throws NoSuchProfile, answered 404 below. */
const { as, sync: knownProfiles } = profileScope(server, async () => (await profiles(pb.transport(server)).list()).map((p) => p.id));
const fish: Fish = { speak: connectFishVoice, hear: connectFishEar(), voices: fishVoices, fallback: fallbackVoice };
const port = Number(process.env.PORT ?? 8098);
const release = releases({ running: versionOf(process.env.TEF_NOTES_IMAGE_VERSION), updater: process.env.TEF_NOTES_UPDATER ?? "http://updater:8099", fetch, now: Date.now });

Bun.serve({
  port,
  hostname: process.env.HOST ?? "127.0.0.1",
  idleTimeout: 255,                          // a reply can think for a while between chunks; keep-alives come every 15 s
  routes: {
    "/agent/chat": { POST: own("json", async (req) => chat(req, await as(req))) },
    "/agent/chat/:id/steer": { POST: own("json", (req) => steerRoute(req, req.params.id)) },
    "/agent/chat/:id/title": { POST: own("none", async (req) => chatTitleRoute(await as(req), req.params.id)) },
    "/agent/find": { POST: own("json", async (req) => find(req, await as(req))) },
    "/agent/search": { GET: async (req) => search(req, await as(req)) },
    "/agent/reader": { GET: (req) => reader(req, server) },
    "/agent/pdf-thumb": { GET: (req) => thumbRoute(req, server) },
    "/agent/drawing-picture": { POST: own("json", (req) => drawingPictureRoute(req)) },
    "/agent/pdf-pages": { GET: (req) => pagesRoute(req, server) },
    "/agent/ocr": { GET: () => ocrRoute() },
    "/agent/places/suggest": { GET: (req) => suggestRoute(req) },
    "/agent/places/place": { GET: (req) => placeRoute(req) },
    "/agent/places/map": { GET: (req) => mapRoute(req) },
    "/agent/push/key": { GET: () => keyRoute() },
    "/agent/push/subscribe": { POST: own("json", async (req) => subscribeRoute(req, await as(req))), DELETE: own("json", async (req) => unsubscribeRoute(req, await as(req))) },
    "/agent/talk": { GET: async (req, srv) => talkRoute(req, srv, await as(req), fish) },
    "/agent/talk/voices": { GET: (req) => talkVoicesRoute(req, fish) },
    "/agent/title": { POST: own("json", (req) => titleRoute(req, server)) },
    "/agent/fish/usage": { GET: (req) => fishUsageRoute(req) },
    "/agent/transcribe": { POST: own("bytes", (req) => transcribe(req)) },
    "/agent/version": { GET: () => release.version() },
    "/agent/update": { POST: own("json", (req) => release.update(req)) },
    "/agent/models": { GET: async () => Response.json(await catalog()) },
    "/agent/companion/hello": { GET: async (req) => helloRoute(await as(req)) },
    "/agent/companion/tasks": { GET: async (req) => tasksRoute(req, await as(req)), POST: own("json", async (req) => addTaskRoute(req, await as(req))) },
    "/agent/companion/tasks/:id/done": { POST: own("none", async (req) => tickRoute(await as(req), req.params.id)) },
    "/agent/companion/notes": { GET: async (req) => notesRoute(await as(req)) },
    "/agent/companion/lens": { POST: own("json", async (req) => lensRoute(req, await as(req))) },
  },
  websocket: talkSocket,
  fetch: () => new Response("Not found", { status: 404 }),
  error: (e) => {
    if (e instanceof NoSuchProfile) return Response.json({ error: e.message }, { status: 404 });
    console.error(`agent: ${e.message}`);
    return new Response("The agent failed", { status: 500 });
  },
});

/** Keeps search by meaning warm: the model loaded and every profile's notes embedded before anyone searches (a search
 *  also catches up on its own). The listing of the profiles it takes is also how a deleted profile is let go: no longer
 *  served (profile-scope.ts) and its index dropped (semantic.ts); a listing that failed changes neither. */
const WARM = 10 * 60_000;
const warm = async () => {
  let all: Profile[];
  try { all = await profiles(pb.transport(server)).list(); } catch (e) { console.error(`agent: listing the profiles to index failed: ${(e as Error).message}`); return; }
  knownProfiles(all.map((p) => p.id));
  try { await forgetIndexesExcept(all.map((p) => p.id)); } catch (e) { console.error(`agent: dropping a deleted profile's index failed: ${(e as Error).message}`); }
  for (const { id } of all) {                // one profile's failure leaves the others indexed
    try {
      const mine = { ...server, profile: id }, n = await new NoteService(mine).list();
      await semantic(id).sync(n, await allPdfs(mine, n));
    } catch (e) { console.error(`agent: indexing ${id}'s notes by meaning failed: ${(e as Error).message}`); }
  }
};
void warm();
setInterval(warm, WARM);

/** Scanned PDFs (ocr.ts): every minute, the ones attached since are queued for reading. */
const SCANS = 60_000;
if (startOcr()) {
  const scans = () => readScans(server).catch((e) => console.error(`agent: looking for scanned PDFs failed: ${(e as Error).message}`));
  void scans();
  setInterval(scans, SCANS);
}

startReminders(server);

console.error(`agent: listening on ${port}, notes at ${server.url}`);
