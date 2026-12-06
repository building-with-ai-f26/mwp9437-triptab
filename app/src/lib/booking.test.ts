/** OpenTable and Resy links (Mike's 12/6 ask). Made-up and public place names only. */
import { describe, expect, it } from "vitest";
import { bookingLink, townOf } from "./booking";

const q = (url: string) => decodeURIComponent(new URL(url).searchParams.get("q") ?? "");

describe("booking links", () => {
  it("finds the town in a Where", () => {
    expect(townOf("1 Rue du Lyret, 74400 Chamonix-Mont-Blanc, France")).toBe("Chamonix-Mont-Blanc");
    expect(townOf("La Calèche, Chamonix", "La Calèche")).toBe("Chamonix");
    expect(townOf("Chamonix, France")).toBe("Chamonix");
    expect(townOf("181 Thompson St, New York, NY 10012, USA")).toBe("New York");
    expect(townOf("Zermatt")).toBe("Zermatt");
    expect(townOf(null)).toBe("");
    expect(townOf("Le Petit Ours", "Le Petit Ours")).toBe("");
  });

  it("searches each site for the name in quotes and the town, or the day's stop", () => {
    expect(q(bookingLink("opentable", "Le Monchu", "1 Rue du Lyret, 74400 Chamonix-Mont-Blanc, France"))).toBe('"Le Monchu" Chamonix-Mont-Blanc site:opentable.com');
    expect(q(bookingLink("resy", "Chez \"Fake\"", null, "Val d'Isère"))).toBe("\"Chez Fake\" Val d'Isère site:resy.com");
    expect(bookingLink("resy", "X", null)).toMatch(/^https:\/\/www\.google\.com\/search\?q=/);
  });
});

describe("an AI idea's title", () => {
  it("searches for the place, not the dish", () => {
    expect(q(bookingLink("opentable", "Fondue at La Calèche", "La Calèche, 18 Rue du Dr Paccard, 74400 Chamonix-Mont-Blanc, France"))).toBe('"La Calèche" Chamonix-Mont-Blanc site:opentable.com');
  });
});
