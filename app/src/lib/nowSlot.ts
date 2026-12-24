import type { DayPart } from "./model";

/** Where the trip is right now, when it's happening: today, and the part of the day (after midnight is still last night). */
export function nowSlot(at: Date = new Date()): { day: string; part: DayPart } {
  const d = new Date(at);
  const h = d.getHours();
  if (h < 5) d.setDate(d.getDate() - 1);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const part: DayPart = h < 5 ? "night" : h < 12 ? "morning" : h < 17 ? "day" : h < 21 ? "evening" : "night";
  return { day, part };
}
