import { afterEach, describe, expect, it, vi } from "vitest";
import { clearHandoff, HANDOFF_DAYS, noteHandoff, openHandoff, readHandoff, type Handoff } from "./handoff";

const DAY = 86_400_000;
const h: Handoff = { from: "me", to: "mike", cents: 95047, method: "venmo", at: 1_000 * DAY };
const owes = [{ from: "me", to: "mike", amountCents: 95047 }];

describe("paying through the handoff", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks while I still owe that person, for two weeks", () => {
    expect(openHandoff(h, "me", owes, h.at + DAY)).toEqual(h);
    expect(openHandoff(h, "me", owes, h.at + HANDOFF_DAYS * DAY + 1)).toBeNull();
  });

  it("stops asking once the line is gone, or for someone else on this device", () => {
    expect(openHandoff(h, "me", [], h.at)).toBeNull();
    expect(openHandoff(h, "me", [{ from: "me", to: "ana", amountCents: 100 }], h.at)).toBeNull();
    expect(openHandoff(h, "ana", owes, h.at)).toBeNull();
    expect(openHandoff(h, null, owes, h.at)).toBeNull();
    expect(openHandoff(null, "me", owes, h.at)).toBeNull();
  });

  it("is kept per trip on this device, and cleared", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    noteHandoff("trip-1", { from: "me", to: "mike", cents: 95047, method: "zelle" }, 5);
    expect(readHandoff("trip-1")).toEqual({ from: "me", to: "mike", cents: 95047, method: "zelle", at: 5 });
    expect(readHandoff("trip-2")).toBeNull();
    clearHandoff("trip-1");
    expect(readHandoff("trip-1")).toBeNull();
    store.set("triptab.pay_handoff.trip-1", "{not json");
    expect(readHandoff("trip-1")).toBeNull();
  });
});
