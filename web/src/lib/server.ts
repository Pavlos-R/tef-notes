// This page's server as the core's own client names it (core/server-urls.ts `Server`): this origin, as this page's profile, so
// the core's fetch client sends the profile header (core/client/pocketbase.ts) and its addresses carry it where a browser can
// send no header (an <img>'s). The one place the web builds one, never a `{ url: location.origin }` of its own.
import type { Server } from "@/core/server-urls";
import { PROFILE } from "./profile";

export const here: Server = { url: location.origin, profile: PROFILE };
