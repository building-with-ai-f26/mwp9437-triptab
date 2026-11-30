/**
 * Clears old test accounts at the end of each live run (npm run test:rls). Every run signs up about
 * 66 throwaway accounts and the Playwright flows a few more; left alone they filled TripTab dev
 * (22,600 by 11/30) and used up its Disk IO budget. This signs up one more test account and has it
 * call sweep_test_accounts() (migration 20261130180000), which deletes up to 500 @example.com
 * accounts more than an hour old, with their trips. The hour keeps runs still going safe, so this
 * run's own accounts go at the next run. A failed sweep is reported but never fails the tests.
 */
import { createClient } from "@supabase/supabase-js";

// Runs in Node (vitest's global setup), outside the browser types the app is checked with.
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

export async function teardown() {
  const url = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return;
  // Production never gets swept: the live tests only run against TripTab dev.
  if (!url.includes("iivseqkvixmvcpldarqy")) return;
  const run = Math.random().toString(36).slice(2, 8);
  const email = `rls-${run}-sweep@example.com`;
  const password = `pw-${run}-${Math.random().toString(36).slice(2)}`;
  try {
    const res = await fetch(`${url}/functions/v1/sign-up`, {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Sweep", email, password }),
    });
    if (res.status !== 200) throw new Error(`sign-up ${res.status}`);
    const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const signIn = await c.auth.signInWithPassword({ email, password });
    if (signIn.error) throw signIn.error;
    const { data, error } = await c.rpc("sweep_test_accounts");
    if (error) throw error;
    console.log(`Cleared ${data} old test accounts on TripTab dev.`);
  } catch (e) {
    console.warn(`Couldn't clear old test accounts: ${e instanceof Error ? e.message : String(e)}`);
  }
}
