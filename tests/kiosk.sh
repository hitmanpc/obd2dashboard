#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
sandbox=$(mktemp -d)
cleanup() {
    if [[ -n ${supervisor:-} ]]; then
        kill "$supervisor" 2>/dev/null || true
        wait "$supervisor" || true
    fi
    rm -rf "$sandbox"
}
trap cleanup EXIT
export HOME="$sandbox/Pi user"
unset DISPLAY WAYLAND_DISPLAY XDG_RUNTIME_DIR XDG_STATE_HOME XDG_CONFIG_HOME
# Keep real browsers, desktop commands and the network out of these tests.
for tool in python3 bash timeout mkdir grep install dirname flock rm mv mktemp rmdir; do
    ln -s "$(command -v "$tool")" "$sandbox/$tool"
done
mkdir -p "$HOME/.config/autostart"
entry="$HOME/.config/autostart/obd2dashboard.desktop"
launcher="$HOME/.local/lib/obd2dashboard/kiosk.sh"
echo 'unrelated entry' >"$entry"
if bash kiosk.sh install; then exit 1; fi
grep -q unrelated "$entry"
rm "$entry"
cat >"$sandbox/curl" <<'MOCK'
#!/bin/bash
if [[ ! -f $HOME/ready ]]; then touch "$HOME/ready"; exit 22; fi
echo '<div id="root"></div>'
MOCK
cat >"$sandbox/chromium" <<'MOCK'
#!/bin/bash
echo "$*" >>"$HOME/launches"
if [[ ! -f $HOME/crashed ]]; then touch "$HOME/crashed"; exit 1; fi
trap 'echo stopped >>"$HOME/launches"; exit 0' TERM
while true; do sleep 1; done
MOCK
cat >"$sandbox/sleep" <<'MOCK'
#!/bin/bash
/bin/sleep 0.05
MOCK
mkdir -p "$HOME/Documents/obd2dashboard"
touch "$HOME/Documents/obd2dashboard/pi-session.sh"
cat >"$sandbox/systemd-run" <<'MOCK'
#!/bin/bash
[[ $1 == --user && $2 == --collect && $3 == --unit=obd2dashboard-return-desktop &&
   $4 == /bin/bash && $5 == "$HOME/Documents/obd2dashboard/pi-session.sh" &&
   $6 == desktop && $# == 6 ]] || exit 1
echo desktop >>"$HOME/requests"
MOCK
chmod +x "$sandbox/systemd-run"
cat >"$sandbox/xset" <<'MOCK'
#!/bin/bash
echo "xset $*" >>"$HOME/launches"
case "$*" in
    q) echo "  Monitor is $(cat "$HOME/monitor")" ;;
    'dpms force on') echo On >"$HOME/monitor" ;;
esac
MOCK
chmod +x "$sandbox/xset"
chmod +x "$sandbox/curl" "$sandbox/chromium" "$sandbox/sleep"
ln -s /bin/touch "$sandbox/touch"
ln -s /bin/true "$sandbox/true"
ln -s /bin/true "$sandbox/xprop"
ln -s /bin/cat "$sandbox/cat"
export PATH="$sandbox"
if bash kiosk.sh install; then exit 1; fi
[[ ! -f $entry ]]
/bin/ln -s /bin/true "$sandbox/lxsession"
bash kiosk.sh install
bash kiosk.sh install
grep -Fxq "Exec=/bin/bash \"$launcher\" run" "$entry"
bash kiosk.sh status | grep -q installed
if bash "$launcher" run; then exit 1; fi

for platform in x11 wayland; do
    if [[ $platform == x11 ]]; then
        export DISPLAY=:0
    else
        export WAYLAND_DISPLAY=wayland-0
        rm "$sandbox/lxsession"
        /bin/ln -s /bin/true "$sandbox/labwc"
        /bin/ln -s /bin/true "$sandbox/lxsession-xdg-autostart"
        bash kiosk.sh install
    fi
    panel="$(dirname "$launcher")/wisecoco.py"
    echo 'print("2560,0")' >"$panel"
    : >"$HOME/launches"
    echo Off >"$HOME/monitor"
    bash "$launcher" run &
    supervisor=$!
    for _ in {1..100}; do
        if [[ $(grep -c -- --kiosk "$HOME/launches") -ge 2 ]]; then break; fi
        sleep 1
    done
    bash kiosk.sh status | grep -q 'supervisor active'
    bash "$launcher" run # No duplicate instance.
    [[ $(grep -c -- "--ozone-platform=$platform" "$HOME/launches") -eq 2 ]]
    if [[ $platform == x11 ]]; then
        grep -Fq -- '--window-position=2560,0 --window-size=1920,720' "$HOME/launches"
        # Wake a sleeping screen before the first browser. Leave an awake one alone.
        { read -r first; read -r second; read -r third; read -r fourth; } <"$HOME/launches"
        [[ $first == 'xset s reset' && $second == 'xset q' &&
           $third == 'xset dpms force on' && $fourth == *--kiosk* ]]
        [[ $(grep -c '^xset s reset' "$HOME/launches") -eq 2 ]]
        [[ $(grep -c '^xset dpms' "$HOME/launches") -eq 1 ]]
    elif grep -Eq -- '--window-position|^xset' "$HOME/launches"; then
        exit 1
    fi
    grep -Fq 'http://127.0.0.1:3000/?kiosk=1' "$HOME/launches"
    grep -Fq -- '--incognito --password-store=basic' "$HOME/launches"
    grep -Fq -- "/obd2dashboard-kiosk" "$HOME/launches"
    python3 - "$platform" <<'CHECK'
from http.client import HTTPConnection
import sys
import time

def request(origin, body=None, path="/unit"):
    connection = HTTPConnection("127.0.0.1", 3081, timeout=2)
    connection.request("GET" if body is None else "POST", path, body, {"Origin": origin})
    response = connection.getresponse()
    return response.status, response.read()

local = "http://127.0.0.1:3000"
for attempt in range(50):
    try:
        initial = request(local)
        break
    except ConnectionRefusedError:
        time.sleep(.05)
else:
    raise AssertionError("Preference helper did not start")

# The second desktop starts a fresh helper and reads the first session's unit.
assert initial == (200, b"" if sys.argv[1] == "x11" else b"km/h")
assert request(local, "km/h") == (200, b"km/h")
assert request(local, "bad")[0] == 400
assert request("http://example.com", "mph")[0] == 403
assert request(local) == (200, b"km/h")
assert request("http://example.com", "minimize", "/show-desktop")[0] == 403
if sys.argv[1] == "x11":
    assert request(local, None, "/show-desktop")[0] == 204
    assert request(local, "bad", "/show-desktop")[0] == 400
    # The mock xprop returns no active window. Never fall through to exit.
    assert request(local, "minimize", "/show-desktop")[0] == 503
else:
    assert request(local, None, "/show-desktop")[0] == 503
assert request(local, None, "/desktop")[0] == 400
assert request("http://example.com", "exit-emulator", "/desktop")[0] == 403
assert request(local, "wrong-command", "/desktop")[0] == 400
assert request(local, "exit-emulator", "/desktop")[0] == 202
CHECK
    [[ $(grep -c desktop "$HOME/requests") -eq 1 ]]
    rm "$HOME/requests"
    bash kiosk.sh refresh
    [[ -f $entry && -f $launcher ]]
    bash kiosk.sh uninstall
    wait "$supervisor"
    unset supervisor
    grep -q stopped "$HOME/launches"
    [[ ! -e $entry && ! -e $launcher && ! -e $(dirname "$launcher")/kiosk-unit.py ]]
    rm "$HOME/crashed" "$HOME/ready"
done
echo "Kiosk desktop and recovery checks passed."
