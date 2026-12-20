#!/usr/bin/env python3
from __future__ import annotations

import importlib.util
import json
import os
import pathlib
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
GUARD_PATH = ROOT / "agent-plugin/antigravity/edit-guard.py"
ADD_GUARD = ROOT / "agent-plugin/antigravity/add-edit-guard.py"

spec = importlib.util.spec_from_file_location("edit_guard", GUARD_PATH)
assert spec and spec.loader
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)


class AgyEditGuardTest(unittest.TestCase):
    def setUp(self) -> None:
        # The temp folders count as scratch space, where writes pass; the tests' "workspace" lives
        # in one, so here scratch space is a folder of its own (`self.scratch`).
        self._roots = guard.scratch_roots
        self._scratch_dir = tempfile.TemporaryDirectory()
        self.scratch = os.path.realpath(self._scratch_dir.name)
        guard.scratch_roots = lambda: [(self.scratch, 1)]

    def tearDown(self) -> None:
        guard.scratch_roots = self._roots
        self._scratch_dir.cleanup()

    def decide(self, cmd: str, cwd: str) -> str:
        return guard.evaluate({"toolCall": {"name": "run_command", "args": {"CommandLine": cmd}}, "cwd": cwd})["decision"]

    def test_edit_file_unique_match_required(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            p = pathlib.Path(tmp) / "cfg.toml"
            p.write_text('a = 1\nitem = "x"\nb = 2\nitem = "x"\n', encoding="utf-8")

            # Unique target -> allow
            res_ok = guard.evaluate({
                "toolCall": {"name": "edit_file", "args": {"Path": str(p), "Target": "a = 1\n", "Replacement": "a = 2\n"}},
                "cwd": tmp,
            })
            self.assertEqual(res_ok["decision"], "allow")

            # Duplicate target -> deny (blocks silent replace-all)
            res_dup = guard.evaluate({
                "toolCall": {"name": "edit_file", "args": {"Path": str(p), "Target": 'item = "x"\n', "Replacement": 'item = "y"\n'}},
                "cwd": tmp,
            })
            self.assertEqual(res_dup["decision"], "deny")
            self.assertIn("matched 2 times", res_dup["reason"])

            # Duplicate target inside Edits batch -> deny
            res_batch_dup = guard.evaluate({
                "toolCall": {
                    "name": "edit_file",
                    "args": {
                        "Path": str(p),
                        "Edits": [
                            {"Target": "a = 1\n", "Replacement": "a = 2\n"},
                            {"Target": 'item = "x"\n', "Replacement": 'item = "y"\n'},
                        ],
                    },
                },
                "cwd": tmp,
            })
            self.assertEqual(res_batch_dup["decision"], "deny")
            self.assertIn("matched 2 times", res_batch_dup["reason"])

            # Missing target -> deny
            res_miss = guard.evaluate({
                "toolCall": {"name": "edit_file", "args": {"Path": str(p), "Target": "nope = 9\n", "Replacement": ""}},
                "cwd": tmp,
            })
            self.assertEqual(res_miss["decision"], "deny")

    def test_write_file_blocks_overwrite_of_existing_nonempty_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            new_file = pathlib.Path(tmp) / "new.txt"
            empty_file = pathlib.Path(tmp) / "empty.txt"
            existing_file = pathlib.Path(tmp) / "existing.txt"
            empty_file.write_text("", encoding="utf-8")
            existing_file.write_text("important content\n", encoding="utf-8")

            # Brand-new file -> allow
            self.assertEqual(
                guard.evaluate({"toolCall": {"name": "write_file", "args": {"Path": str(new_file), "Content": "hi"}}})["decision"],
                "allow",
            )
            # 0-byte placeholder -> allow
            self.assertEqual(
                guard.evaluate({"toolCall": {"name": "write_file", "args": {"Path": str(empty_file), "Content": "hi", "Overwrite": True}}})["decision"],
                "allow",
            )
            # Append=True -> allow
            self.assertEqual(
                guard.evaluate({"toolCall": {"name": "write_file", "args": {"Path": str(existing_file), "Content": "more\n", "Append": True}}})["decision"],
                "allow",
            )
            # Overwriting existing non-empty file -> deny
            res_deny = guard.evaluate({
                "toolCall": {"name": "write_file", "args": {"Path": str(existing_file), "Content": "wiped", "Overwrite": True}}
            })
            self.assertEqual(res_deny["decision"], "deny")
            self.assertIn("edit_file", res_deny["reason"])

    def test_run_command_is_not_gated(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            cmds = [
                "git status -sb && git diff",
                "echo hi >> notes.md",
                "rsync -rt src/ .worktrees/branch/src/",
                "python3 -c 'import pathlib; pathlib.Path(\"x\").write_text(\"y\")'",
            ]
            for cmd in cmds:
                self.assertEqual(self.decide(cmd, tmp), "allow", f"run_command should not be gated: {cmd}")

    def test_write_file_may_overwrite_in_scratch_space(self) -> None:
        p = pathlib.Path(self.scratch, "page.html")
        p.write_text("old", encoding="utf-8")
        res = guard.evaluate({"toolCall": {"name": "write_file", "args": {"Path": str(p), "Content": "new"}}})
        self.assertEqual(res["decision"], "allow")

        # A symlink in scratch space pointing outside scratch space is still protected.
        with tempfile.TemporaryDirectory() as work:
            real = pathlib.Path(work, "real.txt")
            real.write_text("keep", encoding="utf-8")
            link = pathlib.Path(self.scratch, "link.txt")
            os.symlink(real, link)
            res_link = guard.evaluate({"toolCall": {"name": "write_file", "args": {"Path": str(link), "Content": "wiped"}}})
            self.assertEqual(res_link["decision"], "deny")

    def test_cli_failsafe_and_installer_idempotency(self) -> None:
        # Malformed stdin never crashes (fail-open to allow so agy doesn't brick on bad JSON).
        res = subprocess.run(["python3", str(GUARD_PATH)], input="{not-json", capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(res.stdout.strip()), {"decision": "allow"})

        with tempfile.TemporaryDirectory() as tmp:
            home = pathlib.Path(tmp)
            (home / ".gemini/antigravity-cli").mkdir(parents=True)
            hooks_file = home / ".gemini/config/hooks.json"
            hooks_file.parent.mkdir(parents=True)
            hooks_file.write_text(
                json.dumps({
                    "herdr-agent-note": {"Stop": [{"command": "x"}]},
                    "herdr-edit-guard": {
                        "PreToolUse": [{
                            "matcher": "edit_file|write_file|run_command",
                            "hooks": [{"type": "command", "command": "~/.local/bin/agy-edit-guard", "timeout": 10}],
                        }]
                    },
                }),
                encoding="utf-8",
            )

            env = {**os.environ, "HOME": str(home)}
            r1 = subprocess.run(["python3", str(ADD_GUARD)], env=env, capture_output=True, text=True, check=True)
            self.assertIn("edit-guard", r1.stdout)
            data = json.loads(hooks_file.read_text(encoding="utf-8"))
            self.assertIn("herdr-agent-note", data)
            self.assertIn("herdr-edit-guard", data)
            matcher = data["herdr-edit-guard"]["PreToolUse"][0]["matcher"]
            self.assertNotIn("run_command", matcher)

            baks = list(hooks_file.parent.glob("*.bak-*"))
            self.assertEqual(len(baks), 1)
            r2 = subprocess.run(["python3", str(ADD_GUARD)], env=env, capture_output=True, text=True, check=True)
            self.assertEqual(r2.stdout.strip(), "")
            self.assertEqual(list(hooks_file.parent.glob("*.bak-*")), baks)


if __name__ == "__main__":
    unittest.main()
