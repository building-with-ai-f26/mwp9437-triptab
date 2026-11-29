/**
 * T14 (Mike's 11/25 phone test): a flight or other travel is placed by when it departs and when it
 * lands, each a date and a time, in the plan dialog and on the import review card alike. The parts
 * of the day it covers are worked out from those; a time left blank uses the part picked instead.
 * Pure, tested offline.
 */
import { addDays, PARTS, partOfEndTime, partOfTime, type DayPart } from "./model";

export interface TravelWhenValue {
  /** The departure date. */
  day: string;
  /** The departure part, used only when there's no departure time. */
  part: DayPart;
  /** "HH:MM", or "" for not known yet. */
  startTime: string;
  /** How many days after departure it lands: 0 is the same day. */
  arriveAfter: number;
  endTime: string;
  /** The landing part, used only when there's no landing time; null for "Not sure". */
  endPart: DayPart | null;
}

export interface TravelPlacement {
  day: string;
  part: DayPart;
  end_day: string | null;
  end_part: DayPart | null;
  start_time: string | null;
  end_time: string | null;
}

/**
 * Where the plan goes on the timeline. `lastAllowed` is the latest landing day the trip can show
 * (the day after it ends); a landing past it keeps no landing day or time, rather than reading as
 * the same day.
 */
export function travelPlacement(v: TravelWhenValue, lastAllowed?: string): TravelPlacement {
  const part = v.startTime ? partOfTime(v.startTime) : v.part;
  let end_day: string | null = v.day && v.arriveAfter > 0 ? addDays(v.day, v.arriveAfter) : null;
  let end_time: string | null = v.endTime || null;
  if (end_day && lastAllowed && end_day > lastAllowed) {
    end_day = null;
    end_time = null;
  }
  let end_part: DayPart | null = end_time ? partOfEndTime(end_time) : v.endPart;
  // On one day, a landing part at or before the departure part is no span at all.
  if (end_part && !end_day && PARTS.indexOf(end_part) <= PARTS.indexOf(part)) end_part = null;
  return { day: v.day, part, end_day, end_part, start_time: v.startTime || null, end_time };
}

/** The landing day for a departure date and a number of days after it (the date pickers' value). */
export function arriveDay(day: string, after: number): string {
  return after > 0 && day ? addDays(day, after) : day;
}
