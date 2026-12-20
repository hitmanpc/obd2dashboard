#!/usr/bin/env bash
# Manual actions for the simulation-only user service on the Pi.
set -euo pipefail

export XDG_RUNTIME_DIR="/run/user/$(id -u)"
export DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus"
unit=ignition-bench.service
target="$HOME/.config/systemd/user/$unit"
if [[ -L $target ]] || { [[ -e $target ]] && ! cmp -s "$unit" "$target"; }; then
    echo "Refusing to replace a different unit at $target" >&2
    exit 1
fi
case "${1:-}" in
    stop-ignition-demo)
        [[ -f $target ]] && systemctl --user stop "$unit"
        exit 0 ;;
    start-ignition-demo) ;;
    *) exit 2 ;;
esac

project="$HOME/Documents/obd2dashboard"
cmp ignition_bench.py "$project/ignition_bench.py"
mode=$(cd "$project" && docker compose -f docker-compose.prod.yml config --environment | sed -n 's/^OBD_MODE=//p')
[[ $mode == emulator ]] || { echo "Expected emulator mode." >&2; exit 1; }
mkdir -p "$(dirname "$target")"
if [[ ! -e $target ]]; then
    (umask 022; set -C; cat "$unit" >"$target")
fi
systemctl --user daemon-reload
systemctl --user restart "$unit"
sleep 1
previous=''
changes=0
for attempt in {1..25}; do
    systemctl --user is-active --quiet "$unit"
    state=$(curl -fsS --max-time 2 -H 'Origin: http://127.0.0.1:3000' http://127.0.0.1:3082/switch)
    [[ $state == ON || $state == OFF ]] || exit 1
    if [[ $state != "$previous" ]]; then
        echo "Ignition demo: $state"
        if [[ -n $previous ]]; then changes=$((changes+1)); fi
        previous=$state
    fi
    if (( changes >= 2 )); then exit 0; fi
    sleep 1
done
echo "Ignition demo did not complete a cycle." >&2
exit 1
