#!/usr/bin/env bash
# Read-only checks for local development. No project setup, builds or service changes.
set -u
usage() {
    echo 'Usage: bash scripts/check-environment.sh [docker] [python] [frontend] [backend]'
    echo 'Select one or more groups, or omit them to check all. Exit 0 for success, 1 for failed checks, 2 for invalid arguments.'
}
if (( $# == 0 )); then set -- docker python frontend backend; fi
for group in "$@"; do
    case "$group" in
        docker|python|frontend|backend) ;;
        -h|--help) usage; exit 0 ;;
        *) usage >&2; exit 2 ;;
    esac
done

status=0
ok() { printf '[OK] %s\n' "$1"; }
fail() { printf '[FAIL] %s\n' "$1"; status=1; }
# Avoid printing raw diagnostics containing private registry or daemon addresses.
probe() { timeout -k 2 8 "$@" 2>/dev/null; }

kernel=
if [[ -r /proc/sys/kernel/osrelease ]]; then read -r kernel </proc/sys/kernel/osrelease; fi
if [[ -n ${WSL_DISTRO_NAME:-} || ${kernel,,} == *microsoft* ]]; then
    echo '[INFO] WSL detected.'
    docker_help='Start Docker Desktop with its Linux engine and check WSL integration for this distribution.'
else
    echo '[INFO] WSL not detected.'
    docker_help='Check Docker Engine is running, the active Docker context and socket access.'
fi

check_docker() {
    local client compose engine
    if client=$(probe docker --version) && [[ $client == 'Docker version '* ]]; then
        ok "Docker client $client"
    else
        fail "Docker client unavailable. Check docker --version and PATH. $docker_help"
        echo '[SKIP] Docker daemon and Compose require a working client.'
        return
    fi
    if engine=$(probe docker info --format '{{.OSType}} {{.ServerVersion}}'); then
        if [[ $engine == 'linux '* ]]; then
            ok "Docker daemon $engine"
        else
            fail 'Docker daemon must run Linux containers. Switch to a Linux engine.'
        fi
    else
        fail "Docker daemon unreachable. Run docker info for details. $docker_help"
    fi
    if compose=$(probe docker compose version --short) && [[ $compose =~ ^v?([0-9]+)\. ]] &&
        (( BASH_REMATCH[1] >= 2 )); then
        ok "Docker Compose $compose"
    else
        fail 'Install or update the Docker Compose plugin (v2 or later) and check docker compose version.'
    fi
}

check_python() {
    local version
    if version=$(probe python3 -B -c 'import sys; print(sys.version.split()[0]); sys.exit(sys.version_info < (3, 10))'); then
        ok "Python $version"
    else
        fail 'Use Python 3.10 or later on PATH as python3.'
        echo '[SKIP] websockets requires a usable Python interpreter.'
        return
    fi
    if version=$(probe python3 -B -c 'import websockets
from websockets.sync.client import connect
from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
print(websockets.__version__)'); then
        ok "websockets $version (CI uses 15.0.1)"
    else
        fail 'websockets imports failed. Activate a Python virtual environment and run python3 -m pip install websockets==15.0.1.'
    fi
}

check_frontend() {
    local node npm
    # Intersection of the Vite, Vitest, jsdom and ESLint engines in frontend/package-lock.json.
    if node=$(probe node --version) && [[ $node =~ ^v([0-9]+)\.([0-9]+)\.[0-9]+$ ]] &&
        (( (BASH_REMATCH[1] == 22 && BASH_REMATCH[2] >= 13) || BASH_REMATCH[1] == 24 || BASH_REMATCH[1] >= 26 )); then
        ok "Node.js $node"
    else
        fail "Node.js ${node:-unavailable}. Select Node 22.13+ in the 22.x line to match CI, for example with nvm use 22."
    fi
    if npm=$(npm_config_logs_max=0 npm_config_update_notifier=false probe npm --version) && [[ $npm =~ ^[0-9]+\. ]]; then
        ok "npm $npm"
    else
        fail 'npm unavailable. Activate a Node installation with npm and check npm --version.'
    fi
}

check_backend() {
    local sdks runtimes
    if sdks=$(probe dotnet --list-sdks) && [[ $sdks =~ (^|$'\n')(8\.0\.[0-9]+)[[:space:]] ]]; then
        ok ".NET SDK ${BASH_REMATCH[2]}"
    else
        fail 'Install the .NET 8 SDK or add its dotnet executable directory to PATH. Check dotnet --list-sdks.'
    fi
    if runtimes=$(probe dotnet --list-runtimes) && [[ $runtimes == *'Microsoft.NETCore.App 8.0.'* &&
        $runtimes == *'Microsoft.AspNetCore.App 8.0.'* ]]; then
        ok '.NET 8 and ASP.NET Core 8 runtimes'
    else
        fail 'Check dotnet --list-runtimes. The backend requires .NET 8 and ASP.NET Core 8 runtimes.'
    fi
}

if ! command -v timeout >/dev/null; then
    fail 'Install GNU coreutils for timeout, which bounds each tool check.'
    exit 1
fi
for group in "$@"; do "check_$group"; done
exit "$status"
