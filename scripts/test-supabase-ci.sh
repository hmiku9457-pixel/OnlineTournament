#!/usr/bin/env bash
# Run only in a disposable Actions runner. No linked project or hosted credentials.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && -n "${RUNNER_TEMP:-}" ]] || exit 1
scratch=$(mktemp -d)
mkdir "$scratch/supabase"
cp -R supabase/migrations "$scratch/supabase/"
sed "s/^project_id = .*/project_id = \"ep17-${GITHUB_RUN_ID}\"/" supabase/config.toml >"$scratch/supabase/config.toml"
printf "\n[auth.email]\nenable_confirmations = false\n" >>"$scratch/supabase/config.toml"
curl -fsSL --retry 3 https://github.com/supabase/cli/releases/download/v3.8.0/supabase_linux_amd64.tar.gz -o "$scratch/cli.tar.gz"
echo "2400039a779e802bd6b347e153162b6bc22e9961d160e3fabe14d032a9dffc96  $scratch/cli.tar.gz" | sha256sum -c -
tar -xzf "$scratch/cli.tar.gz" -C "$scratch" supabase --transform='s,^supabase$,cli,'
sb() { "$scratch/cli" --workdir "$scratch" "$@"; }
trap 'sb stop --no-backup >/dev/null 2>&1 || true; rm -rf "$scratch"' EXIT
sb start -x studio,analytics,vector,edge-runtime,storage-api,imgproxy,realtime,supavisor,postgres-meta,inbucket >"$scratch/start.log"
LOCAL_TEST_KEY=$(sb status -o json | jq -er .ANON_KEY) node scripts/supabase-local.mjs
