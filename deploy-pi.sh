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

compose=(docker compose -f docker-compose.prod.yml)
options=(--wait --wait-timeout 150)
if [[ ${1:-} == --force-recreate ]]; then
    options+=(--force-recreate)
fi

# Build this revision unless a tested registry tag was explicitly selected.
if [[ -n ${IMAGE_TAG:-} ]]; then
    "${compose[@]}" pull
else
    "${compose[@]}" build
fi

if ! "${compose[@]}" up --no-build --pull never "${options[@]}" ||
   ! curl -fsS --max-time 5 http://127.0.0.1:8000/health ||
   ! curl -fsS --max-time 5 http://127.0.0.1:3000/ >/dev/null; then
    echo "Deployment failed. Review the container status and logs below." >&2
    "${compose[@]}" ps -a
    "${compose[@]}" logs --tail=30
    exit 1
fi

printf '\nDashboard ready on port 3000 at revision %s\n' "$(git rev-parse --short HEAD)"
"${compose[@]}" ps
