#!/usr/bin/env bash
set -euo pipefail
# Exercise install, update and failure paths without touching a Docker daemon or Pi.
cd "$(dirname "$0")/.."
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export HOME="$sandbox/home" PATH="$sandbox:$PATH" LOG="$sandbox/log"
mkdir -p "$HOME"
cat > "$sandbox/docker" <<'MOCK'
#!/bin/bash
echo "$@" >>"$LOG"
[[ "$*" == "compose version" || "$*" == "compose -f docker-compose.prod.yml "* || "$*" == "compose -f docker-compose.emulator.yml "* ]] || exit 3
if [[ "$*" == *" config --environment" ]]; then echo "OBD_MODE=${OBD_MODE:-vehicle}"; fi
if [[ "$*" == *" run --rm -T check" && ${FAIL:-} == telemetry ]]; then exit 1; fi
if [[ "$*" == *" up "* && ${FAIL:-} == up ]]; then exit 1; fi
MOCK
cat > "$sandbox/curl" <<'MOCK'
#!/bin/bash
echo "$@" >>"$LOG"
if [[ "$*" == *8000/health && ${FAIL:-} == health ]]; then exit 22; fi
if [[ "$*" == *3000/* && ${FAIL:-} == frontend ]]; then exit 22; fi
MOCK
chmod +x "$sandbox/docker" "$sandbox/curl"
git init --quiet -b main "$sandbox/repo"
cp deploy-pi.sh "$sandbox/repo"
git -C "$sandbox/repo" add deploy-pi.sh
git -C "$sandbox/repo" -c user.name=test -c user.email=test@example.org commit --quiet -m installer
export GIT_CONFIG_GLOBAL="$sandbox/gitconfig"
git config --global url."file://$sandbox/repo".insteadOf "https://github.com/hitmanpc/obd2dashboard.git"
bash deploy-pi.sh
test -f "$HOME/Documents/obd2dashboard/deploy-pi.sh"
bash -s -- --force-recreate < deploy-pi.sh
grep -q -- '--force-recreate' "$LOG"
IMAGE_TAG=stable bash deploy-pi.sh --local
grep -q 'prod.yml pull' "$LOG"
grep -q 'prod.yml run --rm -T check' "$LOG"
grep -q 'emulator.yml stop obd_emulator' "$LOG"
: > "$LOG"
OBD_MODE=emulator bash deploy-pi.sh --local
grep -q 'emulator.yml build' "$LOG"
if OBD_MODE=vehicle bash deploy-pi.sh --local --prebuilt-emulator; then exit 1; fi
grep -q 'emulator.yml up ' "$LOG"
grep -q 'emulator.yml run --rm -T check' "$LOG"
if grep -q 'prod.yml up ' "$LOG"; then exit 1; fi
if OBD_MODE=invalid bash deploy-pi.sh --local; then exit 1; fi
if OBD_MODE=emulator IMAGE_TAG=stable bash deploy-pi.sh --local; then exit 1; fi
for fail in up health frontend telemetry; do
  : > "$LOG"
  if FAIL=$fail bash deploy-pi.sh --local > "$sandbox/output" 2>&1; then exit 1; fi
  grep -q 'Deployment failed' "$sandbox/output"
  grep -q 'logs --tail' "$LOG"
  echo "Failure propagated for $fail"
done
