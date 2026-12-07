#!/usr/bin/env bash
# One-time EAS setup for the test APK. Run after `npx eas-cli login`.
#  1. Links this app to an Expo project (writes extra.eas.projectId into app.json,
#     which push notifications need).
#  2. Copies the public values from .env into the EAS "preview" environment, since
#     .env is not uploaded to the build server.
#  3. Stores the Google Maps key as a sensitive EAS variable (prompted, not echoed).
set -euo pipefail
cd "$(dirname "$0")/.."
EAS="npx -y eas-cli@latest"

$EAS whoami >/dev/null || { echo "Run: npx eas-cli login"; exit 1; }
$EAS init

set -a; source .env; set +a
for name in EXPO_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY; do
  $EAS env:set --name "$name" --value "${!name}" --environment preview --visibility plaintext
done

read -r -s -p "Google Maps Android API key (Enter to skip): " maps; echo
if [ -n "$maps" ]; then
  $EAS env:set --name GOOGLE_MAPS_API_KEY --value "$maps" --environment preview --visibility sensitive
fi

echo "Done. Build the APK with: npx eas-cli build -p android --profile preview"
