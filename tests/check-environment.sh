#!/usr/bin/env bash
# Only the mocks below can run as toolchain probes, regardless of host setup.
set -euo pipefail
cd "$(dirname "$0")/.."
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export LOG="$sandbox/log"
ln -s "$(command -v timeout)" "$sandbox/timeout"
cat >"$sandbox/tool" <<'MOCK'
#!/bin/bash
echo "${0##*/} $*" >>"$LOG"
case "${0##*/} $*" in
    'docker --version') echo 'Docker version 28.0.0, build test' ;;
    'docker info --format {{.OSType}} {{.ServerVersion}}')
        if [[ ${ENGINE:-} == down ]]; then echo 'private diagnostic' >&2; exit 1; fi
        echo "${ENGINE:-linux} 28.0.0" ;;
    'docker compose version --short') echo "${COMPOSE:-v5.8.1}" ;;
    'node --version') echo "${NODE:-v22.13.0}" ;;
    'npm --version') echo '10.9.2' ;;
    'python3 -B -c import sys;'*) echo '3.12.3' ;;
    'python3 -B -c import websockets'*)
        if [[ ${NO_WS:-} ]]; then exit 1; fi
        echo '15.0.1' ;;
    'dotnet --list-sdks') echo '9.0.100 [sdk]'; echo '8.0.400 [sdk]' ;;
    'dotnet --list-runtimes')
        echo 'Microsoft.NETCore.App 8.0.22 [runtime]'
        if [[ ! ${NO_ASP:-} ]]; then echo 'Microsoft.AspNetCore.App 8.0.22 [runtime]'; fi ;;
    *) exit 99 ;;
esac
MOCK
chmod +x "$sandbox/tool"
for tool in docker python3 node npm dotnet; do ln -s tool "$sandbox/$tool"; done

check() {
    local expected=$1 actual=0
    shift
    : >"$LOG"
    PATH="$sandbox" WSL_DISTRO_NAME=Test /bin/bash scripts/check-environment.sh "$@" >"$sandbox/result" 2>&1 || actual=$?
    if [[ $actual != "$expected" ]]; then cat "$sandbox/result"; exit 1; fi
}
reported() { grep -Fq "$1" "$sandbox/result"; }
check 0
reported 'WSL detected'
reported '[OK] Docker daemon linux'
reported '[OK] Docker Compose v5.8.1'
reported '[OK] Python 3.12.3'
reported '[OK] websockets 15.0.1'
reported '[OK] Node.js v22.13.0'
reported '[OK] npm 10.9.2'
reported '[OK] .NET SDK 8.0.400'
check 2 docker unknown
[[ ! -s $LOG ]]
check 0 --help
[[ ! -s $LOG ]]
ENGINE=down check 1 docker
reported 'Docker daemon unreachable'
reported 'WSL integration'
reported '[OK] Docker Compose'
if reported 'private diagnostic'; then exit 1; fi
ENGINE=windows COMPOSE=1.29.2 check 1 docker
reported 'Linux containers'
reported 'Compose plugin'
NODE=v22.12.0 NO_WS=yes NO_ASP=yes check 1 frontend backend python
reported '[FAIL] Node.js'
reported 'ASP.NET Core 8'
reported 'pip install websockets==15.0.1'
if grep -q '^docker ' "$LOG"; then exit 1; fi
unlink "$sandbox/docker"
check 1 docker
reported '[FAIL] Docker client'
[[ ! -s $LOG ]]
echo 'Environment checks passed.'
