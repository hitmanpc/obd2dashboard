#!/usr/bin/env bash
# Run as the logged-in desktop user. No display modes or boot files are changed.
set -eu
umask 077
if [[ -z ${DISPLAY:-} ]] || ! command -v xrandr >/dev/null; then
    echo 'Open a terminal on the Pi desktop with xrandr installed. Run without sudo.' >&2
    exit 1
fi

capture() {
    printf '\n=== %s (%s) ===\n' "$1" "$(date -Is)"
    for port in /sys/class/drm/card*-HDMI-*/; do
        [[ -r ${port}status ]] || continue
        printf '\n%s\n' "$port"
        for field in status enabled modes; do
            echo "$field:"
            cat "$port$field" || echo 'Unavailable'
        done
        if [[ -r ${port}edid ]]; then
            printf 'EDID bytes: '
            wc -c <"${port}edid" || echo 'Unavailable'
            sha256sum "${port}edid" || echo 'EDID unavailable'
        fi
    done
    echo 'X11 modes (* active, + preferred):'
    timeout 5 xrandr --current || echo 'Could not read X11 display modes'
}

echo 'Leave the working monitor connected. Power on the Wisecoco and select HDMI.'
read -r -p 'Press Enter when ready to start. '
report=$(mktemp "$HOME/wisecoco-test-XXXXXXXX.txt")
echo "Report: $report"
capture 'Working monitor' >>"$report" 2>&1
echo 'Switch to the Wisecoco NOW, using the same Pi HDMI port.'
echo 'Wait 60 seconds even if it says No Signal, then reconnect the working monitor.'
SECONDS=0
for at in 30 45; do
    while (( SECONDS < at )); do sleep 1; done
    capture "Wisecoco at ${at}s" >>"$report" 2>&1
done
while (( SECONDS < 60 )); do sleep 1; done
echo 'Capture complete. Reconnect the working monitor if needed.'
echo "Report: $report"
cat "$report"
