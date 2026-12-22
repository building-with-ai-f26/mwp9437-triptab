import { describe, expect, it } from "vitest";
import { tourSeenByAccount } from "./tour";

describe("Show me around, remembered with the account", () => {
  it("starts for a new account that hasn't seen it", () => {
    expect(tourSeenByAccount({ created_at: "2026-12-23T10:00:00Z", user_metadata: {} })).toBe(false);
  });
  it("stays quiet once the account has seen it, whatever the browser forgot", () => {
    expect(tourSeenByAccount({ created_at: "2026-12-23T10:00:00Z", user_metadata: { tour_seen: true } })).toBe(true);
  });
  it("stays quiet for accounts from before it was saved", () => {
    expect(tourSeenByAccount({ created_at: "2026-11-24T10:00:00Z", user_metadata: {} })).toBe(true);
  });
  it("says nothing about someone signed out", () => {
    expect(tourSeenByAccount(null)).toBe(false);
  });
});
