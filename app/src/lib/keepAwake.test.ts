// The Worker's scheduled request that keeps the live database from being paused (app/worker/keepAwake.ts).
import { afterEach, expect, it, vi } from "vitest";
import { keepAwake } from "../../worker/keepAwake";
import wrangler from "../../wrangler.jsonc?raw";

const env = { SUPABASE_URL: "https://db.example", SUPABASE_KEY: "public" };
afterEach(() => vi.restoreAllMocks());

it("asks the database for a group link that can't exist, with the public key", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("null"));
  await keepAwake(env);
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe("https://db.example/rest/v1/rpc/join_preview");
  expect(init?.headers).toMatchObject({ apikey: "public" });
  expect(JSON.parse(String(init?.body)).p_token).toMatch(/\s/);
});

it("fails out loud when the database doesn't answer", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 540 }));
  await expect(keepAwake(env)).rejects.toThrow("540");
});

it("runs several times a day, live only", () => {
  const [live, preview] = wrangler.split('"previews": {');
  expect(live).toContain('"crons": ["17 */3 * * *"]');
  expect(preview).not.toContain("crons");
});
