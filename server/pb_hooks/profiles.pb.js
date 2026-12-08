/// <reference path="../pb_data/types.d.ts" />
// Profiles (pb_migrations/1796100000_profiles.js, lib/profiles.js): a record made through the API belongs to the profile
// its request names, whatever its body says, and keeps it for good. The profiles themselves are written here only:
//
//   POST /api/tefnotes/profiles                JSON { name, pin? }      201 { id, name, locked }
//   POST /api/tefnotes/profiles/{id}           JSON { name?, pin?, color?, picture?, current? }: a new name, a new PIN ("" takes
//                                              it off), a colour or a picture (lib/profiles.js; "" for none); a locked
//                                              profile's changes need its PIN as `current`. 200 { id, name, locked, color, picture }
//   POST /api/tefnotes/profiles/{id}/unlock    JSON { pin }             200 { ok: true }
//
// 400 a bad name or PIN, 403 a wrong one, 404 no such profile, 429 too many wrong ones (lib/profiles.js wait). The PIN
// locks a profile in the apps, no more: the records answer anyone who names the profile (SECURITY.md). It is kept as
// "<salt>:<sha256(salt + pin)>" in a hidden field. A profile is never deleted: its records would have nowhere to go.

const { SCOPED } = require(`${__hooks}/lib/profiles.js`);

onRecordCreateRequest((e) => {
  e.record.set("profile", require(`${__hooks}/lib/profiles.js`).of(e));
  e.next();
}, ...SCOPED);

// A push endpoint belongs to one profile (lib/profiles.js takeEndpoint). An Execute hook, not the request hook above: it runs
// after validation (a request naming no profile, or a bad body, is refused before anything is deleted) and just before the
// insert, and PocketBase wraps neither in a transaction. What can still fail after it is the database itself; the unique
// index on `endpoint` keeps a same-profile repeat from deleting anything (no other profile holds the endpoint then).
onRecordCreateExecute((e) => {
  require(`${__hooks}/lib/profiles.js`).takeEndpoint(e.app, e.record);
  e.next();
}, "push_subscriptions");

onRecordUpdateRequest((e) => {
  e.record.set("profile", e.record.original().getString("profile"));
  e.next();
}, ...SCOPED);

routerAdd("POST", "/api/tefnotes/profiles", (e) => require(`${__hooks}/lib/http.js`).route(e, "profiles", "The profile could not be made.", () => {
  const lib = require(`${__hooks}/lib/profiles.js`), body = e.requestInfo().body || {};
  const name = lib.nameOf(body.name), pin = body.pin == null || body.pin === "" ? "" : lib.pinOf(body.pin);
  if (!name) return e.json(400, { error: "A profile needs a name of up to 40 characters." });
  if (pin === null) return e.json(400, { error: "A PIN is four digits." });
  const rec = new Record(e.app.findCollectionByNameOrId("profiles"));
  rec.set("name", name);
  rec.set("pin", lib.seal(pin));
  rec.set("locked", !!pin);
  e.app.save(rec);
  return e.json(201, { id: rec.id, name, locked: !!pin });
}));

routerAdd("POST", "/api/tefnotes/profiles/{id}", (e) => require(`${__hooks}/lib/http.js`).route(e, "profiles", "The profile could not be changed.", () => {
  const lib = require(`${__hooks}/lib/profiles.js`), body = e.requestInfo().body || {};
  let rec;
  try { rec = e.app.findRecordById("profiles", e.request.pathValue("id")); } catch (_) { return e.json(404, { error: "There is no such profile." }); }
  const no = rec.getBool("locked") && lib.refusal(lib.tryPin(e.app, rec, body.current));
  if (no) return e.json(no[0], { error: no[1] });
  if (body.name !== undefined) {
    const name = lib.nameOf(body.name);
    if (!name) return e.json(400, { error: "A profile needs a name of up to 40 characters." });
    rec.set("name", name);
  }
  for (const [k, read, error] of [["color", lib.colorOf, "That is not a colour."], ["picture", lib.pictureOf, "A picture is a small JPEG, PNG or WebP."]]) {
    if (body[k] === undefined) continue;
    if (read(body[k]) === null) return e.json(400, { error });
    rec.set(k, body[k]);
  }
  if (body.pin !== undefined) {
    const pin = body.pin === "" ? "" : lib.pinOf(body.pin);
    if (pin === null) return e.json(400, { error: "A PIN is four digits." });
    rec.set("pin", lib.seal(pin));
    rec.set("locked", !!pin);
  }
  e.app.save(rec);
  return e.json(200, { id: rec.id, name: rec.getString("name"), locked: rec.getBool("locked"), color: rec.getString("color"), picture: rec.getString("picture") });
}));

routerAdd("POST", "/api/tefnotes/profiles/{id}/unlock", (e) => require(`${__hooks}/lib/http.js`).route(e, "profiles", "The profile could not be unlocked.", () => {
  const lib = require(`${__hooks}/lib/profiles.js`), body = e.requestInfo().body || {};
  let rec;
  try { rec = e.app.findRecordById("profiles", e.request.pathValue("id")); } catch (_) { return e.json(404, { error: "There is no such profile." }); }
  const no = rec.getBool("locked") && lib.refusal(lib.tryPin(e.app, rec, body.pin));
  return no ? e.json(no[0], { error: no[1] }) : e.json(200, { ok: true });
}));
