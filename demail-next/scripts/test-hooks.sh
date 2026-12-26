#!/bin/sh
# Exercise Git's hooks in an isolated repository. No remote, credentials or application services.
set -eu
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
mkdir -p "$fixture/demail-next/scripts" "$fixture/bin"
cp -R scripts/hooks scripts/install-hooks.sh scripts/verify.mjs "$fixture/demail-next/scripts/"
cd "$fixture"
fixture=$(pwd -P)
git init -q -b main
git config user.name Fixture
git config user.email fixture@example.invalid
echo .verification/ > demail-next/.gitignore
echo '{"scripts":{"verify":"node scripts/verify.mjs"}}' > demail-next/package.json
for tool in tsc eslint vitest; do
  printf '%s\n' '#!/bin/sh' 'test "$0" != "$FAIL_TOOL"' > "bin/$tool"
  chmod +x "bin/$tool"
done
export PATH="$fixture/bin:$PATH"
sh demail-next/scripts/install-hooks.sh
sh demail-next/scripts/install-hooks.sh
git add demail-next
git commit -qm baseline
base=$(git rev-parse HEAD)
git update-ref refs/remotes/origin/main "$base"
printf 'trailing space \n' > demail-next/change
git add demail-next/change
if git commit -qm invalid 2>/dev/null; then echo "Whitespace was accepted"; exit 1; fi
echo clean > demail-next/change
git add demail-next/change
git commit -qm change
sha=$(git rev-parse HEAD)
simulate_push() {
  echo "refs/heads/main $sha refs/heads/main $base" | .git/hooks/pre-push > "$fixture/check.log"
}
expect_result() {
  node -e 'const r = require("./demail-next/.verification/result.json"); if (r.commit !== process.argv[1] || r.status !== process.argv[2]) process.exit(1)' "$sha" "$1"
}
simulate_push
expect_result verified
export FAIL_TOOL="$fixture/bin/eslint"
if simulate_push; then echo "Failed lint was accepted"; exit 1; fi
expect_result failed
unset FAIL_TOOL
echo dirty >> demail-next/change
if simulate_push; then echo "Draft was accepted"; exit 1; fi
expect_result draft
echo "custom" > .git/hooks/pre-push
if sh demail-next/scripts/install-hooks.sh 2>/dev/null; then exit 1; fi
grep -qx custom .git/hooks/pre-push
echo "Hook checks passed"
