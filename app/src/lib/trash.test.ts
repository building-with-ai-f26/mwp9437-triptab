import { describe, expect, it } from "vitest";
import { deletedWhen } from "./trash";

describe("when something was deleted", () => {
  const now = new Date(2026, 11, 11, 15, 0);
  it("says today, yesterday, or the day", () => {
    expect(deletedWhen(new Date(2026, 11, 11, 0, 5).toISOString(), now)).toBe("today");
    expect(deletedWhen(new Date(2026, 11, 10, 23, 59).toISOString(), now)).toBe("yesterday");
    expect(deletedWhen(new Date(2026, 11, 2, 9, 0).toISOString(), now)).toBe("Dec 2");
  });
});
