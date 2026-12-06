#!/usr/bin/env bash
# One-time Stripe test-mode setup. Run it yourself: keys are typed into hidden
# prompts and go straight to Supabase secrets; nothing is printed or saved to git.
#   1. stores STRIPE_SECRET_KEY in Supabase secrets
#   2. creates the webhook endpoint in Stripe and stores its signing secret
#   3. writes the publishable key to .env (gitignored) for the app
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT_REF="wnwtxngqzxouookcfvgd"
WEBHOOK_URL="https://${PROJECT_REF}.supabase.co/functions/v1/stripe-webhook"

echo "Stripe dashboard → Test mode → Developers → API keys."
read -rsp "Paste the Secret key (sk_test_...): " SK; echo
[[ "$SK" == sk_test_* ]] || { echo "That is not a test secret key (must start with sk_test_)."; exit 1; }
read -rp "Paste the Publishable key (pk_test_...): " PK
[[ "$PK" == pk_test_* ]] || { echo "That is not a test publishable key (must start with pk_test_)."; exit 1; }

echo "Creating the webhook endpoint in Stripe..."
RESPONSE=$(curl -sS https://api.stripe.com/v1/webhook_endpoints -u "${SK}:" \
  -d url="$WEBHOOK_URL" \
  -d "enabled_events[]=payment_intent.succeeded" \
  -d "enabled_events[]=payment_intent.payment_failed" \
  -d description="InstaSupply order payments")
WHSEC=$(printf '%s' "$RESPONSE" | python3 -c 'import sys,json; d=json.load(sys.stdin); print(d.get("secret",""))')
if [[ "$WHSEC" != whsec_* ]]; then
  echo "Stripe refused the webhook:"
  printf '%s' "$RESPONSE" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("error",{}).get("message","unknown error"))'
  exit 1
fi

echo "Saving secrets to Supabase..."
# Via a private temp file, so the keys never appear in the process list.
TMP=$(mktemp); chmod 600 "$TMP"; trap 'rm -f "$TMP"' EXIT
printf 'STRIPE_SECRET_KEY=%s\nSTRIPE_WEBHOOK_SECRET=%s\n' "$SK" "$WHSEC" > "$TMP"
supabase secrets set --remote="$PROJECT_REF" --env-file "$TMP" --yes >/dev/null

python3 - "$PK" <<'PY'
import re, sys
pk = sys.argv[1]
s = open('.env').read()
line = f'EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY={pk}'
s = re.sub(r'^EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=.*$', line, s, flags=re.M) if 'EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=' in s else s.rstrip('\n') + '\n' + line + '\n'
open('.env', 'w').write(s)
PY

unset SK WHSEC
echo "Done. Stripe secrets are in Supabase, the webhook points at $WEBHOOK_URL,"
echo "and the publishable key is in .env."
