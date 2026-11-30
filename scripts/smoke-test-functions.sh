#!/usr/bin/env bash
# Smoke test for EDU-US Supabase Edge Functions after deployment.
# Validates both security rejections (401/403) and authorized happy paths (200).
#
# Required env vars:
#   SUPABASE_URL              e.g. https://<project-ref>.supabase.co
#   SUPABASE_PUBLISHABLE_KEY  e.g. sb_publishable_... (or legacy anon key)
#
# Optional env vars (enable additional checks):
#   CRON_SECRET               Shared secret for process-reminders & process-event-reminders
#   TEST_OPPORTUNITY_ID       Published opportunity UUID for opportunity-ai-chat streaming check
#   USER_JWT                  Authenticated user JWT (role=user) to verify IDOR/role guards

set -euo pipefail

SUPABASE_URL="${SUPABASE_URL:-}"
SUPABASE_PUBLISHABLE_KEY="${SUPABASE_PUBLISHABLE_KEY:-}"
CRON_SECRET="${CRON_SECRET:-}"
TEST_OPPORTUNITY_ID="${TEST_OPPORTUNITY_ID:-}"
USER_JWT="${USER_JWT:-}"

if [[ -z "$SUPABASE_URL" || -z "$SUPABASE_PUBLISHABLE_KEY" ]]; then
  echo "Usage:"
  echo "  SUPABASE_URL=https://<ref>.supabase.co \\"
  echo "  SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \\"
  echo "  [CRON_SECRET=...] [TEST_OPPORTUNITY_ID=...] [USER_JWT=...] \\"
  echo "  ./scripts/smoke-test-functions.sh"
  exit 1
fi

BASE_URL="${SUPABASE_URL%/}/functions/v1"
PASS_COUNT=0
FAIL_COUNT=0

check_status() {
  local name="$1"
  local expected="$2"
  local actual="$3"

  if [[ "$actual" == "$expected" ]]; then
    echo "  [PASS] $name (HTTP $actual)"
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    echo "  [FAIL] $name (expected HTTP $expected, got HTTP $actual)"
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

echo "==> Running Edge Functions smoke tests against: $BASE_URL"
echo ""

echo "1. Unauthorized access rejections (expect 401)"
code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/process-reminders")
check_status "process-reminders without secret" "401" "$code"

code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/process-event-reminders")
check_status "process-event-reminders without secret" "401" "$code"

code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/send-confirmation-email" \
  -H "Content-Type: application/json" -d '{}')
check_status "send-confirmation-email without webhook secret" "401" "$code"

code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/delete-image" \
  -H "Content-Type: application/json" \
  -d '{"imageUrl":"https://res.cloudinary.com/demo/image/upload/sample.jpg"}')
check_status "delete-image without auth" "401" "$code"

code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/upload-image")
check_status "upload-image without auth" "401" "$code"

code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/create-reminder" \
  -H "Content-Type: application/json" \
  -d '{"opportunityId":"00000000-0000-0000-0000-000000000000"}')
check_status "create-reminder without auth" "401" "$code"

echo ""
echo "2. Internal cron endpoints with CRON_SECRET"
if [[ -n "$CRON_SECRET" ]]; then
  for fn in process-reminders process-event-reminders; do
    tmp_body="$(mktemp)"
    code=$(curl -s -o "$tmp_body" -w "%{http_code}" -X POST "$BASE_URL/$fn" \
      -H "x-cron-secret: $CRON_SECRET")
    check_status "$fn with valid CRON_SECRET" "200" "$code"

    if grep -qE '"email"[[:space:]]*:' "$tmp_body"; then
      echo "  [FAIL] $fn response contains raw email field (PII leak)"
      FAIL_COUNT=$((FAIL_COUNT + 1))
    else
      echo "  [PASS] $fn response contains no raw email PII"
      PASS_COUNT=$((PASS_COUNT + 1))
    fi
    rm -f "$tmp_body"
  done
else
  echo "  [SKIP] Set CRON_SECRET to test process-reminders and process-event-reminders"
fi

echo ""
echo "3. Public AI chat endpoint (opportunity-ai-chat)"
if [[ -n "$TEST_OPPORTUNITY_ID" ]]; then
  tmp_body="$(mktemp)"
  code=$(curl -s --max-time 25 -o "$tmp_body" -w "%{http_code}" -X POST "$BASE_URL/opportunity-ai-chat" \
    -H "Content-Type: application/json" \
    -H "apikey: $SUPABASE_PUBLISHABLE_KEY" \
    -d "{\"opportunityId\":\"$TEST_OPPORTUNITY_ID\",\"question\":\"Resumen breve\"}")
  check_status "opportunity-ai-chat with publishable key" "200" "$code"

  if grep -q '^data:' "$tmp_body"; then
    echo "  [PASS] opportunity-ai-chat returned SSE stream"
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    echo "  [FAIL] opportunity-ai-chat did not return expected SSE data frames"
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
  rm -f "$tmp_body"
else
  echo "  [SKIP] Set TEST_OPPORTUNITY_ID=<published-uuid> to test opportunity-ai-chat"
fi

echo ""
echo "4. Authenticated user guard checks (IDOR & role enforcement)"
if [[ -n "$USER_JWT" ]]; then
  code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/create-reminder" \
    -H "Content-Type: application/json" \
    -H "apikey: $SUPABASE_PUBLISHABLE_KEY" \
    -H "Authorization: Bearer $USER_JWT" \
    -d '{"userId":"00000000-0000-0000-0000-000000000000","opportunityId":"00000000-0000-0000-0000-000000000000","reminderTypes":["7"]}')
  check_status "create-reminder rejects mismatched userId (IDOR)" "403" "$code"

  code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/delete-image" \
    -H "Content-Type: application/json" \
    -H "apikey: $SUPABASE_PUBLISHABLE_KEY" \
    -H "Authorization: Bearer $USER_JWT" \
    -d '{"imageUrl":"https://res.cloudinary.com/demo/image/upload/sample.jpg"}')
  check_status "delete-image rejects non-admin/editor user" "403" "$code"
else
  echo "  [SKIP] Set USER_JWT=<regular-user-jwt> to test IDOR and role rejections"
fi

echo ""
echo "==> Summary: $PASS_COUNT passed, $FAIL_COUNT failed"
if [[ "$FAIL_COUNT" -gt 0 ]]; then
  exit 1
fi
