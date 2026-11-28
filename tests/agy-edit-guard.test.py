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
                guard.evaluate({"toolCall": {"name": "write_file", "args": {"Path": str(new_file), "Content": "hi"}}} )["decision"],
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

    def test_run_command_gates_script_writes_and_allows_reads(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            writer_py = pathlib.Path(tmp) / "mutate.py"
            writer_py.write_text('import pathlib\npathlib.Path("a").write_text("b")\n', encoding="utf-8")
            reader_py = pathlib.Path(tmp) / "inspect_cfg.py"
            reader_py.write_text('import json\nprint(json.load(open("a.json")))\n', encoding="utf-8")
            test_py = pathlib.Path(tmp) / "sample.test.py"
            test_py.write_text('import pathlib\npathlib.Path("tmp").write_text("ok")\n', encoding="utf-8")

            safe_cmds = [
                "git status -sb && git diff",
                "ls -la /tmp 2>/dev/null || true",
                "echo warn >&2",
                'node -e \'const f = (x) => x > 1; console.log(f(2))\'',
                'python3 -c \'import json; print(list(json.load(open("a.json")).keys()))\'',
                f"python3 {reader_py}",
                f"python3 {test_py} -v",
                "bash -n install.sh",
            ]
            for cmd in safe_cmds:
                verdict = guard.evaluate({"toolCall": {"name": "run_command", "args": {"CommandLine": cmd}}, "cwd": tmp})
                self.assertEqual(verdict["decision"], "allow", f"Unexpectedly gated read-only command: {cmd} -> {verdict}")

            write_cmds = [
                "cat <<'EOF' > ~/.codex/config.toml\nx=1\nEOF",
                "echo hi >> notes.md",
                "sed -i '' 's/foo/bar/' file.txt",
                "python3 -c 'import pathlib; pathlib.Path(\"x\").write_text(\"y\")'",
                "python3 -c 'open(\"x\", \"w\").write(\"y\")'",
                "node -e 'require(\"fs\").writeFileSync(\"x\", \"y\")'",
                "cp a.txt b.txt",
                "tee output.txt",
                f"python3 {writer_py}",
            ]
            for cmd in write_cmds:
                verdict = guard.evaluate({"toolCall": {"name": "run_command", "args": {"CommandLine": cmd}}, "cwd": tmp})
                self.assertEqual(verdict["decision"], "force_ask", f"Missed file-writing command: {cmd}")

    def test_cli_failsafe_and_installer_idempotency(self) -> None:
        # Malformed stdin never crashes (fail-open to allow so agy doesn't brick on bad JSON).
        res = subprocess.run(["python3", str(GUARD_PATH)], input="{not-json", capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(res.stdout.strip()), {"decision": "allow"})

        with tempfile.TemporaryDirectory() as tmp:
            home = pathlib.Path(tmp)
            (home / ".gemini/antigravity-cli").mkdir(parents=True)
            hooks_file = home / ".gemini/config/hooks.json"
            hooks_file.parent.mkdir(parents=True)
            hooks_file.write_text(json.dumps({"herdr-agent-note": {"Stop": [{"command": "x"}]}}), encoding="utf-8")

            env = {**os.environ, "HOME": str(home)}
            r1 = subprocess.run(["python3", str(ADD_GUARD)], env=env, capture_output=True, text=True, check=True)
            self.assertIn("edit-guard", r1.stdout)
            data = json.loads(hooks_file.read_text(encoding="utf-8"))
            self.assertIn("herdr-agent-note", data)
            self.assertIn("herdr-edit-guard", data)

            baks = list(hooks_file.parent.glob("*.bak-*"))
            r2 = subprocess.run(["python3", str(ADD_GUARD)], env=env, capture_output=True, text=True, check=True)
            self.assertEqual(r2.stdout.strip(), "")
            self.assertEqual(list(hooks_file.parent.glob("*.bak-*")), baks)


if __name__ == "__main__":
    unittest.main()
