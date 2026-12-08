// A note's photos (`attachments`): kept under a key made from the note's path, not its record id, since `attachments.note` is
// text the clients fill. One rule for whoever finds a note's photos to delete them: the note's delete hook (notes.pb.js) and a
// profile's erase (lib/profiles.js). Plain CommonJS: a handler `require`s it.

/** The key a note's photos are kept under: the file name in its path without `.md`; "" for the agent's own files (`agent/…`),
 *  which have none. */
const keyOf = (path) => (path.startsWith("agent/") ? "" : path.replace(/^.*\//, "").replace(/\.md$/, ""));

/** The photo records of the note at `path` (hooks only); none for a path with no key. */
const photosOf = (app, path) => {
  const note = keyOf(path);
  return note ? app.findRecordsByFilter("attachments", "note = {:note}", "", 0, 0, { note }) : [];
};

module.exports = { keyOf, photosOf };
