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

# Images built by GitHub. The mock daemon stores each tag's revision in a file.
export IMAGES="$sandbox/images" REMOTE="$sandbox/remote"
mkdir -p "$IMAGES" "$REMOTE"
cat > "$sandbox/docker" <<'MOCK'
#!/bin/bash
echo "$@" >>"$LOG"
key() { echo "${1//[\/:]/_}"; }
[[ $1 != --config ]] || { config=$2; shift 2; }
case "$1 ${2:-}" in
    'image inspect') cat "$IMAGES/$(key "$5")" ;;
    pull*) [[ ${FAIL:-} != pull && $config == "$PREBUILT_DOCKER_CONFIG" ]] && cp "$REMOTE/$(key "$2")" "$IMAGES/$(key "$2")" ;;
    tag*) cp "$IMAGES/$(key "$2")" "$IMAGES/$(key "$3")" ;;
    rmi*) rm "$IMAGES/$(key "$2")" ;;
    compose*)
        case "$*" in
            *'config --environment') echo "OBD_MODE=${OBD_MODE:-vehicle}" ;;
            *emulator.yml\ config) printf 'name: pi\nservices:\n  x:\n    name: other\n' ;;
        esac ;;
    *) exit 3 ;;
esac
MOCK
printf '#!/bin/bash\n' > "$sandbox/sleep"
chmod +x "$sandbox/sleep"
checkout="$HOME/Documents/obd2dashboard"
export OBD_MODE=emulator PREBUILT_REGISTRY=registry/app PREBUILT_DOCKER_CONFIG="$sandbox/login"
publish() {
    for service in obd_backend react_frontend; do
        echo "${2:-$1}" > "$REMOTE/registry_app_pi-${service}_$1"
    done
}
commit() {
    git -C "$sandbox/repo" -c user.name=test -c user.email=test@example.org commit --quiet --allow-empty -m "$1"
    git -C "$sandbox/repo" rev-parse HEAD
}
unchanged() { ! grep -Eq '^tag | up | build' "$LOG"; }

revision=$(commit prebuilt)
publish "$revision"
: > "$LOG"
DEPLOY_REVISION=$revision bash deploy-pi.sh
[[ $(cat "$IMAGES/pi-obd_backend") == "$revision" && $(cat "$IMAGES/pi-react_frontend") == "$revision" ]]
grep -q 'emulator.yml build obd_emulator$' "$LOG"
if grep -q 'emulator.yml build$' "$LOG"; then exit 1; fi

# The desktop launcher has no registry settings and must not rebuild.
: > "$LOG"
env -u PREBUILT_REGISTRY bash "$checkout/deploy-pi.sh" > "$sandbox/output"
grep -q 'Using the images already built' "$sandbox/output"
if grep -Eq 'emulator.yml build$|pull registry' "$LOG"; then exit 1; fi

# Local source changes need a local build.
mkdir "$checkout/frontend"
touch "$checkout/frontend/local.ts"
: > "$LOG"
(cd "$checkout" && env -u PREBUILT_REGISTRY bash deploy-pi.sh --local)
grep -q 'emulator.yml build$' "$LOG"
rm -r "$checkout/frontend"

# An interrupted download or the wrong image leaves the running stack alone.
revision=$(commit next)
publish "$revision"
: > "$LOG"
if FAIL=pull DEPLOY_REVISION=$revision bash deploy-pi.sh; then exit 1; fi
[[ $(grep -c 'pull registry' "$LOG") == 3 ]]
unchanged
publish "$revision" wrong
: > "$LOG"
if DEPLOY_REVISION=$revision bash deploy-pi.sh; then exit 1; fi
unchanged

# Desktop mode only stores the images.
publish "$revision"
: > "$LOG"
(cd "$checkout" && bash deploy-pi.sh --local --download-only)
[[ $(cat "$IMAGES/pi-react_frontend") == "$revision" ]]
if grep -Eq ' up | build' "$LOG"; then exit 1; fi

# Rerunning an old workflow cannot deploy a mismatched checkout.
old=$revision
commit newest >/dev/null
bash "$checkout/deploy-pi.sh" >/dev/null 2>&1 || true
: > "$LOG"
if DEPLOY_REVISION=$old bash deploy-pi.sh; then exit 1; fi
unchanged
echo 'Prebuilt, reused, interrupted, mismatched and desktop image paths passed.'
