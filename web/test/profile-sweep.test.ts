// Which local data belongs to a profile the server no longer has (lib/profile-sweep.ts): matched by the shape `own` gives a name.
import "./storage";
import { describe, expect, test } from "bun:test";
import { orphaned, ownerOf } from "@/lib/profile-sweep";
import { profileLabel } from "@/lib/profile";

const profile = (id: string) => ({ id, name: id, locked: false, color: "", picture: "" });
const list = [profile("owner"), profile("kept12345")];

describe("whose a storage name is", () => {
  test("a profile's own name carries its id after an @", () => {
    expect(ownerOf("tefnotes-sync@gone123456")).toBe("gone123456");
    expect(ownerOf("tefnotes@gone123456")).toBe("gone123456");
    expect(ownerOf("tefnotes.prefs@gone123456")).toBe("gone123456");
    expect(ownerOf("tefnotes.dock@gone123456")).toBe("gone123456");
  });
  test("the owner's names have no id, and nothing else is a profile's", () => {
    for (const name of ["tefnotes", "tefnotes-sync", "tefnotes.prefs", "tefnotes.profiles", "tefnotes.profile", "tefnotes.locked@owner"]) expect(ownerOf(name)).toBeNull();
    for (const name of ["other@gone123456", "keyval-store@gone123456", "tefnotes@Gone123456", "tefnotes@abc", "tefnotes@gone-1234", "tefnotes.prefs@gone123456x@y"]) expect(ownerOf(name)).toBeNull();
  });
});

describe("what a fresh list leaves behind", () => {
  const names = ["tefnotes", "tefnotes-sync", "tefnotes@kept12345", "tefnotes-sync@kept12345", "tefnotes@gone123456", "tefnotes-sync@gone123456", "tefnotes.prefs@gone123456", "tefnotes.dock@other98765", "unrelated@gone123456"];
  test("every name of a profile that is not listed", () => {
    expect(orphaned(names, list, "owner")).toEqual(["tefnotes@gone123456", "tefnotes-sync@gone123456", "tefnotes.prefs@gone123456", "tefnotes.dock@other98765"]);
  });
  test("never the profile this page is on, listed or not", () => {
    expect(orphaned(names, list, "gone123456")).toEqual(["tefnotes.dock@other98765"]);
  });
  test("nothing when every profile is listed", () => {
    expect(orphaned(names, [...list, profile("gone123456"), profile("other98765")], "owner")).toEqual([]);
  });
});

test("a locked profile is announced as locked", () => {
  expect(profileLabel({ ...profile("kept12345"), name: "Kid", locked: true })).toBe("Kid, locked");
  expect(profileLabel({ ...profile("kept12345"), name: "Kid" })).toBe("Kid");
});
