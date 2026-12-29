#!/usr/bin/env python3
"""Run local checks and write a PR draft to stdout. Never publish the draft."""

import argparse
import platform
from pathlib import Path
import shlex
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
CHECKS = {
    "environment": ["bash", "tests/check-environment.sh"],
    "python": [sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py"],
    "backend": ["dotnet", "test", "obd2dashboard.sln", "--configuration", "Release"],
    "frontend": ["npm", "--prefix", "frontend", "test", "--", "--run"],
    "kiosk": ["bash", "tests/kiosk.sh"],
    "verify-kiosk": [sys.executable, "-B", "tests/verify-kiosk.py"],
}
DIFFS = [
    ["git", "diff", "--check", "origin/main...HEAD"],
    ["git", "diff", "--cached", "--check"],
    ["git", "diff", "--check"],
]


def run_check(command):
    try:
        result = subprocess.run(command, cwd=ROOT, stdin=subprocess.DEVNULL,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=600)
    except subprocess.TimeoutExpired:
        return "Timed out"
    except OSError:
        return "Could not start"
    return "Passed" if result.returncode == 0 else f"Failed (exit {result.returncode})"


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True, stderr=subprocess.DEVNULL).strip()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--summary", required=True, help="Public change summary")
    parser.add_argument("--issue", type=int, action="append", default=[], help="Issue number (repeatable)")
    parser.add_argument("--check", choices=CHECKS, action="append", required=True,
                        help="Run this check in addition to local Git diff checks (repeatable)")
    parser.add_argument("--hardware", action="append", help="Outstanding hardware check (repeatable)")
    parser.add_argument("--rollback", help="Rollback steps for deployment changes")
    args = parser.parse_args(argv)
    try:
        revision = git("rev-parse", "--short=12", "HEAD")
        dirty = bool(git("status", "--porcelain"))
    except (OSError, subprocess.CalledProcessError):
        parser.error("Cannot identify the Git checkout.")

    summary = [args.summary] + [f"Refs #{number}" for number in args.issue]
    verification = [f"Local checks on {platform.system()} {platform.machine()} at `{revision}`"
                    + (" with uncommitted changes." if dirty else "."), ""]
    failed = False
    for command in DIFFS + [CHECKS[name] for name in dict.fromkeys(args.check)]:
        result = run_check(command)
        failed |= result != "Passed"
        # Report the command without leaking the caller's virtual environment path.
        label = ["python3" if arg == sys.executable else arg for arg in command]
        verification.append(f"- {result} — `{shlex.join(label)}`")
    if args.rollback:
        verification.extend(["", f"Rollback — {args.rollback}"])
    hardware = [f"- [ ] {item}" for item in args.hardware or ["Identify remaining Pi, display and vehicle checks."]]

    template = (ROOT / ".github/pull_request_template.md").read_text().splitlines()
    # Fill the summary and verification prompts, keeping the human checklist
    # and hardware validation guidance from the repository template.
    for heading, content in [("Change and related issues", summary), ("Verification", verification)]:
        start = template.index("## " + heading) + 1
        template[start] = "\n" + "\n".join(content)
    template.extend(["", *hardware])
    print("\n".join(template))
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
