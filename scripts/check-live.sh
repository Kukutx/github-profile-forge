#!/usr/bin/env bash
# Checks a deployed service: /health reports the expected version (and Worker version id, when given and
# reported) and, when a GitHub token is configured, a data card renders without an error.
# Usage: bash scripts/check-live.sh <url> <version> [username]
# Optional environment: EXPECT_VERSION_ID (the Worker version just deployed), REQUIRE_PROFILE=true (fail
# instead of skipping the data cards when /health says no GitHub token is configured).
set -euo pipefail
url="${1%/}"
want="$2"
user="${3:-octocat}"
expect_id="${EXPECT_VERSION_ID:-}"
if [ -z "$url" ]; then
  echo 'No URL to check: pass the service URL (or set the DEPLOY_URL repository variable)' >&2
  exit 1
fi
field() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const v=JSON.parse(s)[process.argv[1]];process.stdout.write(v===undefined?'':String(v))}catch{}})" "$1"; }

# A new version can take a few seconds to reach every location.
version=''
live_id=''
for _ in $(seq 1 12); do
  health="$(curl -fsS --max-time 20 -H 'Cache-Control: no-cache' "$url/health" || true)"
  version="$(printf '%s' "$health" | field version)"
  live_id="$(printf '%s' "$health" | field versionId)"
  if [ "$version" = "$want" ] && { [ -z "$expect_id" ] || [ -z "$live_id" ] || [ "$live_id" = "$expect_id" ]; }; then
    break
  fi
  sleep 5
done
if [ "$version" != "$want" ]; then
  echo "$url/health reports version '${version:-nothing}', expected $want" >&2
  exit 1
fi
if [ -n "$expect_id" ] && [ -n "$live_id" ] && [ "$live_id" != "$expect_id" ]; then
  echo "$url/health reports Worker version $live_id, expected $expect_id" >&2
  exit 1
fi
if [ "$(printf '%s' "$health" | field profileAvailable)" != true ]; then
  if [ "${REQUIRE_PROFILE:-false}" = true ]; then
    echo "$url/health says no GitHub token is configured, but one was before this deploy" >&2
    exit 1
  fi
  echo "Live: $url $want (no GitHub token configured, data cards not checked)"
  exit 0
fi

# GitHub itself can be slow for a moment: a few tries. `v` is ignored by the service and bypasses caches.
body="$(mktemp)"
code=''
for i in $(seq 1 6); do
  code="$(curl -s --max-time 40 -o "$body" -w '%{http_code}' "$url/api/stats?username=$user&v=$want-$i-$RANDOM" || true)"
  if [ "$code" = 200 ] && ! grep -q 'ProfileForge error' "$body"; then
    echo "Live: $url $want, data cards render"
    exit 0
  fi
  sleep 10
done
echo "The stats card failed: HTTP $code $(grep -o 'ProfileForge error: [^<]*' "$body" | head -1)" >&2
exit 1
