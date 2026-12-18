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
mode=$(docker compose -f docker-compose.prod.yml config --environment | sed -n 's/^OBD_MODE=//p')
case ${mode:-vehicle} in
    emulator) compose=(docker compose -f docker-compose.emulator.yml) ;;
    vehicle)  compose=(docker compose -f docker-compose.prod.yml) ;;
    *) echo "Unexpected dashboard mode" >&2; exit 1 ;;
esac
echo "Configured mode: ${mode:-vehicle}"
backend=$("${compose[@]}" ps -q obd_backend)
docker inspect --format 'Backend devices: {{json .HostConfig.Devices}}' "$backend"
containers=()
services=()
if [[ $mode == emulator ]]; then
    simulator=$("${compose[@]}" ps -q obd_emulator)
    docker inspect --format '{{.Name}} {{.Image}} started {{.State.StartedAt}}' "$simulator"
    containers+=("$simulator")
    services+=(obd_emulator)
fi
for service in obd_backend react_frontend; do
    container=$("${compose[@]}" ps -q "$service")
    docker inspect --format '{{.Name}} {{.Config.Image}} {{.Image}} started {{.State.StartedAt}}' "$container"
    containers+=("$container")
    services+=("$service")
    image=$(docker inspect --format '{{.Image}}' "$container")
    check "$service platform" "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")" "linux/$expected"
    check "$service health" "$(docker inspect --format '{{.State.Health.Status}}' "$container")" healthy
done

# A single sample for comparison across runs. No other workloads are included.
sample=$(timeout 12 docker stats --no-stream --format '{{.Name}} CPU={{.CPUPerc}} memory={{.MemUsage}}' "${containers[@]}") ||
    sample='Container resource sample unavailable.'
echo "$sample"
# Some Pi kernels lack memory accounting. Docker top requires a PID column.
if [[ $sample == *'memory=0B / 0B'* || $sample == *'sample unavailable.'* ]]; then
    for index in "${!containers[@]}"; do
        if rss=$(timeout 5 docker top "${containers[index]}" -eo pid,rss |
            awk '$1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ { total += $2 }
                 END { if (total > 0) print total; else exit 1 }'); then
            echo "${services[index]} summed process RSS=${rss} KiB"
        else
            echo "${services[index]} process RSS unavailable."
        fi
    done
fi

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
