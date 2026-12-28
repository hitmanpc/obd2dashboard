#!/usr/bin/env bash
# Managed by obd2dashboard kiosk.sh
set -euo pipefail

entry="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/obd2dashboard.desktop"
launcher="$HOME/.local/lib/obd2dashboard/kiosk.sh"
helper="$(dirname "$launcher")/kiosk-unit.py"
state="${XDG_STATE_HOME:-$HOME/.local/state}/obd2dashboard"
url='http://127.0.0.1:3000/?kiosk=1'

fail() { echo "$*" >&2; exit 1; }
managed() { [[ -f "$1" && ! -L "$1" ]] && grep -Fxq '# Managed by obd2dashboard kiosk.sh' "$1"; }

check_desktop() {
    if ! command -v lxsession >/dev/null &&
       ! { command -v labwc >/dev/null && command -v lxsession-xdg-autostart >/dev/null; }; then
        fail "No supported Raspberry Pi desktop found. Install labwc with LXSession XDG autostart or LXSession on X11."
    fi
    command -v python3 >/dev/null || fail "Install Python 3."
    browser=$(command -v chromium || command -v chromium-browser) || fail "Chromium is missing."
    command -v curl >/dev/null && command -v flock >/dev/null || fail "Install curl and util-linux."
}

stop_browser() {
    if [[ -n ${child:-} ]]; then
        kill -TERM "$child" 2>/dev/null || true
        wait "$child" || true
        child=
    fi
}

# Chromium's wake lock keeps the screen on but does not wake a sleeping one.
# Reset the idle timer first, or the screen could go straight back to sleep.
wake_display() {
    [[ $platform == x11 ]] && command -v xset >/dev/null || return 0
    timeout 5 xset s reset || echo "Could not reset the screen idle timer." >&2
    if LC_ALL=C timeout 5 xset q | grep -E 'Monitor is (Off|in Standby|in Suspend)' >/dev/null; then
        timeout 5 xset dpms force on || echo "Could not wake the display." >&2
    fi
}

install_launcher() {
    install -m 644 "$(dirname "$0")/kiosk-unit.py" "$helper"
    install -m 755 "$0" "$launcher"
}

if [[ -e "$helper" || -L "$helper" ]] && ! managed "$helper"; then
    fail "Refusing to replace an unrelated file at $helper"
fi

case ${1:-status} in
    refresh)
        managed "$entry" && managed "$launcher" || fail "No managed kiosk installation."
        check_desktop
        # Let the running supervisor stop its own browser. Do not touch other sessions.
        paused=$(mktemp -d "$(dirname "$entry")/.kiosk-refresh.XXXXXX")
        trap 'if [[ -f "$paused/entry" ]]; then mv "$paused/entry" "$entry"; fi; rmdir "$paused"' EXIT
        mv "$entry" "$paused/entry"
        if [[ -f "$state/lock" ]]; then
            flock -w 25 "$state/lock" true || fail "The existing kiosk did not stop."
        fi
        install_launcher
        echo "Kiosk launcher refreshed."
        ;;
    install|uninstall)
        for file in "$entry" "$launcher"; do
            if [[ -e "$file" || -L "$file" ]] && ! managed "$file"; then
                fail "Refusing to replace an unrelated file at $file"
            fi
        done
        if [[ $1 == uninstall ]]; then
            rm -f -- "$entry" "$launcher" "$helper"
            echo "Kiosk autostart disabled. The dedicated browser profile was retained."
            exit 0
        fi
        check_desktop
        # An XDG entry must not depend on a transient Actions checkout.
        [[ $HOME =~ ^/[a-zA-Z0-9._/\ -]+$ ]] || fail "Unsupported home path for desktop autostart."
        mkdir -p "$(dirname "$entry")" "$(dirname "$launcher")"
        install_launcher
        cat > "$entry" <<DESKTOP
[Desktop Entry]
# Managed by obd2dashboard kiosk.sh
Type=Application
Name=OBD2 Dashboard
Exec=/bin/bash "$launcher" run
Terminal=false
DESKTOP
        echo "Kiosk installed for the next desktop login. Check that desktop auto-login is enabled."
        ;;
    status)
        if ! managed "$entry" || ! managed "$launcher"; then
            echo "Kiosk not installed for $HOME"
            exit 1
        fi
        check_desktop
        if [[ -f "$state/lock" ]] && ! flock -n "$state/lock" true; then
            echo "Kiosk supervisor active. Browser log: $state/browser.log"
        else
            echo "Kiosk installed, waiting for desktop login."
        fi
        ;;
    run)
        check_desktop
        if [[ -n ${WAYLAND_DISPLAY:-} ]]; then
            platform=wayland
        elif [[ -n ${DISPLAY:-} ]]; then
            platform=x11
        else
            fail "Kiosk launch requires a logged-in graphical desktop."
        fi
        mkdir -p "$state"
        exec 9>"$state/lock"
        flock -n 9 || exit 0
        trap 'exit 0' INT TERM HUP
        python3 "$helper" "$state/speed-unit" 9>&- 2>"$state/unit.log" &
        unit_pid=$!
        trap 'stop_browser; kill "$unit_pid" 2>/dev/null || true; wait "$unit_pid" || true' EXIT
        # Use a private session for the local dashboard only. Never request
        # the desktop login keyring or open the regular Chromium profile.
        profile="${XDG_RUNTIME_DIR:-$state}/obd2dashboard-kiosk"
        mkdir -m 700 -p "$profile"
        while managed "$entry"; do
            if ! curl -fsS --max-time 3 "$url" | grep -F 'id="root"' >/dev/null; then
                sleep 2
                continue
            fi
            placement=()
            panel="$(dirname "$launcher")/wisecoco.py"
            if [[ $platform == x11 && -f $panel ]]; then
                if ! position=$(python3 "$panel" position 2>"$state/display.log"); then
                    sleep 3
                    continue
                fi
                placement=("--window-position=$position" --window-size=1920,720 --force-device-scale-factor=1)
            fi
            wake_display
            "$browser" "${placement[@]}" --ozone-platform="$platform" --user-data-dir="$profile" \
                --kiosk --incognito --password-store=basic --no-first-run --no-default-browser-check --noerrdialogs \
                --disable-session-crashed-bubble "$url" 9>&- >"$state/browser.log" 2>&1 &
            child=$!
            while kill -0 "$child" 2>/dev/null; do
                sleep 3
                managed "$entry" || exit 0
            done
            wait "$child" || true
            child=
            sleep 2
        done
        ;;
    *) fail "Usage: bash kiosk.sh install|refresh|uninstall|status|run" ;;
esac
