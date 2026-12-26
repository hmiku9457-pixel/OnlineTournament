set -eu
pids=()
trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT
start() {
  port=$1; shift
  "$@" --host 127.0.0.1 --port "$port" --strictPort &
  pids+=("$!")
  for attempt in {1..60};do
    if curl -fsS "http://127.0.0.1:$port/" >/dev/null; then return;fi
    sleep 1
  done
  exit 1
}
start 4173 node_modules/.bin/vite
start 4174 env VITE_LEGACY_SMOKE=1 VITE_SUPABASE_URL=https://online-smoke.supabase.co VITE_SUPABASE_ANON_KEY=smoke-public-key node_modules/.bin/vite
start 4175 node_modules/.bin/vite preview
node scripts/creation-browser-smoke.mjs &
creation=$!
node scripts/online-browser-smoke.mjs
node scripts/ep17-browser.mjs
wait "$creation"
npm run test:offline
