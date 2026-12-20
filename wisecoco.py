#!/usr/bin/env python3
# Managed by obd2dashboard wisecoco.py
"""Opt-in X11 login layout and Chromium placement for the 12.3-inch panel."""
from pathlib import Path
import os
import re
import subprocess
import sys
import time

HOME = Path.home()
SCRIPT = HOME / ".local/lib/obd2dashboard/wisecoco.py"
ENTRY = HOME / ".config/autostart/obd2dashboard-display.desktop"
MARKER = "# Managed by obd2dashboard wisecoco.py"


def panel_state(report):
    """Read the current panel and the right edge of other connected outputs."""
    outputs = {}
    for block in re.split(r"(?=^\S)", report, flags=re.M):
        header = re.match(r"(\S+) connected\b(?: primary)?(?: (\d+)x(\d+)\+(\d+)\+(\d+))?", block)
        if header:
            outputs[header[1]] = (header.groups()[1:], block)
    if "HDMI-2" not in outputs:
        raise ValueError("Waiting for the Wisecoco on HDMI-2.")
    current, modes = outputs["HDMI-2"]
    mode = re.search(r"^\s+1920x720\s+59\.55([*+ ]*)", modes, re.M)
    if not mode or "+" not in mode[1]:
        raise ValueError("HDMI-2 does not prefer 1920x720 at 59.55 Hz.")
    x = max((int(g[0]) + int(g[2]) for name, (g, _) in outputs.items()
             if name != "HDMI-2" and g[0]), default=0)
    rectangle = tuple(map(int, current)) if current[0] and "*" in mode[1] else None
    return rectangle, x


def active_panel(report):
    """Verify the running layout without predicting the next login position."""
    current, _ = panel_state(report)
    if not current or current[:2] != (1920, 720):
        raise ValueError("HDMI-2 is not active at 1920x720 at 59.55 Hz.")
    return current


def layout(report):
    """Return the target rectangle and a command affecting only HDMI-2."""
    current, x = panel_state(report)
    target = (1920, 720, x, 0)
    if current == target:
        return target, []
    return target, ["xrandr", "--output", "HDMI-2", "--mode", "1920x720",
                    "--rate", "59.55", "--pos", f"{x}x0"]


def query():
    return layout(subprocess.check_output(["xrandr", "--current"], timeout=5, text=True,
                                          env=dict(os.environ, LC_ALL="C")))


def configure():
    target, command = query()
    if command:
        subprocess.run(command, check=True, timeout=8)
        target, pending = query()
        if pending:
            raise ValueError("HDMI-2 did not retain its requested mode.")
    return target


def install(remove=False):
    for path in (ENTRY, SCRIPT):
        if path.is_symlink() or (path.exists() and
                (not path.is_file() or MARKER not in path.read_text().splitlines())):
            raise SystemExit(f"Refusing to replace {path}")
    if remove:
        ENTRY.unlink(missing_ok=True)
        SCRIPT.unlink(missing_ok=True)
        return
    if not re.fullmatch(r"/[a-zA-Z0-9._/ -]+", str(HOME)):
        raise SystemExit("Unsupported desktop path")
    print("HDMI-2 width, height, x, y:", configure())
    SCRIPT.parent.mkdir(parents=True, exist_ok=True)
    ENTRY.parent.mkdir(parents=True, exist_ok=True)
    SCRIPT.write_bytes(Path(__file__).read_bytes())
    ENTRY.write_text(f"""[Desktop Entry]
{MARKER}
Type=Application
Name=OBD2 Wisecoco display
Exec=/usr/bin/python3 "{SCRIPT}" login
Terminal=false
""")


if __name__ == "__main__":
    action = sys.argv[1:]
    if action in (["install"], ["remove"]):
        install(action == ["remove"])
    elif action == ["position"]:
        _, _, x, y = configure()
        print(f"{x},{y}")
    elif action == ["login"]:
        # Allow LXSession to restore its saved monitor settings first.
        for attempt in range(10):
            time.sleep(2)
            try:
                configure()
                break
            except (ValueError, subprocess.SubprocessError):
                if attempt == 9:
                    raise
    else:
        raise SystemExit("Usage: wisecoco.py install|remove|login|position")
