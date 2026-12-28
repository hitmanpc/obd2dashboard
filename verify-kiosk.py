"""Verify the installed Pi kiosk from a non-graphical runner, as the desktop user."""
import os
from http.client import HTTPConnection, HTTPException
from collections import Counter
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import time

HOME = Path.home()
STATE = HOME / ".local/state/obd2dashboard"
RUNTIME = Path("/run/user") / str(os.getuid())
PROFILES = (STATE / "profile", RUNTIME / "obd2dashboard-kiosk", STATE / "obd2dashboard-kiosk")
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
            # The Chromium network service can use a different process title.
            if "chrom" in (proc / "comm").read_text().lower():
                args = arguments((proc / "cmdline").read_bytes())
                if (all(arg in args for arg in ("--kiosk", URL, "--ozone-platform=" + platform))
                        and any("--user-data-dir=" + str(path) in args for path in PROFILES)):
                    return pid
            status = (proc / "status").read_text()
            pid = int(re.search(r"^PPid:\s+(\d+)", status, re.M)[1])
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            break
    return None


def connections(platform, report=False):
    rows = output("ss", "-tHnpiO", "state", "established",
                  "( dst 127.0.0.1 and dport = :3000 )")
    if report:
        print("Dashboard sockets:", len(rows.splitlines()), "with visible PID:",
              rows.count("pid="), "with byte counters:", rows.count("bytes_received:"))
    for line in rows.splitlines():
        received = re.search(r"bytes_received:(\d+)", line)
        if received:
            for pid in re.findall(r"pid=(\d+)", line):
                owner = browser(int(pid), platform)
                if owner:
                    yield (owner, line.split()[2]), int(received[1])


def window_summary(props):
    # Classify known kiosk windows without publishing titles of unrelated apps.
    if "OBD2 Dashboard" in props:
        kind = "dashboard"
    elif re.search("keyring|gcr-prompter|gnome-keyring", props, re.I):
        kind = "keyring prompt"
    elif re.search("chromium|google-chrome", props, re.I):
        kind = "other Chromium window"
    else:
        return None
    return kind, "_NET_WM_STATE_FULLSCREEN" in props and "_NET_WM_STATE_HIDDEN" not in props


def x11_windows(display):
    command = ("xprop", "-display", display)
    windows = output(*command, "-root", "_NET_CLIENT_LIST", "_NET_ACTIVE_WINDOW")
    active = re.search(r"_NET_ACTIVE_WINDOW.*?(0x[0-9a-fA-F]+)", windows)
    for window in set(re.findall(r"0x[0-9a-fA-F]+", windows)) - {"0x0"}:
        try:
            props = output(*command, "-id", window, "_NET_WM_PID", "_NET_WM_STATE",
                           "_NET_WM_NAME", "WM_NAME", "WM_CLASS")
        except subprocess.CalledProcessError:
            continue
        summary = window_summary(props)
        if summary:
            pid = re.search(r"_NET_WM_PID.*= (\d+)", props)
            yield (*summary, bool(active and active[1] == window), int(pid[1]) if pid else None, window)


def window_geometry(report):
    fields = ("Width", "Height", "Absolute upper-left X", "Absolute upper-left Y")
    return tuple(int(re.search(re.escape(field) + r":\s*(-?\d+)", report)[1]) for field in fields)


def x11_window(display, owner):
    if not shutil.which("xprop"):
        print("xprop unavailable. Could not check the X11 window.")
        return False
    for kind, fullscreen, _, pid, window in x11_windows(display):
        if pid == owner and kind == "dashboard" and fullscreen:
            if (HOME / ".local/lib/obd2dashboard/wisecoco.py").is_file():
                from wisecoco import active_panel
                target = active_panel(output("xrandr", "--display", display, "--current"))
                actual = window_geometry(output("xwininfo", "-display", display, "-id", window))
                print("Wisecoco target and actual dashboard (width, height, x, y):", target, actual)
                if actual != target:
                    return False
            print(f"OBD2 Dashboard fullscreen window confirmed on {display}.")
            return True
    return False


def power_report(display):
    if not shutil.which("xset"):
        return None
    try:
        return subprocess.check_output(["xset", "-display", display, "q"], text=True,
                                       timeout=5, env=dict(os.environ, LC_ALL="C"))
    except (OSError, subprocess.SubprocessError):
        return None


def display_asleep(display):
    # xset omits the monitor state when display power management is disabled.
    report = power_report(display)
    if report is None:
        print("Could not check whether the display is asleep.")
        return False
    state = re.search(r"^\s*Monitor is (.+)$", report, re.M)
    if state:
        print("Display power state:", state[1].strip())
    return bool(state and state[1].strip() != "On")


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
                    if display and display_asleep(display):
                        raise SystemExit("The dashboard is running but the display is asleep. "
                                         "Move the mouse or refresh the kiosk to wake it.")
                    print(f"Verified Chromium PID {key[0]} on {platform} with --kiosk, "
                          f"dedicated profile and {URL}. Dashboard traffic advanced for 6 seconds.")
                    return
            else:
                consecutive[key] = 0
        previous = current
        time.sleep(2)
    raise SystemExit("No sustained dashboard traffic from the graphical kiosk. Check its browser.log.")


UNIT = "obd2dashboard-kiosk.service"


def start_kiosk(options):
    # The supervisor can release its lock before systemd finishes collecting
    # the transient cgroup. Reuse its name so competing starts cannot overlap.
    lock = STATE / "lock"
    command = ["systemd-run", "--user", "--collect", "--unit=" + UNIT,
               "--property=ExitType=cgroup", *options, "gio", "launch", str(ENTRY)]
    retries = 10
    for attempt in range(retries + 1):
        if lock.exists():
            check = subprocess.run(["flock", "-n", str(lock), "true"])
            if check.returncode == 1:
                print("Supervisor already running. Checking the existing browser.")
                return
            check.check_returncode()
        result = subprocess.run(command, stderr=subprocess.PIPE, text=True, timeout=10,
                                env=dict(os.environ, LC_ALL="C"))
        if result.returncode == 0 or f"Unit {UNIT} was already loaded" not in result.stderr:
            print(result.stderr, end="", file=sys.stderr)
            result.check_returncode()
            return
        if attempt == retries:
            raise SystemExit(f"{UNIT} is still loaded after {retries} retries. "
                             "Check the user service before retrying start-kiosk.")
        if attempt == 0:
            print(f"Waiting for systemd to release {UNIT}.")
        time.sleep(1)


def stop_test():
    # Only the temporary gio launch created by start-kiosk is in scope.
    props = output("systemctl", "--user", "show", UNIT, "-p", "Transient", "-p", "ExecStart")
    if "Transient=yes" in props and f"gio launch {ENTRY}" in props:
        subprocess.run(["systemctl", "--user", "stop", UNIT], check=True)
        print("Stopped the transient kiosk test launcher.")
    else:
        print("No matching transient kiosk launcher.")


def browser_status(platform):
    for proc in Path("/proc").glob("[0-9]*"):
        try:
            if proc.stat().st_uid != os.getuid() or "chrom" not in (proc / "comm").read_text().lower():
                continue
            args = arguments((proc / "cmdline").read_bytes())
            if (any("--user-data-dir=" + str(path) in args for path in PROFILES)
                    and not any(arg.startswith("--type=") for arg in args)):
                print(f"Dedicated Chromium PID {proc.name} kiosk={'--kiosk' in args} "
                      f"url={URL in args} platform={'--ozone-platform=' + platform in args}")
        except (FileNotFoundError, PermissionError, ProcessLookupError):
            continue
    print("Matching dashboard connections:", len(list(connections(platform, report=True))))


def unit_status():
    connection = HTTPConnection("127.0.0.1", 3081, timeout=2)
    try:
        connection.request("GET", "/unit", headers={"Origin": "http://127.0.0.1:3000"})
        response = connection.getresponse()
        if response.status == 200 and response.read(5) in (b"", b"mph", b"km/h"):
            return "responding"
    except (OSError, HTTPException):
        pass
    finally:
        connection.close()
    return "unavailable"


def power_settings(report):
    # xset also reports unrelated keyboard and pointer settings.
    for line in report.splitlines():
        if re.match(r"^\s*(timeout:|Standby:|DPMS is |Monitor is )", line):
            yield line.strip()


def diagnostics():
    print("Kiosk speed unit helper:", unit_status())
    print("Local X11 sockets:", [p.name for p in Path("/tmp/.X11-unix").glob("X*") if p.is_socket()])
    print("X11 tools available:", [tool for tool in ("xprop", "xrandr", "xwininfo") if shutil.which(tool)])
    print("Display manager state:", subprocess.run(
        ["systemctl", "is-active", "display-manager"], capture_output=True, text=True).stdout.strip())
    # Report only the response code, never request headers or raw log lines.
    requests = STATE / "unit.log"
    if requests.is_file():
        statuses = re.findall(r'"POST /show-desktop HTTP/1\.[01]" (\d{3}) ', requests.read_text(errors="replace"))
        if statuses:
            print("Last Show desktop HTTP status:", statuses[-1])
    log = STATE / "browser.log"
    if log.is_file():
        text = log.read_text(errors="replace").lower()
        errors = Counter(re.findall(r"(?:error|fatal):([a-z0-9_/.-]+\.cc)", text))
        print("Chromium error sources:", errors.most_common(6))
        for reason in ("keyring", "singleton", "crashpad", "sandbox", "dbus", "missing x server", "authorization required", "cannot open display",
                       "profile appears to be in use", "platform failed to initialize"):
            if reason in text:
                print("Kiosk browser reported", reason)


def main(operation):
    sessions = list(desktops())
    if operation == "configure-wisecoco":
        if len(sessions) != 1 or sessions[0]["Type"] != "x11":
            raise SystemExit("Expected one active physical X11 session.")
        display_options(sessions[0], RUNTIME)
        os.environ.update(DISPLAY=sessions[0]["Display"], XAUTHORITY=str(HOME / ".Xauthority"))
        subprocess.run([sys.executable, "wisecoco.py", "install"], check=True)
        print(output("xrandr", "--listactivemonitors"))
        return
    subprocess.run(["bash", "kiosk.sh", "status"], check=operation != "status")
    runtime = RUNTIME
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
    if operation == "status" and len(sessions) != 1:
        return
    if len(sessions) != 1:
        raise SystemExit(f"Expected one physical desktop on seat0, found {len(sessions)}.")
    desktop = sessions[0]
    options = display_options(desktop, runtime)
    display = None
    if desktop["Type"] == "x11":
        display = desktop["Display"]
        os.environ["XAUTHORITY"] = str(HOME / ".Xauthority")
        report = power_report(display)
        if report is None:
            print("X11 power settings unavailable.")
        else:
            print("X11 power settings:", list(power_settings(report)))
        if shutil.which("xrandr"):
            result = subprocess.run(["xrandr", "--display", display, "--listactivemonitors"],
                                    capture_output=True, text=True, timeout=5)
            if result.returncode:
                raise SystemExit("Physical X11 display is not accessible to the desktop user.")
            print(result.stdout.strip())
        if shutil.which("xprop"):
            for kind, fullscreen, focused, pid, _ in x11_windows(display):
                print(f"X11 {kind} active={focused} fullscreen={fullscreen} "
                      f"kiosk={bool(pid and browser(pid, 'x11'))}")
    browser_status(desktop["Type"])
    if operation == "status":
        return
    if operation == "refresh":
        subprocess.run(["bash", "kiosk.sh", "refresh"], check=True)
    if operation in ("start", "refresh"):
        start_kiosk(options)
    verify(desktop["Type"], display)


if __name__ == "__main__":
    if sys.argv[1:] not in (["configure-wisecoco"], ["start"], ["refresh"], ["status"], ["stop-test"], ["verify"]):
        raise SystemExit("Usage: python3 verify-kiosk.py configure-wisecoco|start|refresh|status|stop-test|verify")
    main(sys.argv[1])
