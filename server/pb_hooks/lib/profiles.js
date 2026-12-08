// Profiles (pb_migrations/1796100000_profiles.js): which profile a request acts for, the pure parts of the PIN routes
// (profiles.pb.js) so bun can test them (server/test/profiles.test.js), and what the owner's profile does to the others
// (`managed`, `erase`). Plain CommonJS: a handler `require`s it.

const { photosOf } = require("./photos.js");

/** The profile every record before profiles belongs to, and the one a request without the header acts for. */
const OWNER = "owner";

/** The collections whose records belong to a profile (the migration's list). */
const SCOPED = ["notes", "tasks", "links", "lenses", "tags", "chats", "push_subscriptions"];

/** The profile a request `e` acts for: its X-Tef-Profile header (PocketBase gives it as `x_tef_profile`), the owner's
 *  without one. An unknown id finds nothing, and a record made under it fails its `profile` relation. */
function of(e) {
  const h = e.requestInfo().headers["x_tef_profile"];
  return typeof h === "string" && h.trim() ? h.trim() : OWNER;
}

/** A push endpoint is one browser's, and one browser has one subscription: it belongs to the one profile that last handed it
 *  over, or each profile it was used with would be pushed every one's reminders, task titles included. Run just before `rec`,
 *  a new push_subscriptions record, is inserted: every record of its endpoint under another profile is deleted (hooks only). */
function takeEndpoint(app, rec) {
  const others = app.findRecordsByFilter("push_subscriptions", "endpoint = {:endpoint} && profile != {:profile}", "", 0, 0,
    { endpoint: rec.getString("endpoint"), profile: rec.getString("profile") });
  for (const o of others) app.delete(o);
}

/** Every profile's id, the owner's first (hooks only): what a job that runs for each of them loops over. */
const all = (app) => app.findAllRecords("profiles").map((r) => r.id).sort((a, b) => (a === OWNER ? -1 : b === OWNER ? 1 : a.localeCompare(b)));

/** A profile's name as sent: trimmed, 1 to 40 characters, else null. */
const nameOf = (v) => (typeof v === "string" && v.trim() && v.trim().length <= 40 ? v.trim() : null);

/** Whether two profile names are the same one: equal after trimming, whatever the case. */
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The profile (hooks only) other than `exceptId` that already has `name`'s name, or null: a name is one profile's. */
const named = (app, name, exceptId) => app.findAllRecords("profiles").find((r) => r.id !== exceptId && sameName(r.getString("name"), name)) || null;

/** The answer to a name some other profile has already: [400, error], else null. */
const taken = (app, name, exceptId) => (named(app, name, exceptId) ? [400, `There is already a profile called ${name}.`] : null);

/** A PIN as sent: four digits, else null. */
const pinOf = (v) => (typeof v === "string" && /^\d{4}$/.test(v) ? v : null);

/** A colour as sent: a note colour's name ("" for none), else null. The clients know the names (core/notes.ts COLORS). */
const colorOf = (v) => (typeof v === "string" && /^[a-z]{0,12}$/.test(v) ? v : null);

/** A picture as sent: a data: URL of a JPEG, PNG or WebP of at most PICTURE_MAX characters ("" for none), else null. */
const PICTURE_MAX = 200_000;
const pictureOf = (v) =>
  typeof v === "string" && (v === "" || (v.length <= PICTURE_MAX && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(v))) ? v : null;

/** Wrong PINs in a row before the next one waits, and the first wait; each wrong one after doubles it, up to MAX_WAIT. */
const TRIES = 5, WAIT = 30_000, MAX_WAIT = 15 * 60_000;

/** How long (ms) a profile's next unlock must wait, from its failures `f` ({ n, at } or null) at `now`; 0: ask now. */
function wait(f, now) {
  if (!f || f.n < TRIES) return 0;
  return Math.max(0, f.at + Math.min(MAX_WAIT, WAIT * 2 ** (f.n - TRIES)) - now);
}

/** The failures after one more wrong PIN at `now`. */
const failed = (f, now) => ({ n: (f ? f.n : 0) + 1, at: now });

/** A wait of `ms` in words, rounded up: "45 seconds", "1 minute", "3 minutes". */
function waitWords(ms) {
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s < 60) return `${s} second${s === 1 ? "" : "s"}`;
  const m = Math.ceil(s / 60);
  return `${m} minute${m === 1 ? "" : "s"}`;
}

/** A PIN kept: "<salt>:<sha256(salt + pin)>", "" for none (hooks only). */
function seal(pin) {
  if (!pin) return "";
  const salt = $security.randomString(16);
  return `${salt}:${$security.sha256(salt + pin)}`;
}

const failsKey = (id) => `profile-fails-${id}`;

/** Whether `pin` opens the profile record `rec`, wrong ones counted in `app`'s store (hooks only): `{ verdict: "ok" }`,
 *  `{ verdict: "wrong" }`, or `{ verdict: "wait", ms }` while too many wrong ones are still too recent, `ms` how long yet. */
function tryPin(app, rec, pin) {
  const key = failsKey(rec.id), fails = app.store().get(key) || null, now = Date.now(), ms = wait(fails, now);
  if (ms) return { verdict: "wait", ms };
  const [salt, hash] = rec.getString("pin").split(":");
  if (typeof pin !== "string" || !hash || !$security.equal(hash, $security.sha256(salt + pin))) {
    app.store().set(key, failed(fails, now));
    return { verdict: "wrong" };
  }
  app.store().remove(key);
  return { verdict: "ok" };
}

/** The [status, error] to answer a PIN that did not open the profile (`tryPin`'s result), or null when it did. Not the reply
 *  itself: `e.json` returns null in a hook, so a route that went on after it would write a second reply and save the change. */
function refusal({ verdict, ms }) {
  if (verdict === "wait") return [429, `Too many wrong PINs. Try again in ${waitWords(ms)}.`];
  if (verdict === "wrong") return [403, "That PIN is not this profile's."];
  return null;
}

const find = (app, id) => { try { return app.findRecordById("profiles", id); } catch (_) { return null; } };

/** The profile record request `e` may manage (hooks only), or the [status, error] that refuses it: the owner's profile manages
 *  the others, so the request must act as the owner, name another profile that exists, and carry the owner's PIN while the
 *  owner has one. The managed profile's own PIN is not asked: a forgotten one must not block the owner. Returns `{ rec }` or
 *  `{ no }`. */
function managed(e, id, pin) {
  if (of(e) !== OWNER) return { no: [403, "Only the owner's profile can manage other profiles."] };
  if (id === OWNER) return { no: [400, "The owner's profile cannot be managed this way."] };
  const rec = find(e.app, id);
  if (!rec) return { no: [404, "There is no such profile."] };
  const owner = find(e.app, OWNER);
  const no = owner && owner.getBool("locked") && refusal(tryPin(e.app, owner, pin));
  return no ? { no } : { rec };
}

/** Takes a forgotten PIN off the profile record `rec` and clears its wrong-PIN count (hooks only). */
function reset(app, rec) {
  rec.set("pin", "");
  rec.set("locked", false);
  app.save(rec);
  app.store().remove(failsKey(rec.id));
}

/** Deletes profile `id` and everything it holds, then its record (hooks only; run it in one transaction: the handler hands
 *  it `runInTransaction`'s app). Its notes' photos go first, explicitly, so nothing depends on the note delete hook's
 *  timing inside a transaction (it then finds none); chat_files and screenshots go by their relations' cascade. Deleting
 *  the profile last is the guard: its `profile` relations don't cascade, so one record left behind fails the delete and
 *  the transaction rolls back. link_previews, clip_saves and push_sent are shared or pruned and stay. */
function erase(app, id) {
  const mine = (collection) => app.findRecordsByFilter(collection, "profile = {:id}", "", 0, 0, { id });
  const drop = (records) => { for (const r of records) app.delete(r); };
  drop(mine("links"));
  drop(mine("chats"));
  const notes = mine("notes");
  for (const n of notes) drop(photosOf(app, n.getString("path")));
  drop(notes);
  for (const collection of SCOPED) if (!["links", "chats", "notes"].includes(collection)) drop(mine(collection));
  try { app.delete(app.findFirstRecordByData("prefs", "key", id)); } catch (_) { /* never saved */ }
  app.delete(app.findRecordById("profiles", id));
  app.store().remove(failsKey(id));
}

module.exports = { OWNER, SCOPED, of, takeEndpoint, all, nameOf, sameName, taken, pinOf, colorOf, pictureOf, PICTURE_MAX, wait, failed, waitWords, TRIES, seal, tryPin, refusal, managed, reset, erase };
