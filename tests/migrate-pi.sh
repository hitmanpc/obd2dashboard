#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export HOME="$sandbox" PATH="$sandbox:$PATH" LOG="$sandbox/log"
target="$HOME/Documents/obd2dashboard"
cat >"$sandbox/docker" <<'MOCK'
#!/bin/bash
echo "$*" >>"$LOG"
if [[ $1 == inspect && "$*" == *State.Running* ]]; then echo true; fi
if [[ $* == *" config --environment" ]]; then grep '^OBD_MODE=' .env; fi
if [[ $* == *" run --rm -T check" && ${FAIL:-} == telemetry ]]; then exit 1; fi
if [[ $* == *" build" && ${FAIL:-} == build ]]; then exit 1; fi
MOCK
ln -s /bin/true "$sandbox/curl"
chmod +x "$sandbox/docker"
git init -q -b main "$sandbox/source"
cp migrate-pi.sh deploy-pi.sh "$sandbox/source"
git -C "$sandbox/source" add .
git -C "$sandbox/source" -c user.name=test -c user.email=test@example.org commit -qm migration
git clone -q "$sandbox/source" "$target"
git -C "$target" switch -qc previous
echo 'OBD_DEVICE=/dev/ttyACM0' > "$target/.env"
run() { bash "$sandbox/source/migrate-pi.sh" "$@"; }
for failure in build telemetry; do
    : > "$LOG"
    if FAIL=$failure run migrate-emulator; then exit 1; fi
    test "$(git -C "$target" branch --show-current)" = previous
    test "$(cat "$target/.env")" = OBD_DEVICE=/dev/ttyACM0
    if [[ $failure == build ]]; then
        if grep -q '^stop ' "$LOG"; then exit 1; fi
    else
        grep -q '^start elm327Emulator_test' "$LOG"
    fi
    sleep 1
done
: > "$LOG"
run migrate-emulator
test "$(grep -c ' build$' "$LOG")" = 1
grep -q 'emulator.yml up --no-build --pull never' "$LOG"
grep -q 'emulator.yml run --rm -T check' "$LOG"
if sed -n '/^stop elm327Emulator_test/,$p' "$LOG" | grep -Eq ' (build|pull)( |$)'; then exit 1; fi
test "$(git -C "$target" branch --show-current)" = main
grep -qx OBD_MODE=emulator "$target/.env"
grep -qx OBD_DEVICE=/dev/ttyACM0 "$target/.env"
if run migrate-emulator; then exit 1; fi
run restore-tests
test "$(git -C "$target" branch --show-current)" = previous
test "$(cat "$target/.env")" = OBD_DEVICE=/dev/ttyACM0
