#!/usr/bin/env bash
# One-time transition from the three named test containers. Normal deployments
# never run these steps. Invoke this script from a separate main checkout.
set -euo pipefail
umask 077
target="$HOME/Documents/obd2dashboard"
backup="$HOME/.local/state/obd2dashboard/test-install"
previous=(elm327Emulator_test obd_backend_test react_frontend_test)
script_dir=$(cd "$(dirname "$0")" && pwd)
cd "$target"

inspect() {
    git status --short --branch --untracked-files=no
    git log -1 --format=%h
    docker compose version
    docker ps -a --format '{{.Names}} {{.Status}} {{.Ports}} {{.Label "com.docker.compose.project"}}' |
        grep -E '^(elm327Emulator|obd_backend|react_frontend|obd2dashboard-)' || true
    docker inspect --format '{{.Name}} restart={{.HostConfig.RestartPolicy.Name}}' "${previous[@]}" 2>/dev/null || true
    for app in chromium chromium-browser lxsession labwc lxsession-xdg-autostart; do
        if command -v "$app" >/dev/null; then echo "$app installed"; fi
    done
    if [[ -e .env ]]; then echo 'Local configuration exists'; fi
}

restore() {
    local branch archive
    branch=$(cat "$backup/branch")
    if [[ ! -f "$backup/active" || -z "$branch" ]]; then
        echo 'No test installation to restore.' >&2
        return 1
    fi
    if [[ -f "$backup/cutover" ]]; then
        docker compose -f docker-compose.emulator.yml stop
    fi
    if [[ -f "$backup/.env" ]]; then
        cp "$backup/.env" .env
    elif [[ -f .env ]]; then
        mv .env "$backup/emulator.env"
    fi
    git switch "$branch"
    if [[ -f "$backup/cutover" ]]; then
        docker start "${previous[@]}"
    fi
    # Rapid retries can restore twice within the same second. Never nest a
    # new backup inside an existing archive or overwrite earlier evidence.
    archive=$(mktemp -d "$backup-$(date +%s)-XXXXXX")
    mv "$backup/active" "$backup/restored"
    mv -T "$backup" "$archive"
}

case ${1:-} in
    inspect) inspect; exit ;;
    restore-tests) restore; exit ;;
    migrate-emulator) ;;
    *) echo 'Expected inspect, migrate-emulator or restore-tests' >&2; exit 2 ;;
esac

inspect
branch=$(git branch --show-current)
if [[ -z "$branch" || -n "$(git status --porcelain --untracked-files=no)" ||
      -e "$backup" || -L .env ]]; then
    echo 'Expected clean checkout, regular configuration and no previous migration.' >&2
    exit 1
fi
for container in "${previous[@]}"; do
    [[ $(docker inspect --format '{{.State.Running}}' "$container") == true ]] ||
        { echo "Expected running container $container"; exit 1; }
done
git fetch origin main
if [[ $(git rev-parse origin/main) != "$(git -C "$script_dir" rev-parse HEAD)" ]]; then
    echo "Run the migration from the current main revision." >&2
    exit 1
fi
if git show-ref --verify --quiet refs/heads/main; then
    git merge-base --is-ancestor main origin/main ||
        { echo 'Local main has unpublished commits'; exit 1; }
fi
mkdir -p "$backup"
printf '%s\n' "$branch" > "$backup/branch"
git rev-parse HEAD > "$backup/revision"
if [[ -f .env ]]; then cp .env "$backup/.env"; fi
docker inspect --format '{{.Name}} {{.Image}} {{.HostConfig.RestartPolicy.Name}}' "${previous[@]}" > "$backup/images"

# Leave the old containers running until the new images are available.
touch "$backup/active"
trap 'trap - ERR; echo "Migration failed. Restoring test installation." >&2; restore; exit 1' ERR
git switch main
git merge --ff-only origin/main
if [[ -f .env ]]; then
    sed -i -E '/^[[:space:]]*(export[[:space:]]+)?OBD_MODE[[:space:]]*=/d' .env
fi
printf '\nOBD_MODE=emulator\n' >> .env
if ! grep -Eq '^[[:space:]]*(export[[:space:]]+)?OBD_DEVICE[[:space:]]*=' .env; then
    echo 'OBD_DEVICE=/dev/ttyUSB0' >> .env
fi
unset OBD_MODE IMAGE_TAG
compose=(docker compose -f docker-compose.emulator.yml)
if [[ -n ${PREBUILT_REGISTRY:-} ]]; then
    # Building here saturates the Pi's connection and can take the old dashboard
    # off the network. The simulator still builds here, usually from cache.
    bash deploy-pi.sh --local --download-only
    "${compose[@]}" build obd_emulator
else
    "${compose[@]}" build
fi
"${compose[@]}" pull check
touch "$backup/cutover"
docker stop "${previous[@]}"
bash deploy-pi.sh --local --prebuilt-emulator
trap - ERR
echo 'Dashboard switched to emulator mode. Test containers retained for rollback.'
