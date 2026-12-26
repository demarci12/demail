#!/bin/sh
# Exercise only the committed app. Never load the developer checkout's .env.local.
set -eu
revision=$(git rev-parse HEAD)
check_candidate() {
  if [ "$revision" != "$(git rev-parse HEAD)" ] || [ -n "$(git status --porcelain -- . ../.github/workflows/demail-next.yml)" ]; then
    echo "Expected a clean Demail candidate at $revision" >&2
    exit 1
  fi
}
check_candidate
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
git archive --output="$fixture/app.tar" "$revision"
mkdir "$fixture/app"
tar -xf "$fixture/app.tar" -C "$fixture/app"
(
  cd "$fixture/app"
  for file in .env .env.*; do
    if [ -e "$file" ] && [ "$file" != .env.example ]; then
      echo "Unexpected environment file in candidate" >&2
      exit 1
    fi
  done
  # Some pnpm installations provide a shell launcher without an executable bit.
  launcher=$(command -v pnpm)
  if [ -x "$launcher" ]; then set -- "$launcher"; else set -- sh "$launcher"; fi
  env -i HOME="$HOME" PATH="$PATH" "$@" install --offline --frozen-lockfile
  env -i HOME="$fixture" PATH="$PATH" sh scripts/test-hooks.sh
  env -i HOME="$fixture" PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_SUPABASE_URL=https://example.invalid NEXT_PUBLIC_SUPABASE_ANON_KEY=ci-placeholder \
    NEXT_PUBLIC_APP_URL=https://example.invalid node node_modules/next/dist/bin/next build
  env -i HOME="$fixture" PATH="$PATH" node scripts/smoke-build.mjs "$revision"
)
check_candidate
echo "Build and smoke checks passed for $revision"
