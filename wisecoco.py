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
    matches = []
    for name in ("HDMI-1", "HDMI-2"):
        if name in outputs:
            current, modes = outputs[name]
            mode = re.search(r"^\s+1920x720\s+59\.55([*+ ]*)", modes, re.M)
            if mode and "+" in mode[1]:
                matches.append((name, current, mode[1]))
    if len(matches) != 1:
        raise ValueError("Expected one HDMI display preferring 1920x720 at 59.55 Hz.")
    panel, current, flags = matches[0]
    x = max((int(g[0]) + int(g[2]) for name, (g, _) in outputs.items()
             if name != panel and g[0]), default=0)
    rectangle = tuple(map(int, current)) if current[0] and "*" in flags else None
    return panel, rectangle, x


def active_panel(report):
    """Verify the running layout without predicting the next login position."""
    panel, current, _ = panel_state(report)
    if not current or current[:2] != (1920, 720):
        raise ValueError(f"{panel} is not active at 1920x720 at 59.55 Hz.")
    return current


def layout(report):
    """Set the panel mode and remove stale geometry on an unplugged port."""
    panel, current, x = panel_state(report)
    target = (1920, 720, x, 0)
    args = []
    if current != target:
        args.extend(["--output", panel, "--mode", "1920x720",
                     "--rate", "59.55", "--pos", f"{x}x0"])
    other = "HDMI-2" if panel == "HDMI-1" else "HDMI-1"
    if re.search(rf"^{other} disconnected (?:primary )?\d+x\d+\+", report, re.M):
        args.extend(["--output", other, "--off"])
    return target, ["xrandr", *args] if args else []


def query(*, probe=False):
    return layout(subprocess.check_output(["xrandr", "--query" if probe else "--current"], timeout=5, text=True,
                                          env=dict(os.environ, LC_ALL="C")))


def configure(*, probe=False):
    target, command = query(probe=probe)
    if command:
        subprocess.run(command, check=True, timeout=8)
        target, pending = query()
        if pending:
            raise ValueError("Wisecoco did not retain its requested mode.")
    return target


def configure_login():
    # LXSession can restore a disabled output after an initially valid layout.
    # Re-probe during startup only. Leave later desktop changes alone.
    for attempt in range(10):
        time.sleep(2)
        try:
            configure(probe=True)
        except (ValueError, subprocess.SubprocessError):
            if attempt == 9:
                raise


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
    print("Wisecoco width, height, x, y:", configure(probe=True))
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
        configure_login()
    else:
        raise SystemExit("Usage: wisecoco.py install|remove|login|position")
