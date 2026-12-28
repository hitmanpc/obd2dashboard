#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export HOME="$sandbox" PATH="$sandbox:$PATH" LOG="$sandbox/log"
target="$HOME/Documents/obd2dashboard"
backup="$HOME/.local/state/obd2dashboard/test-install"
legacy="elm327Emulator_test obd_backend_test react_frontend_test"
export legacy
echo previous > "$HOME/stack"
cat >"$sandbox/docker" <<'MOCK'
#!/bin/bash
set -eu
echo "$*" >>"$LOG"
stack=$(cat "$HOME/stack")
last=${!#}
case "$*" in
    inspect*State.Running*)
        [[ $stack == previous ]] && echo true || echo false ;;
    inspect*Image*)
        for name in $legacy; do echo "/$name sha256:fixture-$name unless-stopped"; done ;;
    "stop $legacy")
        [[ $stack == previous ]]
        echo stopped > "$HOME/stack" ;;
    "start $legacy")
        [[ $stack == stopped ]]
        echo previous > "$HOME/stack" ;;
    "compose -f docker-compose.prod.yml config --environment")
        grep '^OBD_MODE=' .env ;;
    "compose -f docker-compose.emulator.yml config") echo 'name: pi' ;;
    "image inspect"*) cat "$HOME/image-${last##*-}" 2>/dev/null ;;
    *"pull registry/app/pi-"*)
        [[ $stack == previous && ${FAIL:-} != download ]]
        name=${last##*-}; echo "${name#*:}" > "$HOME/image-$name" ;;
    "tag registry/app/pi-"*) cp "$HOME/image-${2##*-}" "$HOME/image-${3##*-}" ;;
    "rmi registry/app/pi-"*) rm "$HOME/image-${2##*-}" ;;
    "compose -f docker-compose.emulator.yml build"|"compose -f docker-compose.emulator.yml build obd_emulator"|"compose -f docker-compose.emulator.yml pull check")
        [[ $stack == previous ]]
        [[ $* != *" ${FAIL:-none}" ]] ;;
    "compose -f docker-compose.emulator.yml up "*)
        [[ $stack == stopped && ${FAIL:-} != up ]]
        echo permanent > "$HOME/stack" ;;
    "compose -f docker-compose.emulator.yml run --rm -T check")
        [[ $stack == permanent && ${FAIL:-} != telemetry ]] ;;
    "compose -f docker-compose.emulator.yml stop")
        [[ $stack == permanent || $stack == stopped ]]
        echo stopped > "$HOME/stack" ;;
    "compose version"|inspect*|ps*|*" ps"*|*" logs "*) ;;
    *) echo "Unexpected Docker command: $*" >&2; exit 1 ;;
esac
MOCK
ln -s /bin/true "$sandbox/curl"
# Force all archive timestamps to collide, even on a slow runner.
printf '#!/bin/bash\necho 1234567890\n' > "$sandbox/date"
chmod +x "$sandbox/docker" "$sandbox/date"
git init -q -b main "$sandbox/source"
cp migrate-pi.sh deploy-pi.sh "$sandbox/source"
git -C "$sandbox/source" add .
git -C "$sandbox/source" -c user.name=test -c user.email=test@example.org commit -qm migration
git clone -q "$sandbox/source" "$target"
git -C "$target" switch -qc previous
git -C "$target" -c user.name=test -c user.email=test@example.org commit --allow-empty -qm previous
old=$(git -C "$target" rev-parse HEAD)
new=$(git -C "$sandbox/source" rev-parse HEAD)
printf 'OBD_DEVICE=/dev/ttyACM0\nOBD_MODE=vehicle\n' > "$HOME/original"
cp "$HOME/original" "$target/.env"
run() { bash "$sandbox/source/migrate-pi.sh" "$@"; }
check_stack() {
    test "$(cat "$HOME/stack")" = "$1"
    test "$(git -C "$target" branch --show-current)" = "$2"
    test "$(git -C "$target" rev-parse HEAD)" = "$3"
}
check_previous() {
    check_stack previous previous "$old"
    cmp "$HOME/original" "$target/.env"
    test ! -e "$backup"
}
check_permanent() {
    check_stack permanent main "$new"
    grep -qx OBD_MODE=emulator "$target/.env"
    grep -qx OBD_DEVICE=/dev/ttyACM0 "$target/.env"
    test "$(cat "$backup/revision")" = "$old"
    test "$(cat "$backup/branch")" = previous
    cmp "$HOME/original" "$backup/.env"
    test -f "$backup/active"
    test -f "$backup/cutover"
    for name in $legacy; do
        grep -Fxq "/$name sha256:fixture-$name unless-stopped" "$backup/images"
    done
    if [[ -n ${PREBUILT_REGISTRY:-} ]]; then
        # Only the simulator is built on the Pi.
        if grep -q ' build$' "$LOG"; then exit 1; fi
        test "$(grep -c 'pull registry/app/pi-' "$LOG")" = 2
        test "$(grep -c ' build obd_emulator$' "$LOG")" = 1
    else
        test "$(grep -c ' build$' "$LOG")" = 1
    fi
    grep -q 'emulator.yml up --no-build --pull never' "$LOG"
    grep -q 'emulator.yml run --rm -T check' "$LOG"
}
for failure in build 'pull check' up telemetry; do
    : > "$LOG"
    if FAIL=$failure run migrate-emulator; then exit 1; fi
    check_previous
    if [[ $failure == build || $failure == 'pull check' ]]; then
        if grep -q '^stop ' "$LOG"; then exit 1; fi
    else
        grep -q '^start elm327Emulator_test' "$LOG"
    fi
    echo "Recovered from failed $failure"
done
: > "$LOG"
run migrate-emulator
check_permanent
if run migrate-emulator; then exit 1; fi
check_permanent
run restore-tests
check_previous
if run restore-tests; then exit 1; fi
check_previous
: > "$LOG"
run migrate-emulator
check_permanent
archives=("$backup"-*)
test "${#archives[@]}" = 5
for archive in "${archives[@]}"; do
    test -f "$archive/restored"
    test ! -e "$archive/active"
    cmp "$backup/images" "$archive/images"
    cmp "$HOME/original" "$archive/.env"
    test "$(cat "$archive/revision")" = "$old"
done

# The workflow downloads the images GitHub built instead of building them here.
run restore-tests
check_previous
printf '#!/bin/bash\n' > "$sandbox/sleep"
chmod +x "$sandbox/sleep"
export PREBUILT_REGISTRY=registry/app
for failure in download 'build obd_emulator'; do
    : > "$LOG"
    if FAIL=$failure run migrate-emulator; then exit 1; fi
    check_previous
    if grep -Eq '^stop | build$' "$LOG"; then exit 1; fi
    if [[ $failure == download ]]; then
        test "$(grep -c 'pull registry/app/pi-obd_backend:' "$LOG")" = 3
    else
        grep -q ' build obd_emulator$' "$LOG"
    fi
    rm -f "$HOME"/image-*
    echo "Recovered from failed $failure"
done
: > "$LOG"
run migrate-emulator
check_permanent
echo 'Verified migration, explicit rollback and return to the permanent emulator.'
