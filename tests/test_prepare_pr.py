from contextlib import redirect_stdout
import importlib.util
from io import StringIO
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("prepare_pr", ROOT / "scripts/prepare-pr.py")
prepare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prepare)


class DraftTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        template = Path(".github/pull_request_template.md")
        (self.root / template).parent.mkdir()
        (self.root / template).write_bytes((ROOT / template).read_bytes())
        self.git("init", "-q")
        self.git("add", ".")
        self.git("commit", "-qm", "base")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")
        self.check = self.root / "test.py"
        self.check.write_text("print('private log line')\n")

    def git(self, *args):
        return subprocess.check_output(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                                        *args], cwd=self.root, text=True).strip()

    def draft(self, *args):
        output = StringIO()
        with patch.object(prepare, "ROOT", self.root), patch.dict(prepare.CHECKS,
                {"example": [sys.executable, "test.py"]}), redirect_stdout(output):
            code = prepare.main(["--summary", "Exercise the draft generator", "--check", "example", *args])
        return code, output.getvalue()

    def test_template_and_failed_check_without_logs(self):
        self.check.write_text("print('private output')\nraise SystemExit('private error')\n")
        code, draft = self.draft("--issue", "35", "--hardware", "Check panel readability",
                                 "--rollback", "Restore previous revision")
        self.assertEqual(code, 1)
        self.assertIn("Failed (exit 1) — `python3 test.py`", draft)
        self.assertNotIn("private", draft)
        self.assertIn(self.git("rev-parse", "--short=12", "HEAD"), draft)
        self.assertIn("with uncommitted changes", draft)
        self.assertIn("Refs #35", draft)
        self.assertIn("- [ ] Attached a screenshot", draft)
        self.assertIn("- [ ] Check panel readability", draft)
        self.assertIn("Restore previous revision", draft)

    def test_checks_working_staged_and_committed_changes(self):
        self.git("add", "test.py")
        self.git("commit", "-qm", "test")
        code, draft = self.draft()
        self.assertEqual(code, 0)
        self.assertIn("Passed — `python3 test.py`", draft)
        self.assertNotIn("private log line", draft)
        self.assertNotIn("uncommitted", draft)
        self.check.write_text("pass  \n")
        for change, command in [((), "git diff --check"), (("add", "test.py"), "git diff --cached --check"),
                                (("commit", "-qm", "space"), "git diff --check origin/main...HEAD")]:
            if change:
                self.git(*change)
            code, draft = self.draft()
            self.assertEqual(code, 1)
            self.assertIn(f"Failed (exit 2) — `{command}`", draft)
