#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Shell functions keep this test independent of the host architecture and Docker daemon.
dpkg() {
    [[ $1 == --print-architecture ]] || return 1
    echo "${HOST_ARCH:-arm64}"
}
timeout() {
    [[ $1 == 12 || $1 == 5 ]] || return 1
    shift
    "$@"
}
docker() {
    case "$*" in
        'compose -f docker-compose.prod.yml config --environment') echo "OBD_MODE=${OBD_MODE:-vehicle}" ;;
        "compose -f docker-compose.${OBD_MODE:-prod}.yml ps -q "*) echo "${!#}" ;;
        'compose version') echo "Compose test" ;;
        'image inspect --format {{.Os}}/{{.Architecture}} sha256:test') echo "linux/${IMAGE_ARCH:-arm64}" ;;
        'inspect --format {{.Image}} '*) echo sha256:test ;;
        'inspect --format {{.State.Health.Status}} '*) echo "${HEALTH:-healthy}" ;;
        'inspect --format Backend devices: {{json .HostConfig.Devices}} obd_backend') echo '[]' ;;
        'inspect --format {{.Name}} '*) echo "$*" ;;
        'stats --no-stream --format '*)
            shift 4
            echo "Sampled $*"
            echo "memory=${USAGE:-12MiB / 4GiB}"
            ;;
        'top '*' -eo pid,rss')
            [[ $2 != react_frontend ]] || return 1
            printf 'PID RSS\n12 450\n13 725\n'
            ;;
        *) return 1 ;;
    esac
}
curl() {
    case "${!#}" in
        */health) [[ -z ${BACKEND_REPLY:-} ]] && echo '{"status":"ok"}' || echo error ;;
        *:3000/) [[ -z ${FRONTEND_REPLY:-} ]] && echo '<div id="root"></div>' || echo error ;;
        *) return 1 ;;
    esac
}
export -f dpkg docker curl timeout
bash verify-pi.sh
grep -Fx 'Sampled obd_emulator obd_backend react_frontend' <<<"$(OBD_MODE=emulator bash verify-pi.sh)"
grep -Fx 'Sampled obd_backend react_frontend' <<<"$(bash verify-pi.sh)"
sample=$(USAGE='0B / 0B' OBD_MODE=emulator bash verify-pi.sh)
grep -Fx 'obd_emulator summed process RSS=1175 KiB' <<<"$sample"
grep -Fx 'obd_backend summed process RSS=1175 KiB' <<<"$sample"
grep -Fx 'react_frontend process RSS unavailable.' <<<"$sample"
HOST_ARCH=amd64 IMAGE_ARCH=amd64 bash verify-pi.sh --ci >/dev/null
for fault in HOST_ARCH=amd64 IMAGE_ARCH=amd64 HEALTH=unhealthy BACKEND_REPLY=error FRONTEND_REPLY=error; do
    if env "$fault" bash verify-pi.sh >/dev/null 2>&1; then
        echo "Unexpected success for $fault" >&2
        exit 1
    fi
    echo "Detected $fault"
done
