#!/usr/bin/env bash
# Read-only snapshot of a running production stack. Run from the checkout under test.
set -euo pipefail

expected=arm64
if [[ ${1:-} == --ci ]]; then
    expected=amd64
    shift
fi
if (( $# )); then
    echo "Usage: bash verify-pi.sh [--ci]" >&2
    exit 2
fi

failed=0
check() {
    local label=$1 actual=$2 wanted=$3
    printf '%s: %s\n' "$label" "$actual"
    if [[ "$actual" != "$wanted" ]]; then
        printf 'Expected %s for %s\n' "$wanted" "$label" >&2
        failed=1
    fi
}

date -u
grep '^PRETTY_NAME=' /etc/os-release
printf 'Kernel architecture: %s\n' "$(uname -m)"
check 'Host architecture' "$(dpkg --print-architecture)" "$expected"
revision=$(git rev-parse HEAD)
printf 'Checkout: %s\n' "$revision"
docker compose version
docker inspect --format 'Backend devices: {{json .HostConfig.Devices}}' obd_backend
for service in obd_backend react_frontend; do
    docker inspect --format '{{.Name}} {{.Config.Image}} {{.Image}} started {{.State.StartedAt}}' "$service"
    image=$(docker inspect --format '{{.Image}}' "$service")
    check "$service platform" "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")" "linux/$expected"
    check "$service health" "$(docker inspect --format '{{.State.Health.Status}}' "$service")" healthy
done

if curl -fsS --max-time 5 http://127.0.0.1:8000/health | grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"'; then
    echo 'Backend HTTP probe passed'
else
    echo 'Backend HTTP probe failed' >&2
    failed=1
fi
if curl -fsS --max-time 5 http://127.0.0.1:3000/ | grep -F 'id="root"' >/dev/null; then
    echo 'Dashboard HTTP probe passed'
else
    echo 'Dashboard HTTP probe failed' >&2
    failed=1
fi
echo 'LAN access, USB readings and WebSocket recovery require separate checks.'
exit "$failed"
