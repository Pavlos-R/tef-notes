// Which screen the page opens on: the app, the profile picker, or the PIN pad (lib/profile.ts gate).
import "./storage";
import { describe, expect, test } from "bun:test";
import { gate, toneOf } from "@/lib/profile";

const me = { id: "owner", name: "Me", locked: false, color: "", picture: "" };
const other = { id: "abcde12345", name: "Member A", locked: true, color: "teal", picture: "" };

describe("the profile gate", () => {
  test("a server never reached from here opens the app", () => {
    expect(gate(null, false, false, "owner")).toBe("app");
  });
  test("one profile, never chosen: the app, nothing to ask", () => {
    expect(gate([me], false, false, "owner")).toBe("app");
  });
  test("several, never chosen: the picker", () => {
    expect(gate([me, other], false, false, "owner")).toBe("pick");
  });
  test("a profile that is gone: the picker", () => {
    expect(gate([me], false, true, "zzzzz")).toBe("pick");
  });
  test("a locked profile asks for its PIN until this tab opened it", () => {
    expect(gate([me, other], false, true, other.id)).toBe("pin");
    expect(gate([me, other], true, true, other.id)).toBe("app");
  });
  test("an unlocked chosen profile opens the app", () => {
    expect(gate([me, other], false, true, "owner")).toBe("app");
  });
});

describe("a profile's colour", () => {
  test("its own when it picked one, else the same one its id always picks", () => {
    expect(toneOf({ ...other, color: "teal" })).toBe("teal");
    expect(toneOf({ ...other, color: "" })).toBe(toneOf({ ...other, color: "nonsense" }));
    expect(toneOf({ ...me, color: "" })).not.toBe("gray");
  });
});
