import { describe, expect, it } from "vitest";
import { travelPlacement, type TravelWhenValue } from "./travelTimes";

// Made-up flights on a trip that ends Tue Feb 16, 2027 (so the last landing day is Feb 17).
const base: TravelWhenValue = { day: "2027-02-05", part: "day", startTime: "", arriveAfter: 0, endTime: "", endPart: null };
const LAST = "2027-02-17";

describe("a flight's departure and landing to parts of the day (T14)", () => {
  it("08:30 to 09:55 on one day is Morning", () => {
    expect(travelPlacement({ ...base, startTime: "08:30", endTime: "09:55" }, LAST)).toEqual({
      day: "2027-02-05", part: "morning", end_day: null, end_part: null, start_time: "08:30", end_time: "09:55",
    });
  });

  it("17:35 on day N to 07:25 on N+1 starts Evening and lands Morning the next day", () => {
    expect(travelPlacement({ ...base, startTime: "17:35", arriveAfter: 1, endTime: "07:25" }, LAST)).toEqual({
      day: "2027-02-05", part: "evening", end_day: "2027-02-06", end_part: "morning", start_time: "17:35", end_time: "07:25",
    });
  });

  it("a long flight landing at 14:30 the next day covers the Day too (C58)", () => {
    expect(travelPlacement({ ...base, startTime: "21:10", arriveAfter: 1, endTime: "14:30" }, LAST)).toMatchObject({
      part: "night", end_day: "2027-02-06", end_part: "day",
    });
  });

  it("a blank time uses the part picked, at either end", () => {
    expect(travelPlacement({ ...base, part: "evening", arriveAfter: 1, endPart: "morning" }, LAST)).toEqual({
      day: "2027-02-05", part: "evening", end_day: "2027-02-06", end_part: "morning", start_time: null, end_time: null,
    });
    expect(travelPlacement({ ...base, startTime: "11:00", endPart: "evening" }, LAST)).toMatchObject({ part: "morning", end_part: "evening", end_time: null });
  });

  it("on one day, a landing part at or before the departure is no span", () => {
    expect(travelPlacement({ ...base, part: "evening", endPart: "morning" }, LAST)).toMatchObject({ end_part: null });
  });

  it("a landing past the day after the trip keeps no landing day or time", () => {
    expect(travelPlacement({ ...base, day: "2027-02-16", startTime: "22:00", arriveAfter: 2, endTime: "06:00" }, LAST)).toMatchObject({
      end_day: null, end_time: null, start_time: "22:00",
    });
  });
});
