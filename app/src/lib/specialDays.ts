// Days worth knowing about when a group picks dates (12/12, from a friend's ski-trip app that marks
// holidays on its calendar): US holidays and long weekends, and a few days people plan around.
// Computed, so no list goes out of date. Labels are short enough for a calendar's tooltip.

/** "YYYY-MM-DD" for a month (1 to 12) and day. */
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** The nth weekday (0 Sunday) of a month; n = -1 for the last one. */
function nthWeekday(y: number, m: number, weekday: number, n: number): string {
  if (n > 0) {
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    return iso(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = new Date(Date.UTC(y, m - 1, lastDay)).getUTCDay();
  return iso(y, m, lastDay - ((last - weekday + 7) % 7));
}

/** Easter Sunday (Gregorian), by the anonymous algorithm. */
function easter(y: number): string {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}

function forYear(y: number): [string, string][] {
  return [
    [iso(y, 1, 1), "New Year's Day"],
    [nthWeekday(y, 1, 1, 3), "MLK Day"],
    [nthWeekday(y, 2, 0, 2), "Super Bowl"],
    [iso(y, 2, 14), "Valentine's Day"],
    [nthWeekday(y, 2, 1, 3), "Presidents Day"],
    [iso(y, 3, 17), "St. Patrick's Day"],
    [easter(y), "Easter"],
    [nthWeekday(y, 5, 0, 2), "Mother's Day"],
    [nthWeekday(y, 5, 1, -1), "Memorial Day"],
    [nthWeekday(y, 6, 0, 3), "Father's Day"],
    [iso(y, 6, 19), "Juneteenth"],
    [iso(y, 7, 4), "July 4th"],
    [nthWeekday(y, 9, 1, 1), "Labor Day"],
    [nthWeekday(y, 10, 1, 2), "Columbus Day"],
    [iso(y, 10, 31), "Halloween"],
    [iso(y, 11, 11), "Veterans Day"],
    [nthWeekday(y, 11, 4, 4), "Thanksgiving"],
    [iso(y, 12, 24), "Christmas Eve"],
    [iso(y, 12, 25), "Christmas"],
    [iso(y, 12, 31), "New Year's Eve"],
  ];
}

/** Every special day from `from` to `to` (inclusive), each with its labels. */
export function specialDays(from: string, to: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const y0 = Number(from.slice(0, 4));
  const y1 = Number(to.slice(0, 4));
  for (let y = y0; y <= y1; y++) {
    for (const [day, label] of forYear(y)) {
      if (day < from || day > to) continue;
      out.set(day, [...(out.get(day) ?? []), label]);
    }
  }
  return out;
}
