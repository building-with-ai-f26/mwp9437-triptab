/**
 * OpenTable and Resy links for a restaurant (Mike's 12/6 ask). Neither site has a public link that
 * finds a restaurant by name anywhere in the world (Resy's search needs its own city code, and
 * OpenTable's searches near where you are), so each link is a web search limited to that site, for
 * the restaurant's name and town: its booking page comes first when it's listed there. No key, no
 * cost. Many restaurants, most of Europe's, are on neither; the search then shows that.
 */
export type BookingSite = "opentable" | "resy";

export const BOOKING_SITES: { site: BookingSite; label: string; domain: string }[] = [
  { site: "opentable", label: "OpenTable", domain: "opentable.com" },
  { site: "resy", label: "Resy", domain: "resy.com" },
];

/** The town from a Where: "1 Rue du Lyret, 74400 Chamonix-Mont-Blanc, France" gives "Chamonix-Mont-Blanc". */
export function townOf(location: string | null | undefined, name = ""): string {
  const parts = (location ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .filter((p) => p.toLowerCase() !== name.trim().toLowerCase());
  if (parts.length === 0) return "";
  // A trailing country ("France", "USA") goes when there's more than one part.
  if (parts.length >= 2 && !/\d/.test(parts[parts.length - 1])) {
    const last = parts[parts.length - 1];
    const before = parts[parts.length - 2];
    // "Chamonix, France": keep the town; "New York, NY 10012, USA": the state part has digits.
    if (parts.length >= 3 || /^[A-Z][a-z]+( [A-Z][a-z]+)*$/.test(last)) parts.pop();
    if (/\d/.test(before) && parts.length >= 1) {
      // "74400 Chamonix-Mont-Blanc" or "NY 10012": take the words that aren't the postcode.
      const words = parts[parts.length - 1].replace(/\b[A-Z]{0,3}\s?\d[\d -]*\b/g, " ").replace(/\s+/g, " ").trim();
      if (words.length >= 3) return words;
      return parts.length >= 2 ? parts[parts.length - 2].replace(/\d+/g, "").trim() : words;
    }
  }
  const last = parts[parts.length - 1].replace(/\b\d[\d -]*\b/g, " ").replace(/\s+/g, " ").trim();
  return last.toLowerCase() === name.trim().toLowerCase() ? "" : last;
}

/** A search of one booking site for the restaurant: its name in quotes, then its town (or the day's stop). */
export function bookingLink(site: BookingSite, name: string, location?: string | null, near?: string | null): string {
  const domain = BOOKING_SITES.find((s) => s.site === site)!.domain;
  // An AI idea's title often names the dish or occasion first: "Fondue at La Calèche" is La Calèche.
  const n = (name.match(/^.{2,40}? at (.{2,})$/i)?.[1] ?? name).trim().replace(/"/g, "");
  const town = townOf(location, n) || (near ?? "").trim();
  const q = [`"${n}"`, town, `site:${domain}`].filter(Boolean).join(" ");
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}
