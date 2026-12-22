#!/usr/bin/env python3
"""agent-note for Pi and omp: `agent-note pi <event>`, which their extension (agent-plugin/pi/agent-note.js)
runs, labels the terminal and names a session nobody named; and agent-plugin/pi/add-agent-note.py,
which links the extension into each agent's folder (and omp into ~/.local/bin). hc and Haiku are
stubbed."""
from __future__ import annotations

import contextlib
import importlib.machinery
import importlib.util
import io
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True  # no __pycache__ beside agent-note in the repo
ROOT = pathlib.Path(__file__).resolve().parents[1]
STATE = tempfile.mkdtemp()
os.environ["XDG_STATE_HOME"] = STATE  # read once, as agent-note loads

loader = importlib.machinery.SourceFileLoader("agent_note", str(ROOT / "agent-plugin/shared/agent-note"))
spec = importlib.util.spec_from_loader("agent_note", loader)
assert spec
note = importlib.util.module_from_spec(spec)
loader.exec_module(note)


class PiNote(unittest.TestCase):
    def setUp(self) -> None:
        self.hc: list[tuple[str, ...]] = []
        self.labels: dict[str, str] = {}
        self.asked = 0
        os.environ["HC_TERMINAL_ID"] = "t9"
        os.environ.pop("HC_VIA", None)
        os.environ.pop("SLURM_SUBMIT_HOST", None)

        def hc(*args):
            self.hc.append(args)
            return json.dumps({"labels": self.labels}) if args[0] == "get" else ""

        def haiku(system, message, wait=60):
            self.asked += 1
            return "CSV export garbled text"

        note.hc, note.haiku = hc, haiku
        self.sid = f"s{id(self)}-{self._testMethodName}"

    def run_note(self, **event) -> str:
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            note.pi_note({"agent": "pi", "session_id": self.sid, "cwd": "/home/me/web-app", **event})
        return out.getvalue().strip()

    def labeled(self) -> list[str]:
        return [p for a in self.hc if a[0] == "label" for p in a[2:]]

    def test_a_prompt_and_a_reply(self) -> None:
        self.run_note(hook="prompt", prompt="fix   the\nparser", named=True)
        self.assertEqual(self.labeled(), ["note.state=working", "note.prompt=fix the parser", "note.ask=",
                                          f"note.session={self.sid}", "note.cwd=/home/me/web-app", "note.host="])
        self.hc.clear()
        self.run_note(hook="stop", reply="Fixed it.\n\nThe parser skips blank lines now.", named=True)
        self.assertIn("note.state=idle", self.labeled())
        self.assertTrue(any(p.startswith("note.said=Fixed it.") for p in self.labeled()))

    def test_a_session_start(self) -> None:
        self.run_note(hook="start", source="resume", prompt="fix the parser", reply="Done.")
        self.assertEqual(self.labeled()[:4], ["note.state=idle", "note.prompt=fix the parser", "note.said=Done.", "note.ask="])
        self.hc.clear()
        self.run_note(hook="start", source="new")
        self.assertEqual(self.labeled()[:4], ["note.state=idle", "note.prompt=", "note.said=", "note.ask="])

    def test_a_session_nobody_named_gets_a_name_once(self) -> None:
        self.assertEqual(self.run_note(hook="prompt", prompt="the csv export shows garbled text", named=False, prompts=1,
                                       first="the csv export shows garbled text"), "csv-export-garbled-text")
        # Not given to the session yet (the agent quit, say): the same name again, no new call.
        self.assertEqual(self.run_note(hook="stop", reply="ok", named=False, prompts=1), "csv-export-garbled-text")
        self.assertEqual(self.asked, 1)
        # Named by someone: nothing.
        self.assertEqual(self.run_note(hook="prompt", prompt="next", named=True), "")

    def test_no_name_past_the_first_prompts_or_from_a_start(self) -> None:
        self.assertEqual(self.run_note(hook="prompt", prompt="the csv export shows garbled text", named=False, prompts=4), "")
        self.assertEqual(self.run_note(hook="start", source="new", named=False), "")
        self.assertEqual(self.asked, 0)

    def test_the_terminals_note_name_is_taken_as_it_is(self) -> None:
        self.labels = {"note.name": "explain-api-fix"}
        self.assertEqual(self.run_note(agent="omp", hook="prompt", prompt="Read gpu1/t5 session", named=False, prompts=1), "explain-api-fix")
        self.assertIn(("label", "t9", "note.name="), self.hc)
        self.assertEqual(self.asked, 0)

    def test_omps_namer_leaves_out_what_omp_added_to_its_environment(self) -> None:
        # omp reads its .env files into its environment: an Anthropic key there isn't Claude's login.
        seen = []
        note.haiku = lambda system, message, wait=60: seen.append(dict(note.claude_env())) or "CSV export garbled text"
        launched = [f"{k}={v}" for k, v in os.environ.items() if k != "ANTHROPIC_BASE_URL"]
        before, proc_args = dict(os.environ), note.proc_args
        try:
            os.environ["ANTHROPIC_BASE_URL"] = "https://gateway.example"
            note.proc_args = lambda pid: (["omp"], launched)
            self.assertEqual(self.run_note(agent="omp", hook="prompt", prompt="the csv export shows garbled text",
                                           named=False, prompts=1), "csv-export-garbled-text")
            self.assertNotIn("ANTHROPIC_BASE_URL", seen[0])
            self.assertEqual(seen[0].get("HOME"), before.get("HOME"))
        finally:
            note.proc_args = proc_args
            os.environ.clear()
            os.environ.update(before)

    def test_outside_hc_nothing(self) -> None:
        del os.environ["HC_TERMINAL_ID"]
        self.assertEqual(self.run_note(hook="prompt", prompt="the csv export shows garbled text", named=False, prompts=1), "")
        self.assertEqual(self.hc, [])

    def test_the_command_line(self) -> None:
        env = {k: v for k, v in os.environ.items() if k != "HC_TERMINAL_ID"}
        r = subprocess.run([sys.executable, str(ROOT / "agent-plugin/shared/agent-note"), "pi", json.dumps({"hook": "prompt"})],
                           env=env, capture_output=True, text=True, stdin=subprocess.DEVNULL)
        self.assertEqual((r.returncode, r.stdout, r.stderr), (0, "", ""))


class AddAgentNote(unittest.TestCase):
    def run_add(self, home: str, path: str = "/usr/bin:/bin") -> str:
        env = {"HOME": home, "PATH": path}
        r = subprocess.run([sys.executable, str(ROOT / "agent-plugin/pi/add-agent-note.py")], env=env, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout

    def test_links_where_the_agents_are(self) -> None:
        with tempfile.TemporaryDirectory() as home:
            src = pathlib.Path(home, ".local/share/agent-note/agent-note.js")
            src.parent.mkdir(parents=True)
            src.write_text("export default function () {}\n")
            pathlib.Path(home, ".pi/agent").mkdir(parents=True)
            omp = pathlib.Path(home, ".bun/bin/omp")
            omp.parent.mkdir(parents=True)
            omp.write_text("#!/bin/sh\n")
            omp.chmod(0o755)
            out = self.run_add(home)
            pi_ext = pathlib.Path(home, ".pi/agent/extensions/agent-note.js")
            self.assertEqual(os.readlink(pi_ext), str(src))
            self.assertFalse(pathlib.Path(home, ".omp").exists(), "no omp folder made where omp never ran")
            self.assertEqual(os.readlink(pathlib.Path(home, ".local/bin/omp")), str(omp))
            self.assertIn("Pi:", out)
            self.assertEqual(self.run_add(home), "", "nothing twice")
            # A file of another kind in its place is moved aside.
            pathlib.Path(home, ".omp/agent/extensions").mkdir(parents=True)
            mine = pathlib.Path(home, ".omp/agent/extensions/agent-note.js")
            mine.write_text("// mine\n")
            self.run_add(home)
            self.assertEqual(os.readlink(mine), str(src))
            self.assertEqual([p.read_text() for p in mine.parent.glob("agent-note.js.bak-*")], ["// mine\n"])

    def test_no_omp_link_when_another_omp_is_on_path(self) -> None:
        with tempfile.TemporaryDirectory() as home:
            src = pathlib.Path(home, ".local/share/agent-note/agent-note.js")
            src.parent.mkdir(parents=True)
            src.write_text("export default function () {}\n")
            for d in (".bun/bin", "brew/bin"):
                p = pathlib.Path(home, d, "omp")
                p.parent.mkdir(parents=True)
                p.write_text("#!/bin/sh\n")
                p.chmod(0o755)
            self.run_add(home, f"{home}/brew/bin:/usr/bin:/bin")
            self.assertFalse(pathlib.Path(home, ".local/bin/omp").exists())


if __name__ == "__main__":
    unittest.main()
