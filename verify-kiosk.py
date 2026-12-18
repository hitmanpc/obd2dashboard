"""Verify the installed Pi kiosk from a non-graphical runner, as the desktop user."""
import os
from pathlib import Path
import re
import shlex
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
                         "-p", "Active", "-p", "Service", "-p", "Display", "-p", "User")
        info = dict(line.split("=", 1) for line in details.splitlines())
        print(f"Session {sid}: {info.get('Type')} service={info.get('Service')} "
              f"remote={info.get('Remote')} active={info.get('Active')}")
        if (info.get("User") == str(os.getuid()) and info.get("Active") == "yes"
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
    return ["--setenv=WAYLAND_DISPLAY=", "--setenv=DISPLAY=" + display]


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
            if proc.stat().st_uid != os.getuid() or "chrom" not in (proc / "comm").read_text():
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


def verify(platform):
    previous = {}
    consecutive = {}
    for _ in range(20):
        current = dict(connections(platform))
        for key, amount in current.items():
            if key in previous and amount > previous[key]:
                consecutive[key] = consecutive.get(key, 0) + 1
                if consecutive[key] >= 3:
                    print(f"Verified Chromium PID {key[0]} on {platform} with --kiosk, "
                          f"dedicated profile and {URL}. Dashboard traffic advanced for 6 seconds.")
                    return
            else:
                consecutive[key] = 0
        previous = current
        time.sleep(2)
    raise SystemExit("No sustained dashboard traffic from the graphical kiosk. Check its browser.log.")


def main(operation):
    sessions = list(desktops())
    subprocess.run(["bash", "kiosk.sh", "status"], check=True)
    runtime = Path("/run/user") / str(os.getuid())
    print("Local Wayland sockets:", sum(p.is_socket() for p in runtime.glob("wayland-*")))
    for name in ("labwc", "wayfire", "lxsession", "Xwayland"):
        if subprocess.run(["pgrep", "-u", str(os.getuid()), "-x", name],
                          stdout=subprocess.DEVNULL).returncode == 0:
            print(f"{name} running for the desktop account")
    if operation == "status":
        return
    if len(sessions) != 1:
        raise SystemExit(f"Expected one active local desktop, found {len(sessions)}.")
    desktop = sessions[0]
    if operation == "start":
        # Launch the actual XDG entry. A transient user service keeps the
        # desktop process independent of the runner's lifetime.
        os.environ["XDG_RUNTIME_DIR"] = str(runtime)
        os.environ["DBUS_SESSION_BUS_ADDRESS"] = "unix:path=" + str(runtime / "bus")
        lock = STATE / "lock"
        if not lock.exists() or subprocess.run(["flock", "-n", str(lock), "true"]).returncode == 0:
            subprocess.run(["systemd-run", "--user", "--collect", "--unit=obd2dashboard-kiosk",
                            "--property=ExitType=cgroup", *display_options(desktop, runtime),
                            "gio", "launch", str(ENTRY)], check=True)
        else:
            print("Supervisor already running. Checking the existing browser.")
    verify(desktop["Type"])


if __name__ == "__main__":
    if sys.argv[1:] not in (["start"], ["status"], ["verify"]):
        raise SystemExit("Usage: python3 verify-kiosk.py start|status|verify")
    main(sys.argv[1])
