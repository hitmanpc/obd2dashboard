#!/usr/bin/env bash
# Read-only emulator run on the Pi. JSON summary to stdout, snapshots to stderr.
set -euo pipefail
cd "$(dirname "$0")/.."
seconds=${1:-7200}
interval=${2:-300}
if [[ ! $seconds =~ ^[1-9][0-9]*$ || ! $interval =~ ^[1-9][0-9]*$ || $# -gt 2 ]]; then
    echo "Usage: bash tests/bench-soak.sh [seconds] [sample_interval_seconds]" >&2
    exit 2
fi
mode=$(docker compose -f docker-compose.prod.yml config --environment | sed -n 's/^OBD_MODE=//p')
[[ $mode == emulator ]] || { echo "Expected an emulator deployment" >&2; exit 1; }
verify_args=()
if [[ $(dpkg --print-architecture) == amd64 ]]; then verify_args=(--ci); fi
sample() {
    if command -v vcgencmd >/dev/null; then
        timeout 5 vcgencmd measure_temp || echo 'Temperature unavailable'
        timeout 5 vcgencmd get_throttled || echo 'Throttle status unavailable'
    fi
    bash verify-pi.sh "${verify_args[@]}"
}
# Keep the network observer independent of slow Docker or display checks.
python3 -B tests/soak.py ws://127.0.0.1:3000/ws --seconds "$seconds" &
observer=$!
trap 'kill "$observer" 2>/dev/null || true' EXIT
failed=0
while kill -0 "$observer" 2>/dev/null; do
    sample >&2 || failed=1
    for ((i=0; i<interval; i++)); do
        kill -0 "$observer" 2>/dev/null || break
        sleep 1
    done
done
wait "$observer" || failed=1
trap - EXIT
sample >&2 || failed=1
exit "$failed"
