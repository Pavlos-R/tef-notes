/// <reference path="../pb_data/types.d.ts" />
// Profiles: several people of one household on one server, each with their own notes, tasks, tags, lenses, chats,
// push subscriptions and preferences (the prefs record keyed by the profile's id). A request names its profile with the
// `X-Tef-Profile` header; without one it is the owner's, the profile every record had before (old clients go on as
// they were). It is a convenience, not a wall: the rules read a header any client can send, and the PIN
// (profiles.pb.js) locks a profile in the apps only. The private network stays the gate (SECURITY.md).
//
// Photos (attachments, chat_files), link previews, clip replays, push_sent and screenshots stay shared: they are found
// through a record that is already scoped, or by a key no other profile can guess. A note's path stays unique across the
// server, as its photos are keyed by it; only the agent's own files (`agent/…`) repeat, once per profile. A push endpoint
// is one browser's and stays unique across the server: it belongs to the profile that last subscribed it (profiles.pb.js).

const SCOPED = ["notes", "tasks", "links", "lenses", "tags", "chats", "push_subscriptions"];
const H = "@request.headers.x_tef_profile";
const OPEN = ["listRule", "viewRule", "updateRule", "deleteRule"];

migrate((app) => {
  const profiles = new Collection({
    type: "base", name: "profiles",
    listRule: "", viewRule: "", createRule: null, updateRule: null, deleteRule: null,   // written through profiles.pb.js only
    fields: [
      // As PocketBase makes it, but as short as "owner": the profile every record before this one belongs to
      { name: "id", type: "text", system: true, primaryKey: true, required: true, min: 5, max: 15, pattern: "^[a-z0-9]+$", autogeneratePattern: "[a-z0-9]{15}" },
      { name: "name", type: "text", required: true, max: 40 },
      { name: "locked", type: "bool" },
      { name: "pin", type: "text", hidden: true },        // "<salt>:<sha256(salt + pin)>", or empty
      { name: "color", type: "text", max: 12, pattern: "^[a-z]*$" },   // a note colour (core/notes.ts COLORS); empty: one picked by the id
      { name: "picture", type: "text", max: 200000 },     // a small square JPEG, PNG or WebP as a data: URL; empty: the initials
      { name: "created", type: "autodate", onCreate: true },
    ],
  });
  app.save(profiles);
  const owner = new Record(profiles);
  owner.set("id", "owner");
  owner.set("name", "Me");
  app.save(owner);

  for (const name of SCOPED) {
    const c = app.findCollectionByNameOrId(name);
    c.fields.add(new RelationField({ name: "profile", collectionId: profiles.id, maxSelect: 1, required: true }));
    // Only a rule that was open is scoped; a closed one (links' update) stays closed. A rule reads as an object here, never === ""
    for (const k of OPEN) if (c[k] !== null && String(c[k]) === "") c[k] = `profile = ${H} || (${H} = "" && profile = "owner")`;
    app.save(c);
    app.db().newQuery(`UPDATE ${name} SET profile = 'owner'`).execute();
  }
  const prefs = app.findCollectionByNameOrId("prefs");
  for (const k of OPEN) prefs[k] = `key = ${H} || (${H} = "" && key = "owner")`;
  app.save(prefs);

  const index = (name, from, to) => {
    const c = app.findCollectionByNameOrId(name);
    c.indexes = c.indexes.filter((i) => !i.includes(from)).concat(to);
    app.save(c);
  };
  index("notes", "idx_notes_path", [
    "CREATE UNIQUE INDEX idx_notes_path ON notes (path) WHERE path NOT LIKE 'agent/%'",
    "CREATE UNIQUE INDEX idx_notes_profile_agent ON notes (profile, path) WHERE path LIKE 'agent/%'",
  ]);
  index("tags", "idx_tags_name", ["CREATE UNIQUE INDEX idx_tags_name ON tags (profile, name COLLATE NOCASE)"]);
  index("lenses", "idx_lenses_name", ["CREATE UNIQUE INDEX idx_lenses_name ON lenses (profile, name COLLATE NOCASE)"]);
  for (const name of ["tasks", "chats"]) index(name, `idx_${name}_profile`, [`CREATE INDEX idx_${name}_profile ON ${name} (profile)`]);
}, (app) => {
  const index = (name, from, to) => {
    const c = app.findCollectionByNameOrId(name);
    c.indexes = c.indexes.filter((i) => !from.some((f) => i.includes(f))).concat(to);
    app.save(c);
  };
  app.db().newQuery("DELETE FROM notes WHERE path LIKE 'agent/%' AND profile != 'owner'").execute();   // they would collide
  index("notes", ["idx_notes_path", "idx_notes_profile_agent"], ["CREATE UNIQUE INDEX idx_notes_path ON notes (path)"]);
  // Names were unique per profile; they must be unique again before the old indexes can come back. Notes and tasks name
  // their tags, never point at a tag record, so a tag defined twice keeps one definition (the owner's, else the oldest) and
  // loses the others' colour and description. A lens is something a member built and prefs point at by id, so a duplicate
  // is renamed ("Work (Anna)", then "Work (Anna) 2"), not dropped.
  const fold = (name) => name.replace(/[A-Z]/g, (c) => c.toLowerCase());   // SQLite's NOCASE folds ASCII only
  const ownerFirst = (a, b) => (b.getString("profile") === "owner") - (a.getString("profile") === "owner") || a.getString("created").localeCompare(b.getString("created"));
  const tagNames = new Set();
  for (const r of app.findAllRecords("tags").sort(ownerFirst)) {
    const k = fold(r.getString("name"));
    if (tagNames.has(k)) app.delete(r); else tagNames.add(k);
  }
  const lenses = app.findAllRecords("lenses").sort(ownerFirst), lensNames = new Set(lenses.map((r) => fold(r.getString("name")))), kept = new Set();
  for (const r of lenses) {
    const base = r.getString("name");
    if (!kept.has(fold(base))) { kept.add(fold(base)); continue; }
    const who = app.findRecordById("profiles", r.getString("profile")).getString("name").slice(0, 12);
    let name, n = 1;
    do {
      const tail = ` (${who})${n > 1 ? ` ${n}` : ""}`;
      name = base.slice(0, 40 - tail.length) + tail;
      n++;
    } while (lensNames.has(fold(name)));
    lensNames.add(fold(name));
    r.set("name", name);
    app.save(r);
  }
  index("tags", ["idx_tags_name"], ["CREATE UNIQUE INDEX idx_tags_name ON tags (name COLLATE NOCASE)"]);
  index("lenses", ["idx_lenses_name"], ["CREATE UNIQUE INDEX idx_lenses_name ON lenses (name COLLATE NOCASE)"]);
  for (const name of ["tasks", "chats"]) index(name, [`idx_${name}_profile`], []);
  // Every profile's records stay, the owner's again: a rollback that loses a member's notes would be worse
  for (const name of SCOPED) {
    const c = app.findCollectionByNameOrId(name);
    for (const k of OPEN) if (c[k] !== null) c[k] = "";
    c.fields.removeByName("profile");
    app.save(c);
  }
  const prefs = app.findCollectionByNameOrId("prefs");
  for (const k of OPEN) prefs[k] = "";
  app.save(prefs);
  app.delete(app.findCollectionByNameOrId("profiles"));
});
