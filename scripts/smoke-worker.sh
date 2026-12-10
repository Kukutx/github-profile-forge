#!/usr/bin/env bash
set -euo pipefail
# A server already on the port would answer instead of this build.
if curl -s -o /dev/null --max-time 2 http://127.0.0.1:8791/; then
  echo 'Port 8791 is already in use; stop the other server first' >&2
  exit 1
fi
# Start wrangler in its own process group, so cleanup reaches workerd and esbuild too.
if command -v setsid >/dev/null 2>&1; then
  setsid npx wrangler dev --local --port 8791 --var GITHUB_TOKEN:smoke-test-invalid > .wrangler-smoke.log 2>&1 &
else
  npx wrangler dev --local --port 8791 --var GITHUB_TOKEN:smoke-test-invalid > .wrangler-smoke.log 2>&1 &
fi
pid=$!
stop() {
  if [ -r "/proc/$pid/winpid" ]; then
    # Git Bash on Windows: end the whole Windows process tree.
    taskkill //T //F //PID "$(cat "/proc/$pid/winpid")" >/dev/null 2>&1 || true
  else
    kill -TERM -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true
  fi
  cat .wrangler-smoke.log
}
trap stop EXIT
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
# With an invalid token GitHub turns the request away (401, a refusal or a rate limit), or is itself down
# (502): any answer from GitHub proves the request left the Workers runtime, where a fetch option it
# refuses fails it before that ("request failed or timed out"). Needs network access to api.github.com.
# The locale is spelled as READMEs often do: matching zh_Hant to zh-TW needs the runtime's Intl data, and
# a refusal would come back as a 400 before GitHub is asked.
curl -s 'http://127.0.0.1:8791/api/stats?username=test&locale=zh_Hant&theme=auto' -o /tmp/pf-stats -w '%{http_code}' > /tmp/pf-stats-code
if ! grep -qE '^50[23]$' /tmp/pf-stats-code ||
  ! grep -qE 'rejected the server token|refused the request|rate limited|GitHub API unavailable' /tmp/pf-stats; then
  echo "Data card did not reach GitHub: HTTP $(cat /tmp/pf-stats-code), $(grep -o '<title>[^<]*' /tmp/pf-stats | head -1)" >&2
  exit 1
fi
test "$(curl -s -o /dev/null -w '%{http_code}' 'http://127.0.0.1:8791/api/laundry?seed=2')" = 422
# The gallery's address takes a language as images do and moves to its canonical spelling.
test "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' 'http://127.0.0.1:8791/?locale=zh_cn')" = \
  '302 http://127.0.0.1:8791/?locale=zh-CN'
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
