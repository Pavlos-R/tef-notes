// Profiles (pb_migrations/1796100000_profiles.js): which profile a request acts for, and the pure parts of the PIN routes
// (profiles.pb.js) so bun can test them (server/test/profiles.test.js). Plain CommonJS: a handler `require`s it.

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

/** A PIN kept: "<salt>:<sha256(salt + pin)>", "" for none (hooks only). */
function seal(pin) {
  if (!pin) return "";
  const salt = $security.randomString(16);
  return `${salt}:${$security.sha256(salt + pin)}`;
}

/** Whether `pin` opens the profile record `rec`, wrong ones counted in `app`'s store (hooks only): "ok", "wrong", or
 *  "wait" while too many wrong ones are still too recent. */
function tryPin(app, rec, pin) {
  const key = `profile-fails-${rec.id}`, fails = app.store().get(key) || null, now = Date.now();
  if (wait(fails, now)) return "wait";
  const [salt, hash] = rec.getString("pin").split(":");
  if (typeof pin !== "string" || !hash || !$security.equal(hash, $security.sha256(salt + pin))) {
    app.store().set(key, failed(fails, now));
    return "wrong";
  }
  app.store().remove(key);
  return "ok";
}

/** The [status, error] to answer a PIN that did not open the profile (`tryPin`'s verdict), or null when it did. Not the reply
 *  itself: `e.json` returns null in a hook, so a route that went on after it would write a second reply and save the change. */
function refusal(verdict) {
  if (verdict === "wait") return [429, "Too many wrong PINs. Try again in a while."];
  if (verdict === "wrong") return [403, "That PIN is not this profile's."];
  return null;
}

module.exports = { OWNER, SCOPED, of, takeEndpoint, all, nameOf, pinOf, colorOf, pictureOf, PICTURE_MAX, wait, failed, TRIES, seal, tryPin, refusal };
