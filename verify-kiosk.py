"""Verify the installed Pi kiosk from a non-graphical runner, as the desktop user."""
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import time

HOME = Path.home()
STATE = HOME / ".local/state/obd2dashboard"
ENTRY = HOME / ".config/autostart/obd2dashboard.desktop"
URL = "http://127.0.0.1:3000/?kiosk=1"


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def desktops():
    # The user's Display property can point to an inactive console.
    sessions = output("loginctl", "show-user", str(os.getuid()), "-p", "Sessions", "--value")
    for sid in sessions.split():
        details = output("loginctl", "show-session", sid, "-p", "Type", "-p", "Remote",
                         "-p", "Active", "-p", "Service", "-p", "Display", "-p", "User",
                         "-p", "Seat", "-p", "State", "-p", "VTNr")
        info = dict(line.split("=", 1) for line in details.splitlines())
        print(f"Session {sid}: {info.get('Type')} service={info.get('Service')} "
              f"remote={info.get('Remote')} active={info.get('Active')} "
              f"seat={info.get('Seat', '-')} state={info.get('State')} "
              f"display={info.get('Display', '-')} vt={info.get('VTNr')}")
        # XRDP can advertise Remote=no and Active=yes. It has no physical seat.
        if (info.get("User") == str(os.getuid()) and info.get("Seat") == "seat0"
                and not info.get("Service", "").startswith("xrdp")
                and info.get("Active") == "yes" and info.get("State") != "closing"
                and info.get("Remote") == "no" and info.get("Type") in ("wayland", "x11")):
            yield info


def display_options(session, runtime):
    if session["Type"] == "wayland":
        sockets = [p.name for p in runtime.glob("wayland-*")
                   if p.is_socket() and p.owner() == HOME.owner()]
        if len(sockets) != 1:
            raise SystemExit(f"Expected one local Wayland socket, found {len(sockets)}.")
        return ["--setenv=WAYLAND_DISPLAY=" + sockets[0]]
    display = session.get("Display", "")
    if not re.fullmatch(r":\d+(\.\d+)?", display):
        raise SystemExit("Could not determine the local X11 display.")
    return ["--setenv=WAYLAND_DISPLAY=", "--setenv=DISPLAY=" + display,
            "--setenv=XAUTHORITY=" + str(HOME / ".Xauthority")]


def arguments(raw):
    args = raw.decode(errors="replace").rstrip("\0").split("\0")
    # Chromium can replace argv with one space-separated process title.
    if len(args) == 1:
        try:
            return shlex.split(args[0])
        except ValueError:
            return []
    return args


def browser(pid, platform):
    # Match Chromium's network helper back to this kiosk, ignoring other tabs
    # in normal browser profiles and unrelated clients of the same server.
    while pid > 1:
        proc = Path("/proc") / str(pid)
        try:
            if proc.stat().st_uid != os.getuid():
                break
            # Chromium can name its helper NetworkService.
            name = (proc / "comm").read_text().lower()
            if "chrom" not in name and "network" not in name:
                break
            args = arguments((proc / "cmdline").read_bytes())
            if all(arg in args for arg in ("--kiosk", URL, "--ozone-platform=" + platform,
                                           "--user-data-dir=" + str(STATE / "profile"))):
                return pid
            status = (proc / "status").read_text()
            pid = int(re.search(r"^PPid:\s+(\d+)", status, re.M)[1])
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            break
    return None


def connections(platform):
    rows = output("ss", "-tHnpiO", "state", "established",
                  "( dst 127.0.0.1 and dport = :3000 )")
    for line in rows.splitlines():
        received = re.search(r"bytes_received:(\d+)", line)
        if received:
            for pid in re.findall(r"pid=(\d+)", line):
                owner = browser(int(pid), platform)
                if owner:
                    yield (owner, line.split()[2]), int(received[1])


def x11_window(display, owner):
    if not shutil.which("xprop"):
        print("xprop unavailable. Could not check the X11 window.")
        return False
    command = ("xprop", "-display", display)
    windows = output(*command, "-root", "_NET_CLIENT_LIST")
    for window in re.findall(r"0x[0-9a-fA-F]+", windows):
        try:
            props = output(*command, "-id", window, "_NET_WM_PID", "_NET_WM_STATE", "_NET_WM_NAME")
        except subprocess.CalledProcessError:
            continue  # A window may close between queries.
        if (re.search(rf"_NET_WM_PID.*= {owner}\b", props) and "OBD2 Dashboard" in props
                and "_NET_WM_STATE_FULLSCREEN" in props):
            print(f"OBD2 Dashboard fullscreen window confirmed on {display}.")
            return True
    return False


def verify(platform, display=None):
    previous = {}
    consecutive = {}
    for _ in range(20):
        current = dict(connections(platform))
        for key, amount in current.items():
            if key in previous and amount > previous[key]:
                consecutive[key] = consecutive.get(key, 0) + 1
                if consecutive[key] >= 3:
                    if display and not x11_window(display, key[0]):
                        raise SystemExit("Received traffic but could not verify a fullscreen dashboard window.")
                    print(f"Verified Chromium PID {key[0]} on {platform} with --kiosk, "
                          f"dedicated profile and {URL}. Dashboard traffic advanced for 6 seconds.")
                    return
            else:
                consecutive[key] = 0
        previous = current
        time.sleep(2)
    raise SystemExit("No sustained dashboard traffic from the graphical kiosk. Check its browser.log.")


UNIT = "obd2dashboard-kiosk.service"


def stop_test():
    # Only the temporary gio launch created by start-kiosk is in scope.
    props = output("systemctl", "--user", "show", UNIT, "-p", "Transient", "-p", "ExecStart")
    if "Transient=yes" in props and f"gio launch {ENTRY}" in props:
        subprocess.run(["systemctl", "--user", "stop", UNIT], check=True)
        print("Stopped the transient kiosk test launcher.")
    else:
        print("No matching transient kiosk launcher.")


def diagnostics():
    print("Local X11 sockets:", [p.name for p in Path("/tmp/.X11-unix").glob("X*") if p.is_socket()])
    print("X11 tools available:", [tool for tool in ("xprop", "xrandr", "xwininfo") if shutil.which(tool)])
    print("Display manager state:", subprocess.run(
        ["systemctl", "is-active", "display-manager"], capture_output=True, text=True).stdout.strip())
    log = STATE / "browser.log"
    if log.is_file():
        text = log.read_text(errors="replace").lower()
        for reason in ("missing x server", "authorization required", "cannot open display",
                       "profile appears to be in use", "platform failed to initialize"):
            if reason in text:
                print("Kiosk browser reported", reason)


def main(operation):
    sessions = list(desktops())
    subprocess.run(["bash", "kiosk.sh", "status"], check=True)
    runtime = Path("/run/user") / str(os.getuid())
    print("Local Wayland sockets:", sum(p.is_socket() for p in runtime.glob("wayland-*")))
    for name in ("labwc", "wayfire", "lxsession", "Xwayland"):
        if subprocess.run(["pgrep", "-u", str(os.getuid()), "-x", name],
                          stdout=subprocess.DEVNULL).returncode == 0:
            print(f"{name} running for the desktop account")
    os.environ["XDG_RUNTIME_DIR"] = str(runtime)
    os.environ["DBUS_SESSION_BUS_ADDRESS"] = "unix:path=" + str(runtime / "bus")
    diagnostics()
    if operation == "stop-test":
        stop_test()
        return
    if operation == "status":
        return
    if len(sessions) != 1:
        raise SystemExit(f"Expected one physical desktop on seat0, found {len(sessions)}.")
    desktop = sessions[0]
    options = display_options(desktop, runtime)
    display = None
    if desktop["Type"] == "x11":
        display = desktop["Display"]
        os.environ["XAUTHORITY"] = str(HOME / ".Xauthority")
        if shutil.which("xrandr"):
            result = subprocess.run(["xrandr", "--display", display, "--listactivemonitors"],
                                    capture_output=True, text=True, timeout=5)
            if result.returncode:
                raise SystemExit("Physical X11 display is not accessible to the desktop user.")
            print(result.stdout.strip())
        if shutil.which("xprop"):
            root = output("xprop", "-display", display, "-root", "_NET_ACTIVE_WINDOW")
            active = re.search(r"0x[1-9a-fA-F][0-9a-fA-F]*", root)
            if active:
                props = output("xprop", "-display", display, "-id", active[0],
                               "_NET_WM_NAME", "_NET_WM_STATE", "_NET_WM_PID")
                if "OBD2 Dashboard" in props:
                    print("Active X11 window is OBD2 Dashboard. Fullscreen:",
                          "_NET_WM_STATE_FULLSCREEN" in props)
    if operation == "start":
        # Launch the actual XDG entry. A transient user service keeps the
        # desktop process independent of the runner's lifetime.
        lock = STATE / "lock"
        if not lock.exists() or subprocess.run(["flock", "-n", str(lock), "true"]).returncode == 0:
            subprocess.run(["systemd-run", "--user", "--collect", "--unit=obd2dashboard-kiosk",
                            "--property=ExitType=cgroup", *options,
                            "gio", "launch", str(ENTRY)], check=True)
        else:
            print("Supervisor already running. Checking the existing browser.")
    verify(desktop["Type"], display)


if __name__ == "__main__":
    if sys.argv[1:] not in (["start"], ["status"], ["stop-test"], ["verify"]):
        raise SystemExit("Usage: python3 verify-kiosk.py start|status|stop-test|verify")
    main(sys.argv[1])
