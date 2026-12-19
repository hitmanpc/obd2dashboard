#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export HOME="$sandbox/home" PATH="$sandbox:$PATH"
unset XDG_STATE_HOME XDG_CONFIG_HOME
target="$HOME/Documents/obd2dashboard"
idle="$HOME/.local/state/obd2dashboard/desktop"
mkdir -p "$target" "$HOME/Desktop"
touch "$target/pi-session.sh"
printf '#!/bin/bash\necho "$HOME/Desktop"\n' >"$sandbox/xdg-user-dir"
chmod +x "$sandbox/xdg-user-dir"
cp pi-session.sh "$sandbox"
cd "$sandbox"
cat >docker <<'MOCK'
#!/usr/bin/env bash
set -eu
case "$*" in
    'compose -f docker-compose.prod.yml config --environment') echo "OBD_MODE=${MODE:-emulator}" ;;
    inspect*) echo "${LEGACY:-false}" ;;
    'compose -f docker-compose.emulator.yml stop react_frontend obd_backend obd_emulator')
        [[ ! -f $HOME/kiosk ]] || exit 2
        rm -f "$HOME/running" ;;
    'compose -f docker-compose.emulator.yml ps --status running -q react_frontend obd_backend obd_emulator')
        if [[ -f $HOME/running || -n ${STUCK:-} ]]; then echo container; fi ;;
    *) exit 3 ;;
esac
MOCK
cat >kiosk.sh <<'MOCK'
case $1 in
    install) touch "$HOME/kiosk" ;;
    uninstall) rm -f "$HOME/kiosk" ;;
    *) exit 2 ;;
esac
MOCK
echo 'touch "$HOME/running"' >deploy-pi.sh
echo 'test -f "$HOME/running"' >"$target/verify-pi.sh"
cat >python3 <<'MOCK'
#!/usr/bin/env bash
[[ $* == '-u verify-kiosk.py start' && -f $HOME/kiosk && -f $HOME/running && -z ${FAIL:-} ]]
MOCK
chmod +x docker python3
active() { [[ ! -e $idle && -f $HOME/kiosk && -f $HOME/running ]]; }
desktop() { [[ -f $idle && ! -e $HOME/kiosk && ! -e $HOME/running ]]; }
touch "$HOME/kiosk" "$HOME/running"
if MODE=vehicle bash pi-session.sh desktop; then exit 1; fi
if LEGACY=true bash pi-session.sh desktop; then exit 1; fi
if bash pi-session.sh test-emulator; then exit 1; fi
active
bash pi-session.sh desktop
desktop
shortcut="$HOME/Desktop/obd2dashboard.desktop"
[[ -x $shortcut ]]
grep -Fxq "Exec=/bin/bash \"$target/pi-session.sh\" resume-emulator" "$shortcut"
grep -Fxq Terminal=false "$shortcut"
cp "$shortcut" expected.desktop
sed -i 's/^Terminal=false$/Terminal=true/' "$shortcut"
bash pi-session.sh desktop
cmp expected.desktop "$shortcut"
[[ -x $shortcut ]]
mv "$shortcut" linked.desktop
sed -i 's/^Terminal=false$/Terminal=true/' linked.desktop
ln -s "$sandbox/linked.desktop" "$shortcut"
bash pi-session.sh desktop
[[ -L $shortcut ]]
grep -Fxq Terminal=true linked.desktop
mv -T linked.desktop "$shortcut"
echo 'customized' >>"$shortcut"
bash pi-session.sh desktop
grep -Fxq customized "$shortcut"
grep -Fxq Terminal=true "$shortcut"
desktop
bash pi-session.sh test-emulator
desktop
if FAIL=1 bash pi-session.sh resume-emulator; then exit 1; fi
desktop
bash pi-session.sh resume-emulator
active
if STUCK=1 bash pi-session.sh desktop; then exit 1; fi
echo 'Desktop, temporary tests, failed startup, attended resume and mode guards passed.'
