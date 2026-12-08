// lib/profiles.js: which profile a request acts for, what a name and a PIN may be, and how long wrong PINs wait.
import { describe, expect, test } from "bun:test";
const lib = require("../pb_hooks/lib/profiles.js");

const req = (headers) => ({ requestInfo: () => ({ headers }) });

describe("of", () => {
  test("the header's profile, the owner's without one", () => {
    expect(lib.of(req({ x_tef_profile: "kid0001" }))).toBe("kid0001");
    expect(lib.of(req({ x_tef_profile: " kid0001 " }))).toBe("kid0001");
    expect(lib.of(req({}))).toBe("owner");
    expect(lib.of(req({ x_tef_profile: "" }))).toBe("owner");
  });
});

describe("names and PINs", () => {
  test("a name is 1 to 40 characters, trimmed", () => {
    expect(lib.nameOf(" Anna ")).toBe("Anna");
    for (const bad of ["", "  ", "x".repeat(41), 3, null]) expect(lib.nameOf(bad)).toBeNull();
  });
  test("a PIN is four digits", () => {
    expect(lib.pinOf("0042")).toBe("0042");
    for (const bad of ["042", "00421", "abcd", 1234, null, " 1234"]) expect(lib.pinOf(bad)).toBeNull();
  });
});

describe("names are one profile's", () => {
  test("the same after trimming, whatever the case", () => {
    expect(lib.sameName("Kid", " kid ")).toBe(true);
    expect(lib.sameName("ΜΑΡΙΑ", "μαρια")).toBe(true);
    expect(lib.sameName("Μαρία", "μαρια")).toBe(false);   // an accent is part of a name
    expect(lib.sameName("Kid", "Kids")).toBe(false);
  });
  const profile = (id, name) => ({ id, getString: () => name });
  const app = { findAllRecords: () => [profile("owner", "Me"), profile("kid0001", "Kid")] };
  test("a name another profile has is refused, naming it as sent", () => {
    expect(lib.taken(app, "kid")).toEqual([400, "There is already a profile called kid."]);
    expect(lib.taken(app, "Anna")).toBeNull();
  });
  test("a profile may rename itself, even by case", () => {
    expect(lib.taken(app, "kid", "kid0001")).toBeNull();
    expect(lib.taken(app, "me", "kid0001")).toEqual([400, "There is already a profile called me."]);
  });
});

describe("colours and pictures", () => {
  test("a colour is a short lowercase name, or none", () => {
    for (const ok of ["blue", ""]) expect(lib.colorOf(ok)).toBe(ok);
    for (const bad of ["Blue", "#00f", "x".repeat(13), 3, null]) expect(lib.colorOf(bad)).toBeNull();
  });
  test("a picture is a small image data: URL, or none", () => {
    for (const ok of ["data:image/jpeg;base64,AAAA", "data:image/png;base64,iVBO==", ""]) expect(lib.pictureOf(ok)).toBe(ok);
    for (const bad of ["data:image/svg+xml;base64,AAAA", "https://example.com/a.jpg", "data:image/jpeg;base64,<script>",
      `data:image/jpeg;base64,${"A".repeat(lib.PICTURE_MAX)}`, null]) expect(lib.pictureOf(bad)).toBeNull();
  });
});

describe("wrong PINs", () => {
  const T = 1_000_000;
  test("a refusal is the answer to give, not the reply itself", () => {
    expect(lib.refusal({ verdict: "ok" })).toBeNull();
    expect(lib.refusal({ verdict: "wrong" })).toEqual([403, "That PIN is not this profile's."]);
    expect(lib.refusal({ verdict: "wait", ms: 45_000 })).toEqual([429, "Too many wrong PINs. Try again in 45 seconds."]);
  });
  test("a wait is said in seconds, then in minutes, rounded up", () => {
    const words = (ms) => lib.waitWords(ms);
    expect(words(0)).toBe("1 second");
    expect(words(1)).toBe("1 second");
    expect(words(1_000)).toBe("1 second");
    expect(words(1_001)).toBe("2 seconds");
    expect(words(30_000)).toBe("30 seconds");
    expect(words(59_000)).toBe("59 seconds");
    expect(words(59_001)).toBe("1 minute");
    expect(words(60_000)).toBe("1 minute");
    expect(words(60_001)).toBe("2 minutes");
    expect(words(3 * 60_000 - 5)).toBe("3 minutes");
    expect(words(15 * 60_000)).toBe("15 minutes");
    expect(lib.refusal({ verdict: "wait", ms: 61_000 })[1]).toBe("Too many wrong PINs. Try again in 2 minutes.");
    expect(lib.refusal({ verdict: "wait", ms: 60_000 })[1]).toBe("Too many wrong PINs. Try again in 1 minute.");
  });
  test("the first few are free; then each waits, twice as long as the one before, up to a cap", () => {
    let f = null;
    for (let i = 0; i < lib.TRIES - 1; i++) { f = lib.failed(f, T); expect(lib.wait(f, T)).toBe(0); }
    f = lib.failed(f, T);
    expect(lib.wait(f, T)).toBe(30_000);
    expect(lib.wait(f, T + 30_000)).toBe(0);
    f = lib.failed(f, T);
    expect(lib.wait(f, T)).toBe(60_000);
    for (let i = 0; i < 20; i++) f = lib.failed(f, T);
    expect(lib.wait(f, T)).toBe(15 * 60_000);
  });
});

describe("takeEndpoint", () => {
  const sub = (endpoint, profile) => ({ getString: (k) => ({ endpoint, profile })[k] });
  test("deletes the endpoint's records under other profiles, and nothing else", () => {
    const rows = [sub("e1", "owner"), sub("e1", "kid0001"), sub("e2", "owner")], gone = [];
    const app = {
      findRecordsByFilter: (collection, filter, sort, limit, offset, params) => {
        expect([collection, filter, limit]).toEqual(["push_subscriptions", "endpoint = {:endpoint} && profile != {:profile}", 0]);
        return rows.filter((r) => r.getString("endpoint") === params.endpoint && r.getString("profile") !== params.profile);
      },
      delete: (r) => gone.push(r),
    };
    lib.takeEndpoint(app, sub("e1", "kid0002"));
    expect(gone).toEqual([rows[0], rows[1]]);
    gone.length = 0;
    lib.takeEndpoint(app, sub("e3", "kid0002"));
    expect(gone).toEqual([]);
  });
});
