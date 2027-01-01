// Keeps the live database awake through quiet weeks (Mike's call, 1/1). Supabase pauses a free
// project that gets too few requests over 7 days, and a pause would take triptab.org down until Mike
// resumed it. Supabase says a few requests a day is typically enough, not a guarantee; only a paid
// plan is. The schedule is "triggers" in wrangler.jsonc.
//
// It asks what a signed-out visitor may ask (join_preview, with the app's public key), for a group
// link that can't exist: real codes never have a space. So it runs a real query, reads no trip and
// changes nothing.
export async function keepAwake(env: { SUPABASE_URL: string; SUPABASE_KEY: string }): Promise<void> {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/join_preview`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_KEY, "content-type": "application/json" },
    body: JSON.stringify({ p_token: "keep awake" }),
    signal: AbortSignal.timeout(20_000),
  });
  // Thrown, so Cloudflare lists the run as failed (the triptab Worker, Settings, Trigger Events).
  if (!res.ok) throw new Error(`Keep awake: the database answered ${res.status}`);
  console.log({ keepAwake: res.status });
}
