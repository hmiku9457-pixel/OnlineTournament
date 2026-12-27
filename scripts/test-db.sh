set -euo pipefail
[[ "${DATABASE_URL:-}" =~ ^postgres(ql)?://postgres(:[^@]+)?@127\.0\.0\.1:[0-9]+/tournament_ci$ ]] || { echo "Disposable tournament_ci database required"; exit 1; }
export ONLINE_SQL_FIXTURES=$(mktemp)
export WORKSPACE_FIXTURE=$(mktemp)
trap 'rm -f "$ONLINE_SQL_FIXTURES" "$WORKSPACE_FIXTURE"' EXIT
sql() { psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f "$1"; }
sql supabase/tests/ci_auth_stub.sql
for file in supabase/migrations/*.sql; do
  if [[ "$file" == *"_event_workspaces.sql" ]]; then
    sql supabase/tests/online_revision_api.sql
    sql supabase/tests/online_scoring.sql
    node_modules/.bin/vitest run tests/remoteTournamentStorage.test.ts
    node scripts/replay-online-sql-fixtures.mjs
    CI=true node scripts/online-read-load.mjs
  fi
  sql "$file"
done
if test -f supabase/tests/event_workspaces.sql; then sql supabase/tests/event_workspaces.sql; fi
sql supabase/tests/ep2_hall.sql

node_modules/.bin/vitest run tests/workspace.test.ts
node scripts/replay-workspace.mjs

if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  bash scripts/test-supabase-ci.sh
fi
