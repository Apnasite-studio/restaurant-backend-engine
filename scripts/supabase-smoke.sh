#!/usr/bin/env bash
set -euo pipefail
# Refuse remote resources. The smoke test provisions disposable auth users.
local_env="$(supabase status -o env)"
eval "$local_env"
if [[ "$API_URL" != http://127.0.0.1:* && "$API_URL" != http://localhost:* ]]; then
  echo 'The smoke test requires the local Supabase CLI stack.' >&2
  exit 1
fi
export NEXT_PUBLIC_SUPABASE_URL="$API_URL"
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="${PUBLISHABLE_KEY:-$ANON_KEY}"
export SUPABASE_TEST_ADMIN_KEY="${SECRET_KEY:-$SERVICE_ROLE_KEY}"
export SUPABASE_DB_URL="$DB_URL"
npm run build
node node_modules/next/dist/bin/next start -p 3101 -H 127.0.0.1 > /tmp/restaurant-engine-next.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; cat /tmp/restaurant-engine-next.log' EXIT
for attempt in {1..30}; do
  if curl -fsS http://127.0.0.1:3101/sign-in > /dev/null 2>&1; then
    node scripts/supabase-smoke.mjs
    exit 0
  fi
  sleep 1
done
exit 1
