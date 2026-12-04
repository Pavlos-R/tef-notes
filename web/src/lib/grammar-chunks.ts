// Where the build puts the highlighter's grammars (src/lib/highlight.ts) and how it knows one: the build names their chunks
// (vite.config.ts) and leaves them out of the install's precache, and the service worker (sw/sw.ts) caches each when first used.

/** The build's folder for grammar chunks, under the app's base. */
export const GRAMMARS = "assets/grammars/";

/** A module that is one of shiki's grammars. */
export const GRAMMAR = /\/(?:shiki\/dist\/langs|@shikijs\/langs\/dist)\//;
