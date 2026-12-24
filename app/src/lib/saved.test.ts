import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TripBundle } from "./api";
import type { Traveler } from "./model";

const box = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => box.get(k) ?? null,
  setItem: (k: string, v: string) => void box.set(k, v),
  removeItem: (k: string) => void box.delete(k),
});
let signedIn: string | null = "me";
vi.mock("./supabase", () => ({ storedUser: () => (signedIn ? { id: signedIn } : null) }));

import { clearSaved, dropSavedTrip, saveList, savedList, savedTrip, savedWhen, saveTrip } from "./saved";

const bundle = {
  trip: { id: "t1", name: "Ski" },
  travelers: [{ id: "a", name: "Sam", email: "sam@example.com", phone: "2125550100", venmo: "sam-v", zelle: "sam@example.com", pay_locked: true } as Traveler],
  link: { token: "secret-link" },
  inbox: [{ id: "forwarded-1" }],
  expenses: [{ id: "e1", total_cents: 1234 }],
} as unknown as TripBundle;

beforeEach(() => {
  box.clear();
  signedIn = "me";
});

describe("the trip saved on this device", () => {
  it("comes back for the account it was saved for, and no other", () => {
    saveTrip("me", bundle, null, null);
    expect(savedTrip("me")?.bundle.expenses[0].total_cents).toBe(1234);
    expect(savedTrip("someone-else")).toBeNull();
    expect(savedTrip(undefined)).toBeNull();
  });
  it("leaves out contact details, the group link and forwarded emails", () => {
    saveTrip("me", bundle, null, null);
    const raw = [...box.values()].join();
    for (const secret of ["sam@example.com", "2125550100", "sam-v", "secret-link", "forwarded-1"]) expect(raw).not.toContain(secret);
    expect(bundle.travelers[0].email).toBe("sam@example.com");
  });
  it("isn't written by a load that finishes after signing out", () => {
    signedIn = null;
    saveTrip("me", bundle, null, null);
    saveList("me", []);
    expect(box.size).toBe(0);
  });
  it("goes when you sign out, and when someone else signs in", () => {
    saveTrip("me", bundle, null, null);
    saveList("me", []);
    clearSaved("me");
    expect(savedTrip("me")).not.toBeNull();
    clearSaved("someone-else");
    expect(box.size).toBe(0);
    saveTrip("me", bundle, null, null);
    clearSaved();
    expect(box.size).toBe(0);
  });
  it("goes when that trip is gone, not when another one is", () => {
    saveTrip("me", bundle, null, null);
    dropSavedTrip("me", "t2");
    expect(savedTrip("me")).not.toBeNull();
    dropSavedTrip("me", "t1");
    expect(savedTrip("me")).toBeNull();
  });
  it("reads anything damaged or from an older shape as nothing", () => {
    box.set("triptab.saved.trips", "{oops");
    expect(savedList("me")).toBeNull();
    box.set("triptab.saved.trips", JSON.stringify({ shape: 0, user: "me", data: { trips: [] } }));
    expect(savedList("me")).toBeNull();
  });
  it("says when it was saved", () => {
    const now = new Date(2026, 11, 22, 18, 0);
    expect(savedWhen(new Date(2026, 11, 22, 15, 12).toISOString(), now)).toBe("today at 3:12 PM");
    expect(savedWhen(new Date(2026, 11, 20, 9, 5).toISOString(), now)).toBe("Dec 20 at 9:05 AM");
  });
});
