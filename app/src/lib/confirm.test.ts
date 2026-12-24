import { afterEach, describe, expect, it, vi } from "vitest";
import { answer, asking, confirmFirst, copyText, onAsking } from "./confirm";

afterEach(() => {
  answer(false);
  vi.unstubAllGlobals();
});

describe("the in-app question", () => {
  it("shows the question, and resolves with the answer", async () => {
    const heard = vi.fn();
    const off = onAsking(heard);
    const yes = confirmFirst({ title: "Remove Snowshoe tour?", action: "Remove plan", danger: true });
    expect(asking()).toMatchObject({ kind: "confirm", title: "Remove Snowshoe tour?", action: "Remove plan" });
    answer(true);
    expect(await yes).toBe(true);
    expect(asking()).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
    off();
  });

  it("is a no when dismissed, and a second answer changes nothing", async () => {
    const no = confirmFirst({ title: "Delete the trip?", action: "Delete trip" });
    answer(false);
    answer(true);
    expect(await no).toBe(false);
  });

  it("answers the first question no when a second one opens", async () => {
    const first = confirmFirst({ title: "One?", action: "Go" });
    const second = confirmFirst({ title: "Two?", action: "Go" });
    expect(await first).toBe(false);
    expect(asking()?.title).toBe("Two?");
    answer(true);
    expect(await second).toBe(true);
  });
});

describe("copying", () => {
  it("copies without asking anything", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await copyText("abc", "Copy this link")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("abc");
    expect(asking()).toBeNull();
  });

  it.each([
    ["refused", { clipboard: { writeText: () => Promise.reject(new Error("no")) } }],
    ["missing", {}],
  ])("shows the text to copy by hand when the clipboard is %s", async (_, nav) => {
    vi.stubGlobal("navigator", nav);
    expect(await copyText("abc", "Copy this link")).toBe(false);
    expect(asking()).toEqual({ kind: "copy", title: "Copy this link", text: "abc" });
  });
});
