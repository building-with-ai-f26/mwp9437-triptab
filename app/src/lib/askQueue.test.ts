import { describe, expect, it } from "vitest";
import { askQueue, type QueuedTurn } from "./askQueue";

const turn = (id: string, threadId = "a"): QueuedTurn => ({ id, threadId });

describe("askQueue", () => {
  it("saves a refinement after its ask, however slow the ask's save is", async () => {
    const saved: string[] = [];
    let finishFirst = () => {};
    const q = askQueue<QueuedTurn>(async (t) => {
      if (t.id === "ask") await new Promise<void>((r) => (finishFirst = r));
      saved.push(t.id);
    });
    const first = q.add(turn("ask"));
    const second = q.add(turn("cheaper"));
    await new Promise((r) => setTimeout(r, 5));
    expect(saved).toEqual([]);
    finishFirst();
    expect([await first, await second]).toEqual([true, true]);
    expect(saved).toEqual(["ask", "cheaper"]);
  });

  it("tries a failed save again with the same id", async () => {
    const tries: string[] = [];
    const q = askQueue<QueuedTurn>(async (t) => {
      tries.push(t.id);
      if (tries.length === 1) throw new Error("offline");
    });
    expect(await q.add(turn("ask"))).toBe(true);
    expect(tries).toEqual(["ask", "ask"]);
  });

  it("holds a conversation behind a turn that won't save, lets others through, and catches up", async () => {
    const saved: string[] = [];
    let offline = true;
    const q = askQueue<QueuedTurn>(async (t) => {
      if (offline && t.threadId === "a") throw new Error("offline");
      saved.push(t.id);
    });
    expect(await q.add(turn("ask"))).toBe(false);
    expect(await q.add(turn("cheaper"))).toBe(false);
    expect(await q.add(turn("other", "b"))).toBe(false);
    expect(saved).toEqual(["other"]);
    offline = false;
    expect(await q.add(turn("closer"))).toBe(true);
    expect(saved).toEqual(["other", "ask", "cheaper", "closer"]);
  });

  it("clear forgets what is waiting and lets a save under way finish first", async () => {
    const saved: string[] = [];
    let finish = () => {};
    const q = askQueue<QueuedTurn>(async (t) => {
      await new Promise<void>((r) => (finish = r));
      saved.push(t.id);
    });
    q.add(turn("ask"));
    q.add(turn("cheaper"));
    await new Promise((r) => setTimeout(r, 5));
    const cleared = q.clear().then(() => saved.push("cleared"));
    finish();
    await cleared;
    expect(saved).toEqual(["ask", "cleared"]);
  });
});
