#!/usr/bin/env bash
set -euo pipefail

# No arguments is the existing full release gate. Select suites only for development.
if (( $# == 0 )); then set -- creation online ep17 offline; fi
for suite in "$@"; do
  case "$suite" in creation|online|ep17|offline) ;; *) echo "Unknown browser suite: $suite" >&2; exit 2;; esac
done
wanted() { local pick=$1; shift; for suite in "$@"; do [[ "$suite" == "$pick" ]] && return 0; done; return 1; }
pids=()
cleanup() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
}
trap cleanup EXIT
start() {
  local port=$1; shift
  if curl -fsS --max-time 1 "http://127.0.0.1:$port/" >/dev/null 2>&1; then
    echo "Port $port already serves an application. Stop it before running browser tests." >&2
    return 1
  fi
  mkdir -p test-reports
  local logdir
  logdir=$(mktemp -d "test-reports/server-$port-XXXXXX")
  "$@" --host 127.0.0.1 --port "$port" --strictPort >"$logdir/output.log" 2>&1 &
  local pid=$!
  pids+=("$pid")
  for attempt in {1..60}; do
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    if curl -fsS --max-time 1 "http://127.0.0.1:$port/" >/dev/null 2>&1; then return; fi
    sleep 1
  done
  echo "Browser test server failed on port $port ($logdir/output.log)" >&2
  tail -n 25 "$logdir/output.log" >&2
  return 1
}

if wanted creation "$@" || wanted ep17 "$@"; then start 4173 node_modules/.bin/vite; fi
if wanted online "$@"; then start 4174 env VITE_LEGACY_SMOKE=1 VITE_SUPABASE_URL=https://online-smoke.supabase.co VITE_SUPABASE_ANON_KEY=smoke-public-key node_modules/.bin/vite; fi
if wanted offline "$@"; then start 4175 node_modules/.bin/vite preview; fi

run_suite() {
  local suite=$1 script=$2
  node scripts/test-run.mjs step "browser-$suite" node "$script"
}

# Keep the existing independent creation run in parallel. Observe its exit
# status even if another suite fails, so a failed assertion cannot be masked.
creation=
if wanted creation "$@"; then
  run_suite creation scripts/creation-browser-smoke.mjs &
  creation=$!
  pids+=("$creation")
fi
status=0
if wanted online "$@"; then run_suite online scripts/online-browser-smoke.mjs || status=$?; fi
if (( status == 0 )) && wanted ep17 "$@"; then run_suite ep17 scripts/ep17-browser.mjs || status=$?; fi
if (( status == 0 )) && wanted offline "$@"; then run_suite offline scripts/offline-browser-smoke.mjs || status=$?; fi
if [[ -n "$creation" ]]; then wait "$creation" || status=$?; fi
exit "$status"
