import { defineConfig, loadEnv } from "vite";

// Live tests: run against the Supabase project in app/.env.local, which is TripTab dev (`npm run test:rls`).
// In Cloudflare's builds the same values come from scripts/cloudflare-build.sh.
// They create throwaway accounts named rls-<run>-<who>@example.com and delete their trips after;
// src/test/sweep.ts then clears test accounts more than an hour old (the 11/30 Disk IO warning).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  // The sweep runs in this process, not in a test worker, so it reads the same values from here.
  for (const [k, v] of Object.entries(env)) process.env[k] ??= v;
  return {
    test: {
      include: ["src/**/*.live.test.ts"],
      globalSetup: ["src/test/sweep.ts"],
      env,
      testTimeout: 30_000,
      hookTimeout: 60_000,
      fileParallelism: false,
    },
  };
});
