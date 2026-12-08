// The profile a request acts for: only one that exists, an unknown id read again, requests arriving together sharing one reading.
import { describe, expect, it } from "bun:test";
import { PROFILE_HEADER } from "@/core/profiles";
import { NoSuchProfile, profileScope } from "../src/profile-scope";

const server = { url: "http://pb.test" };
const named = (p?: string) => new Request("http://agent.test/agent/search", p ? { headers: { [PROFILE_HEADER]: p } } : {});

function scope(ids: string[]) {
  const t = { ids, lists: 0 };
  const as = profileScope(server, async () => { t.lists++; return t.ids; });
  return { t, as };
}

describe("profileScope", () => {
  it("is the owner's without a name, or by name, and never reads the profiles for it", async () => {
    const { t, as } = scope(["owner"]);
    expect(await as(named())).toEqual(server);
    expect(await as(named("owner"))).toEqual(server);
    expect(t.lists).toBe(0);
  });
  it("takes `?profile=` where a browser can send no header (Talk's WebSocket)", async () => {
    const { as } = scope(["owner", "abcde1"]);
    expect(await as(new Request("http://agent.test/agent/talk?profile=abcde1"))).toEqual({ ...server, profile: "abcde1" });
    await expect(as(new Request("http://agent.test/agent/talk?profile=zzzzz9"))).rejects.toBeInstanceOf(NoSuchProfile);
  });
  it("scopes to a profile that exists, reading the profiles once for any number of requests", async () => {
    const { t, as } = scope(["owner", "abcde1"]);
    expect(await as(named("abcde1"))).toEqual({ ...server, profile: "abcde1" });
    expect(await as(named("abcde1"))).toEqual({ ...server, profile: "abcde1" });
    expect(t.lists).toBe(1);
  });
  it("refuses a well-formed id nobody holds, and an id that isn't well formed without reading anything", async () => {
    const { t, as } = scope(["owner"]);
    await expect(as(named("abcde1"))).rejects.toBeInstanceOf(NoSuchProfile);
    expect(t.lists).toBe(1);
    await expect(as(named("../etc/passwd"))).rejects.toBeInstanceOf(NoSuchProfile);
    expect(t.lists).toBe(1);
  });
  it("reads the profiles again for each unknown id, so a profile made a moment ago is found at once", async () => {
    const { t, as } = scope(["owner"]);
    await expect(as(named("abcde1"))).rejects.toBeInstanceOf(NoSuchProfile);
    expect(t.lists).toBe(1);
    t.ids = ["owner", "abcde1"];
    expect(await as(named("abcde1"))).toEqual({ ...server, profile: "abcde1" });
    expect(await as(named("abcde1"))).toEqual({ ...server, profile: "abcde1" });
    expect(t.lists).toBe(2);
  });
  it("shares one reading between requests that arrive together", async () => {
    const { t, as } = scope(["owner", "abcde1", "abcde2"]);
    const both = await Promise.all([as(named("abcde1")), as(named("abcde2"))]);
    expect(both.map((s) => s.profile)).toEqual(["abcde1", "abcde2"]);
    expect(t.lists).toBe(1);
  });
  it("a reading that fails is the request's failure, not a verdict: the next request reads again", async () => {
    const t = { fail: true, lists: 0 };
    const as = profileScope(server, async () => { t.lists++; if (t.fail) throw new Error("down"); return ["abcde1"]; });
    await expect(as(named("abcde1"))).rejects.toThrow("down");
    t.fail = false;
    expect(await as(named("abcde1"))).toEqual({ ...server, profile: "abcde1" });
    expect(t.lists).toBe(2);
  });
});
