#!/usr/bin/env bash
# Deploy main by default. --local deploys the current checkout without updating it.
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
        git pull --ff-only origin main
    else
        git clone --branch main "$repository" .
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

# Migration builds before taking the test dashboard offline. Reuse those
# images even if a base image tag changed during the intervening pull.
if [[ ${1:-} == --prebuilt-emulator ]]; then
    [[ $mode == emulator ]] || { echo 'Expected emulator mode for migration.' >&2; exit 1; }
elif [[ -n ${IMAGE_TAG:-} ]]; then
    "${compose[@]}" pull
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
