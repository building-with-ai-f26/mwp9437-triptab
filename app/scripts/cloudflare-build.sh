#!/usr/bin/env bash
# TripTab's build, the same everywhere: Cloudflare's Workers Builds runs it on every push (its
# "Build command"), and GitHub Actions runs it on every pull request (.github/workflows/ci.yml).
#
# 1. The tests, always against TripTab dev: lint, unit tests, type check, and the live database
#    security tests (Cloudflare's builds only, 11/30). If any fails, the script stops, so nothing
#    is built and nothing deploys.
#    On a pull request's build, the branch's Edge Functions and migrations go to TripTab dev first,
#    just before the live tests, so those test what the branch changes (C15, Mike's 11/19 call).
# 2. On main only: production's Edge Functions and migrations, from the repo (supabase-deploy.sh;
#    C12, Mike's 11/18 call: production changes only through merges).
# 3. The build: production's values on main (Cloudflare then deploys it to triptab.org), and
#    TripTab dev's on every other branch (a Preview, never real users).
#
# Every value below is public by design: it ships in the browser, and row-level security in the
# database decides what anyone can do. No secret belongs in this file.
set -euo pipefail
cd "$(dirname "$0")/.."

DEV_SUPABASE_URL=https://iivseqkvixmvcpldarqy.supabase.co
DEV_SUPABASE_KEY=sb_publishable_wXWIUwViR_2h7G1VsubAkA_eTKSWSgJ
PROD_SUPABASE_URL=https://pptzbogslzicfyjooqra.supabase.co
PROD_SUPABASE_KEY=sb_publishable_-_AJFvHpurCuAHnKjIEuvQ__xAzXCJ_
PROD_POSTHOG_KEY=phc_pN7znkKDFxYdyXzvBva5VMxpxBRu5tVPhMo5V5DcwfbT
POSTHOG_HOST=https://us.i.posthog.com

# Workers Builds names the branch; GitHub Actions and local runs don't, so they build a Preview.
BRANCH="${WORKERS_CI_BRANCH:-}"

[ -d node_modules ] || npm ci

echo "== Tests, against TripTab dev =="
export VITE_SUPABASE_URL="$DEV_SUPABASE_URL" VITE_SUPABASE_PUBLISHABLE_KEY="$DEV_SUPABASE_KEY" VITE_POSTHOG_KEY="" VITE_POSTHOG_HOST="$POSTHOG_HOST"
npm run lint
npm test
npx tsc -b
# A pull request's Cloudflare build (a branch other than main) deploys to dev with Previews Base's
# key; GitHub Actions has no branch name here and no key, so it skips this.
if [ -n "$BRANCH" ] && [ "$BRANCH" != "main" ]; then bash scripts/supabase-deploy.sh dev; fi
# The live database tests run in Cloudflare's builds only (11/30). GitHub Actions ran them too, so
# each commit ran them up to four times against dev and used up its Disk IO budget. Cloudflare's
# run is the one that counts: on a pull request it tests the branch's own functions and migrations
# on dev, and on main it is the gate before production. GitHub Actions still runs everything else.
if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
  echo "== Live database tests: skipped here, Cloudflare's build runs them =="
else
  npm run test:rls
fi

if [ "$BRANCH" = "main" ]; then
  bash scripts/supabase-deploy.sh production
  echo "== Build for production (triptab.org) =="
  export VITE_SUPABASE_URL="$PROD_SUPABASE_URL" VITE_SUPABASE_PUBLISHABLE_KEY="$PROD_SUPABASE_KEY" VITE_POSTHOG_KEY="$PROD_POSTHOG_KEY"
  npm run build
else
  echo "== Build a Preview, against TripTab dev (branch: ${BRANCH:-none}) =="
  npm run build -- --mode preview
fi
