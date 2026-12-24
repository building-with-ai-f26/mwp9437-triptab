// What a group link shows in a group chat (app/worker/linkPreview.ts), and above all what it doesn't.
import { describe, expect, it } from "vitest";
import { previewTags, tokenIn, type TripForPreview } from "../../worker/linkPreview";
import build from "../../scripts/cloudflare-build.sh?raw";
import wrangler from "../../wrangler.jsonc?raw";

const joined = (...names: string[]) => names.map((name) => ({ name, claimed: true }));
const trip = (over: Partial<TripForPreview> = {}): TripForPreview => ({
  name: "Euro Ski Trip",
  start_date: "2027-02-04",
  end_date: "2027-02-14",
  stops: ["Chamonix", "Andorra"],
  people: joined("Sam"),
  ...over,
});
const title = (over: Partial<TripForPreview>) => previewTags(trip(over))["og:title"];

describe("previewTags", () => {
  it("leads with the trip, its dates and who's in, since iMessage shows only the title", () => {
    expect(title({ people: joined("Sam", "Julia", "Priya", "Theo") })).toBe("Euro Ski Trip · Feb 4 to 14, 2027 · Sam, Julia and 2 more are in");
    expect(title({ people: joined("Sam", "Julia", "Priya") })).toBe("Euro Ski Trip · Feb 4 to 14, 2027 · Sam, Julia and Priya are in");
    expect(title({})).toBe("Euro Ski Trip · Feb 4 to 14, 2027 · Sam is in");
    expect(title({ people: [] })).toBe("Euro Ski Trip · Feb 4 to 14, 2027");
  });

  it("names only people who joined, by first name", () => {
    const all = JSON.stringify(previewTags(trip({ people: [...joined("Sam Rivera"), { name: "Julia Chen", claimed: false }] })));
    expect(all).toContain("Sam is in");
    expect(all).not.toMatch(/Rivera|Julia|Chen/);
  });

  it("counts a name typed as an email or phone number without showing it", () => {
    const people = joined("sam@example.com", "Julia", "(212) 555-0142");
    expect(title({ people })).toMatch(/Julia and 2 more are in$/);
    expect(title({ people: joined("sam@example.com") })).toMatch(/1 person is in$/);
  });

  it("uses nothing else the database sends", () => {
    const extra = { ...trip(), invited_by: "Owner Name", plan_count: 9, plans: [{ title: "Secret dinner", est_cents: 40000 }], trip_id: "abc-123" };
    expect(previewTags(extra)).toEqual(previewTags(trip()));
  });

  it("uses the place's photo, as a JPEG at the size the page's tags give", () => {
    const photo = new URL(previewTags(trip())["og:image"]);
    expect(photo.pathname).toContain("1465220183275");
    expect(Object.fromEntries(photo.searchParams)).toMatchObject({ w: "1200", h: "630", fm: "jpg", fit: "crop" });
  });

  it("keeps a long name and a long list of stops short", () => {
    const tags = previewTags(trip({ name: "x".repeat(200), stops: Array(40).fill("Chamonix") }));
    expect(tags["og:title"].length).toBeLessThan(110);
    expect(tags["og:description"].length).toBeLessThan(140);
  });
});

describe("tokenIn", () => {
  it("finds the link's code, and nothing on any other page", () => {
    expect(tokenIn("/join/0123456789abcdef0123456789abcdef0123")).toBe("0123456789abcdef0123456789abcdef0123");
    for (const path of ["/join/", "/join/deploy-check", "/join/a%22b/c", "/trips/0123456789abcdef0123", "/"]) expect(tokenIn(path)).toBeNull();
  });
});

it("asks the same database the app is built with: production live, TripTab dev on a Preview", () => {
  const value = (name: string) => new RegExp(`^${name}=(\\S+)`, "m").exec(build)![1];
  const [live, preview] = wrangler.split('"previews": {');
  for (const [part, where] of [[live, "PROD"], [preview, "DEV"]]) {
    expect(part).toContain(`"SUPABASE_URL": "${value(`${where}_SUPABASE_URL`)}"`);
    expect(part).toContain(`"SUPABASE_KEY": "${value(`${where}_SUPABASE_KEY`)}"`);
  }
});
