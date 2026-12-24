#!/usr/bin/env bash
# Runs the click-throughs one at a time against the dev server, tries a failure once more, and ends
# with a list of what passed and failed. .github/workflows/click-throughs.yml runs it.
#
# FLOWS names some flows ("ask-flow span-flow"); empty runs everything in npm run e2e.
# OUT is where each flow's log and screenshots go (never docs/screenshots). PAUSE is the seconds
# between flows, which TripTab dev needs (AGENTS.md, rule 13).
set -uo pipefail
cd "$(dirname "$0")/.."
OUT="${OUT:-$(mktemp -d)}"
PAUSE="${PAUSE:-10}"
[ -n "${FLOWS:-}" ] || { [ -f e2e/.run-list ] && FLOWS="$(cat e2e/.run-list)"; }
[ -n "${FLOWS:-}" ] || FLOWS="$(node -p "require('./package.json').scripts.e2e.match(/e2e\/[\w-]+(?=\.cjs)/g).map((f) => f.slice(4)).join(' ')")"
mkdir -p "$OUT/shots"
export E2E_SHOTS="$OUT/shots"

passed=() again=() failed=()
for f in $FLOWS; do
  for try in 1 2; do
    log="$OUT/$f.$try.log"
    start=$SECONDS
    if timeout 600 node "e2e/$f.cjs" > "$log" 2>&1; then result=ok; else result="failed ($?)"; fi
    echo "::group::$f, try $try: $result, $((SECONDS - start)) s"; tail -c 6000 "$log"; echo "::endgroup::"
    sleep "$PAUSE"
    [ "$result" = ok ] && break
  done
  if [ "$result" != ok ]; then failed+=("$f"); elif [ "$try" = 2 ]; then again+=("$f"); else passed+=("$f"); fi
done

{
  echo "Passed (${#passed[@]}): ${passed[*]-}"
  echo "Passed on the second try (${#again[@]}): ${again[*]-}"
  echo "Failed (${#failed[@]}): ${failed[*]-}"
} | tee "$OUT/summary.txt" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
[ "${#failed[@]}" = 0 ]
