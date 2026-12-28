#!/usr/bin/env bash
# Deploy main by default. --local deploys the current checkout without updating it.
# The Pi workflow sets DEPLOY_REVISION to the tested commit and PREBUILT_REGISTRY
# to the images GitHub built for it. Without them the images are built here.
set -euo pipefail

deploy_dir="$HOME/Documents/obd2dashboard"
repository=https://github.com/hitmanpc/obd2dashboard.git

docker compose version
if [[ ${1:-} != --local ]]; then
    mkdir -p "$deploy_dir"
    cd "$deploy_dir"
    if [[ -d .git ]]; then
        if [[ $(git branch --show-current) != main || -n $(git status --porcelain --untracked-files=no) ]]; then
            echo "Expected a clean main branch in $deploy_dir. Check git status before updating." >&2
            exit 1
        fi
        git fetch origin main
        git merge --ff-only "${DEPLOY_REVISION:-origin/main}"
    else
        git clone --branch main "$repository" .
    fi
    if [[ -n ${DEPLOY_REVISION:-} && $(git rev-parse HEAD) != "$DEPLOY_REVISION" ]]; then
        echo "Checkout does not match $DEPLOY_REVISION. Run deploy again from the latest main." >&2
        exit 1
    fi
    # Run the script that belongs to the updated Compose configuration.
    exec bash ./deploy-pi.sh --local "$@"
fi
shift
cd "$(dirname "$0")"

# Let Compose parse .env without executing its contents as shell commands.
mode=$(docker compose -f docker-compose.prod.yml config --environment | sed -n 's/^OBD_MODE=//p')
case "${mode:-vehicle}" in
    vehicle)
        mode=vehicle
        compose=(docker compose -f docker-compose.prod.yml)
        ;;
    emulator)
        compose=(docker compose -f docker-compose.emulator.yml)
        if [[ -n ${IMAGE_TAG:-} ]]; then
            echo "Emulator mode requires a local build. Unset IMAGE_TAG." >&2
            exit 1
        fi
        ;;
    *) echo "Invalid OBD_MODE. Choose emulator or vehicle." >&2; exit 1 ;;
esac
echo "Dashboard mode: $mode"
options=(--wait --wait-timeout 150)
if [[ ${1:-} == --force-recreate ]]; then
    options+=(--force-recreate)
fi

# Backend and frontend images built by GitHub carry their commit as a label.
prebuilt=(obd_backend react_frontend)
prebuilt_ready() {
    [[ -z $(git status --porcelain -- backend frontend) ]] || return 1
    local service
    for service in "${prebuilt[@]}"; do
        [[ $(image_revision "$project-$service") == "$revision" ]] || return 1
    done
}
image_revision() {
    docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1" 2>/dev/null
}
# Download and check both images before replacing either local tag.
download_prebuilt() {
    local service source attempt
    for service in "${prebuilt[@]}"; do
        source="$PREBUILT_REGISTRY/pi-$service:$revision"
        for attempt in 1 2 3; do
            if docker --config "${PREBUILT_DOCKER_CONFIG:-$HOME/.docker}" pull "$source"; then break; fi
            [[ $attempt -lt 3 ]] || { echo "Could not download $source" >&2; exit 1; }
            sleep 5
        done
        [[ $(image_revision "$source") == "$revision" ]] || { echo "Unexpected revision in $source" >&2; exit 1; }
    done
    for service in "${prebuilt[@]}"; do
        source="$PREBUILT_REGISTRY/pi-$service:$revision"
        docker tag "$source" "$project-$service"
        docker rmi "$source" >/dev/null
    done
}
if [[ $mode == emulator && ${1:-} != --prebuilt-emulator ]]; then
    revision=$(git rev-parse HEAD)
    project=$("${compose[@]}" config | sed -n 's/^name: //p')
fi

# Desktop mode stores the images so the next start does not have to build them.
if [[ ${1:-} == --download-only ]]; then
    [[ $mode == emulator && -n ${PREBUILT_REGISTRY:-} ]] ||
        { echo 'Downloading needs emulator mode and PREBUILT_REGISTRY.' >&2; exit 1; }
    prebuilt_ready || download_prebuilt
    echo "Images ready for revision ${revision:0:7}. No containers changed."
    exit
fi

# Migration builds before taking the test dashboard offline. Reuse those
# images even if a base image tag changed during the intervening pull.
if [[ ${1:-} == --prebuilt-emulator ]]; then
    [[ $mode == emulator ]] || { echo 'Expected emulator mode for migration.' >&2; exit 1; }
elif [[ -n ${IMAGE_TAG:-} ]]; then
    "${compose[@]}" pull
elif [[ $mode == emulator ]] && prebuilt_ready; then
    echo "Using the images already built for ${revision:0:7}."
    "${compose[@]}" build obd_emulator
elif [[ $mode == emulator && -n ${PREBUILT_REGISTRY:-} ]]; then
    download_prebuilt
    "${compose[@]}" build obd_emulator
else
    "${compose[@]}" build
fi

# Stop only our simulator when returning to USB. Leave unrelated stacks alone.
if [[ $mode == vehicle ]]; then
    docker compose -f docker-compose.emulator.yml stop obd_emulator
fi

if ! "${compose[@]}" up --no-build --pull never "${options[@]}" ||
   ! curl -fsS --max-time 5 http://127.0.0.1:8000/health ||
   ! curl -fsS --max-time 5 http://127.0.0.1:3000/ >/dev/null ||
   ! "${compose[@]}" run --rm -T check; then
    echo "Deployment failed. Review the container status and logs below." >&2
    "${compose[@]}" ps -a
    "${compose[@]}" logs --tail=30
    exit 1
fi

printf '\nDashboard ready on port 3000 at revision %s\n' "$(git rev-parse --short HEAD)"
"${compose[@]}" ps
