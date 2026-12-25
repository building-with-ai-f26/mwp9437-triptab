/**
 * Saves an Ask AI conversation in the order it was asked. Past asks names a conversation by its
 * earliest saved turn, so a refinement must never land before the ask it refines: turns are saved one
 * at a time, and one that can't be saved holds back the rest of its conversation until the next try.
 */
export interface QueuedTurn {
  /** Made before the first try, so trying again can't save the turn twice. */
  id: string;
  threadId: string;
}

export function askQueue<T extends QueuedTurn>(save: (turn: T) => Promise<void>) {
  let waiting: T[] = [];
  let running: Promise<unknown> = Promise.resolve();

  const flush = async () => {
    const held = new Set<string>();
    for (const turn of [...waiting]) {
      // Cleared since, or behind a turn that wouldn't save.
      if (!waiting.includes(turn) || held.has(turn.threadId)) continue;
      try {
        await save(turn).catch(() => save(turn));
        waiting = waiting.filter((t) => t !== turn);
      } catch {
        held.add(turn.threadId);
      }
    }
    return waiting.length === 0;
  };

  return {
    /** Saves the turn after everything before it. True once nothing is left waiting. */
    add(turn: T): Promise<boolean> {
      waiting.push(turn);
      const done = running.then(flush);
      running = done;
      return done;
    },
    /** Forgets what's waiting, and resolves once any save under way has finished. */
    async clear(): Promise<void> {
      waiting = [];
      await running;
    },
  };
}
