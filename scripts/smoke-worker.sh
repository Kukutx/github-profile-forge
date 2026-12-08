#!/usr/bin/env bash
set -euo pipefail
npx wrangler dev --local --port 8791 > .wrangler-smoke.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; cat .wrangler-smoke.log' EXIT
for i in $(seq 1 40); do
  if curl -fsS http://127.0.0.1:8791/health >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -fsS http://127.0.0.1:8791/health | grep -q '"ok":true'
curl -fsS http://127.0.0.1:8791/api/components | grep -q '"id":"laundry"'
curl -fsS -D /tmp/pf-headers 'http://127.0.0.1:8791/api/laundry?format=png' -o /tmp/pf-laundry.png
grep -qi 'content-type: image/png' /tmp/pf-headers
test "$(od -An -tx1 -N8 /tmp/pf-laundry.png | tr -d ' \n')" = '89504e470d0a1a0a'
curl -fsS 'http://127.0.0.1:8791/api/typing?motion=false' | grep -q '<svg'
test "$(curl -s -o /dev/null -w '%{http_code}' 'http://127.0.0.1:8791/api/stats?username=test')" = 503
test "$(curl -s -o /dev/null -w '%{http_code}' 'http://127.0.0.1:8791/api/laundry?seed=2')" = 422
for file in public/generated/*; do
  name="$(basename "$file")"
  component="${name%-*}"
  theme_format="${name##*-}"
  theme="${theme_format%.*}"
  format="${theme_format##*.}"
  curl -fsS "http://127.0.0.1:8791/api/$component?theme=$theme&format=$format" -o /tmp/pf-asset-check
  cmp "$file" /tmp/pf-asset-check
done
echo 'Worker HTTP smoke tests passed; all pre-rendered assets match their built bytes'
