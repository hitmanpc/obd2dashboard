#!/usr/bin/env bash
# Run from the self-hosted workflow checkout, as the desktop user.
set -euo pipefail
cd "$(dirname "$0")"
target="$HOME/Documents/obd2dashboard"
state="${XDG_STATE_HOME:-$HOME/.local/state}/obd2dashboard"
idle="$state/desktop"
compose() (cd "$target" && docker compose -f docker-compose.emulator.yml "$@")

require_emulator() {
    local mode
    mode=$(cd "$target" && docker compose -f docker-compose.prod.yml config --environment |
        sed -n 's/^OBD_MODE=//p')
    [[ $mode == emulator ]] || { echo "Expected OBD_MODE=emulator. No changes made." >&2; exit 1; }
    for service in elm327Emulator_test obd_backend_test react_frontend_test; do
        if [[ $(docker inspect --format '{{.State.Running}}' "$service" 2>/dev/null) == true ]]; then
            echo "Legacy test stack is running. Finish migration first." >&2
            exit 1
        fi
    done
}

shortcut_entry() {
    cat <<DESKTOP
[Desktop Entry]
Type=Application
Name=Start OBD2 Dashboard
Exec=/bin/bash "$target/pi-session.sh" resume-emulator
Icon=utilities-system-monitor
Terminal=$1
Categories=Utility;
DESKTOP
}

install_shortcut() {
    local directory shortcut
    directory=$(xdg-user-dir DESKTOP 2>/dev/null) || directory="$HOME/Desktop"
    [[ $directory == "$HOME/"* && -d $directory && -f "$target/pi-session.sh" ]] || return 0
    [[ $HOME =~ ^/[a-zA-Z0-9._/\ -]+$ ]] || return 0
    shortcut="$directory/obd2dashboard.desktop"
    # Upgrade only an exact copy of the old generated launcher.
    [[ ! -L $shortcut ]] || return 0
    if [[ -e $shortcut ]]; then
        [[ -f $shortcut && -x $shortcut ]] || return 0
        cmp -s "$shortcut" <(shortcut_entry true) || return 0
        sed -i 's/^Terminal=true$/Terminal=false/' "$shortcut"
        return
    fi
    (set -C; shortcut_entry false >"$shortcut") && chmod 755 "$shortcut"
}

desktop() {
    mkdir -p "$state"
    touch "$idle"
    # Removing the managed entry signals the supervisor to stop its own browser.
    bash kiosk.sh uninstall
    if [[ -f "$state/lock" ]]; then
        flock -w 25 "$state/lock" true || { echo 'Kiosk did not stop.' >&2; exit 1; }
    fi
    compose stop react_frontend obd_backend obd_emulator
    local running
    running=$(compose ps --status running -q react_frontend obd_backend obd_emulator)
    [[ -z $running ]] || { echo 'Emulator services still running.' >&2; exit 1; }
    install_shortcut || echo 'Desktop shortcut unavailable.' >&2
    echo 'Desktop mode. Kiosk autostart disabled and emulator services stopped.'
}

case ${1:-} in
    desktop)
        require_emulator
        desktop
        ;;
    test-emulator|resume-emulator)
        require_emulator
        [[ -f $idle ]] || { echo 'Select desktop before starting a new test session.' >&2; exit 1; }
        # Failed starts and completed one-shot tests always return to desktop.
        trap desktop EXIT
        bash deploy-pi.sh
        (cd "$target" && bash verify-pi.sh)
        bash kiosk.sh install
        python3 -u verify-kiosk.py start
        if [[ $1 == resume-emulator ]]; then
            rm -f -- "$idle"
            trap - EXIT
            echo 'Attended session active. Select desktop when finished.'
        fi
        ;;
    *) echo 'Usage: bash pi-session.sh desktop|test-emulator|resume-emulator' >&2; exit 2 ;;
esac
