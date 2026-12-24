// What a trip's group link shows when it's pasted into iMessage, WhatsApp or Slack: the trip's name,
// dates, stops, place photo and who's in (Mike's call, 12/23). Those apps read the page's tags
// without running the app, so the Worker writes them (index.ts). Kept apart from index.ts so the unit
// tests read it (src/lib/linkPreview.test.ts) without loading the Worker.
//
// Anyone the link reaches sees this, and chat apps keep a copy, so it's a short list on purpose:
// never a cost, a plan, a place to stay, an email, a phone number, a last name, or who hasn't joined.
// It carries no logo or color: the photo stands alone, so a rebrand has nothing to change here.
import { dateRange } from "../src/lib/model";
import { photoFor } from "../src/lib/photos";

/** The parts of join_preview's answer this reads. The database sends more; nothing else is used. */
export interface TripForPreview {
  name: string;
  start_date: string;
  end_date: string;
  stops: string[];
  people: { name: string; claimed: boolean }[];
}

/** The content of each tag in index.html to change, by its property. */
export type PreviewTags = Record<"og:title" | "og:description" | "og:image" | "og:image:alt", string>;

/** The link's code from the address, or null when it can't be one (so the database isn't asked). */
export function tokenIn(pathname: string): string | null {
  return /^\/join\/([\w-]{16,100})\/?$/.exec(pathname)?.[1] ?? null;
}

const clip = (s: string, max: number) => {
  const text = s.replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/** First names only. A name typed as an email or a phone number is counted, never shown. */
const firstName = (name: string) => (/@|\d{3}/.test(name) ? "" : clip(name.trim().split(/\s+/)[0] ?? "", 20));

/** "Mike is in", "Mike and Ana are in", "Mike, Ana and 5 more are in". */
function whosIn(people: TripForPreview["people"]): string {
  const joined = people.filter((p) => p.claimed);
  if (!joined.length) return "";
  const names = joined.map((p) => firstName(p.name)).filter(Boolean).slice(0, joined.length > 3 ? 2 : 3);
  const more = joined.length - names.length;
  const are = joined.length === 1 ? "is" : "are";
  if (!names.length) return `${joined.length} ${joined.length === 1 ? "person" : "people"} ${are} in`;
  if (more) names.push(`${more} more`);
  return `${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`} ${are} in`;
}

/**
 * iMessage shows only the title and the photo, so the dates and who's in go in the title.
 */
export function previewTags(trip: TripForPreview): PreviewTags {
  const name = clip(trip.name, 60);
  const stops = clip(trip.stops.join(", "), 100);
  // The photo the invite itself opens on, cut to the 1200 by 630 the tags promise. Always a JPEG:
  // some chat apps can't show the newer kinds.
  const photo = new URL(photoFor(`${trip.stops.join(" ")} ${trip.name}`));
  photo.searchParams.delete("auto");
  for (const [k, v] of [["w", "1200"], ["h", "630"], ["fm", "jpg"]]) photo.searchParams.set(k, v);
  return {
    "og:title": [name, dateRange(trip.start_date, trip.end_date), whosIn(trip.people)].filter(Boolean).join(" · "),
    "og:description": `${stops ? `${stops}. ` : ""}Tap to see the plan and join.`,
    "og:image": photo.toString(),
    "og:image:alt": `A photo for ${name}`,
  };
}
