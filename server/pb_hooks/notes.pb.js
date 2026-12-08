/// <reference path="../pb_data/types.d.ts" />
// What a note holds to beyond the rev compare-and-swap (rev.pb.js): its path and its kind never change, and its photos go
// with it. Its links (`links`, pb_migrations/1793300001_links.js) go with it too, by PocketBase's own cascade: neither end
// of a link moves its `rev`, so nothing else is written when a note goes.

// A note made without a kind is a `note`: no client sends one. (`capture`, the screenshot captures' kind, is made no more;
// old ones read as notes.) On every create, a client's or the server's own (clip.pb.js), before the record is
// validated (the column is required).
onRecordCreate((e) => {
  if (!e.record.getString("kind")) e.record.set("kind", "note");
  e.next();
}, "notes");

onRecordUpdateRequest((e) => {
  const was = e.record.original();
  if (e.record.getString("path") !== was.getString("path")) throw new BadRequestError("A note's path never changes.");
  if (e.record.getString("kind") !== was.getString("kind")) throw new BadRequestError("A note's kind never changes.");
  e.next();
}, "notes");

// A note's photos go with it: they live under its path's id (lib/photos.js), and nothing else points at them.
onRecordAfterDeleteSuccess((e) => {
  for (const a of require(`${__hooks}/lib/photos.js`).photosOf(e.app, e.record.getString("path"))) e.app.delete(a);
  e.next();
}, "notes");

// A lens's own agent memory file goes with it when the lens is deleted.
onRecordAfterDeleteSuccess((e) => {
  try {
    const mem = e.app.findFirstRecordByFilter("notes", "path = {:p}", { p: `agent/memory-${e.record.id}.md` });
    if (mem) e.app.delete(mem);
  } catch (_) { /* none saved yet */ }
  e.next();
}, "lenses");
