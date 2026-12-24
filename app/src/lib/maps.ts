/**
 * T12 (the 11/24 pod test, clarified by Mike the same day): an AI idea's main link is a Google Maps
 * search for the place, built in code from its name and address. It needs no API key and costs
 * nothing; "Found on <site>" stays as the idea's source.
 */
export function mapsLink(name: string, address?: string | null, exact?: string | null): string {
  // T13: with Google's own link for the place, that's the exact place instead of a search.
  if (exact) return exact;
  const n = name.trim();
  const a = address?.trim() ?? "";
  // An address that already starts with the name ("La Calèche, 18 Rue...") isn't repeated.
  const query = a && a.toLowerCase().startsWith(n.toLowerCase()) ? a : [n, a].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** Google Maps directions from wherever you are. A meal goes by its name and address, since its title is usually the restaurant's. */
export function directionsLink(item: { kind: string; title: string; location: string | null }): string | null {
  const where = item.location?.trim();
  // A flight or transfer runs between two places, so there's no one door to go to.
  if (!where || item.kind === "flight" || item.kind === "transport") return null;
  const query = new URL(mapsLink(item.kind === "meal" ? item.title : "", where)).searchParams.get("query")!;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`;
}
