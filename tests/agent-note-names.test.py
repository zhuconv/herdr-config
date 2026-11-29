#!/usr/bin/env python3
"""agent-note's names for Claude sessions (`agent-note claude-name`) and the hook that asks for
them (agent-plugin/claude/add-agent-note.py). The Haiku call is stubbed: short_name is replaced."""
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


def prompt_line(text):
    return json.dumps({"type": "user", "message": {"role": "user", "content": text}}) + "\n"


class ClaudeNameTest(unittest.TestCase):
    def setUp(self) -> None:
        self.calls: list[tuple[str, float]] = []
        self.answer: str | None = "CSV export"
        note.short_name = lambda prompt, wait=60: self.calls.append((prompt, wait)) or self.answer
        self.sid = f"s{id(self)}-{self._testMethodName}"

    def run_hook(self, **fields) -> str:
        event = {"hook_event_name": "UserPromptSubmit", "session_id": self.sid, "transcript_path": "",
                 "prompt": "把订单导出成 CSV 文件", "source": "user", **fields}
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            note.claude_name(event)
        return out.getvalue()

    def test_an_unnamed_session_gets_its_name_as_the_hooks_session_title(self) -> None:
        out = self.run_hook()
        self.assertEqual(json.loads(out), {"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "sessionTitle": "CSV export"}})
        self.assertEqual(self.calls, [("把订单导出成 CSV 文件", note.NAME_WAIT)])
        self.assertEqual(note.given_name("claude", self.sid), "CSV export")

    def test_a_named_session_keeps_its_name(self) -> None:
        self.assertEqual(self.run_hook(session_title="paper"), "")
        self.assertEqual(self.calls, [])

    def test_only_a_persons_prompts_name(self) -> None:
        for source in ("sdk", "system", "loop_wakeup", "schedule_wakeup", "poll_event"):
            self.assertEqual(self.run_hook(source=source), "", source)
        self.assertEqual(self.run_hook(agent_id="a1"), "")
        self.assertEqual(self.calls, [])
        self.assertTrue(self.run_hook(source=None))  # a build that doesn't say yet

    def test_a_short_prompt_waits_for_the_next(self) -> None:
        self.assertEqual(self.run_hook(prompt=" ok "), "")
        self.assertEqual(self.calls, [])
        self.assertEqual(note.tries("claude", self.sid), 0)

    def test_no_name_is_tried_again_up_to_name_within(self) -> None:
        self.answer = None
        for _ in range(note.NAME_WITHIN + 2):
            self.assertEqual(self.run_hook(), "")
        self.assertEqual(len(self.calls), note.NAME_WITHIN)

    def test_a_session_named_here_is_not_named_twice(self) -> None:
        self.run_hook()
        self.assertEqual(self.run_hook(), "")
        self.assertEqual(len(self.calls), 1)

    def test_a_resumed_session_with_a_history_stays_unnamed(self) -> None:
        with tempfile.NamedTemporaryFile("w", suffix=".jsonl", delete=False) as f:
            f.write(prompt_line("first task"))
            f.write(json.dumps({"type": "user", "message": {"role": "user", "content": [{"type": "tool_result", "content": "x"}]}}) + "\n")
            f.write(prompt_line("<command-name>/model</command-name>"))
            f.write(prompt_line("second task"))
        self.assertTrue(self.run_hook(transcript_path=f.name))  # two prompts before this one
        self.sid += "-b"
        with open(f.name, "a") as g:
            g.write(prompt_line("third task"))
        self.assertEqual(self.run_hook(transcript_path=f.name), "")
        self.assertEqual(note.tries("claude", self.sid), note.NAME_WITHIN)
        os.unlink(f.name)

    def test_the_command_prints_only_json(self) -> None:
        event = {"hook_event_name": "UserPromptSubmit", "session_id": "x", "prompt": "hi", "session_title": "t"}
        r = subprocess.run([sys.executable, str(ROOT / "agent-plugin/shared/agent-note"), "claude-name"],
                           input=json.dumps(event), capture_output=True, text=True, timeout=30,
                           env={**os.environ, "XDG_STATE_HOME": STATE})
        self.assertEqual((r.returncode, r.stdout), (0, ""))


class AddAgentNoteTest(unittest.TestCase):
    def run_add(self, home: str) -> str:
        r = subprocess.run([sys.executable, str(ROOT / "agent-plugin/claude/add-agent-note.py")],
                           capture_output=True, text=True, timeout=30, env={**os.environ, "HOME": home})
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout

    def test_adds_the_naming_hook_once_beside_the_notes(self) -> None:
        with tempfile.TemporaryDirectory() as home:
            settings = pathlib.Path(home, ".claude/settings.json")
            settings.parent.mkdir()
            # A machine set up before: the notes hook is there (a timeout of its own), the naming one isn't.
            settings.write_text(json.dumps({"hooks": {"UserPromptSubmit": [{"hooks": [
                {"type": "command", "command": '"$HOME/.local/bin/agent-note"', "timeout": 5, "async": True}]}]}}))
            self.assertIn("UserPromptSubmit (claude-name)", self.run_add(home))
            hooks = json.loads(settings.read_text())["hooks"]
            submit = [h for g in hooks["UserPromptSubmit"] for h in g["hooks"]]
            self.assertEqual(submit, [
                {"type": "command", "command": '"$HOME/.local/bin/agent-note"', "timeout": 5, "async": True},
                {"type": "command", "command": '"$HOME/.local/bin/agent-note" claude-name', "timeout": 15},
            ])
            self.assertEqual(sorted(hooks), ["PermissionRequest", "PreCompact", "SessionStart", "Stop", "UserPromptSubmit"])
            before = settings.read_text()
            self.assertEqual(self.run_add(home), "")
            self.assertEqual(settings.read_text(), before)


if __name__ == "__main__":
    unittest.main()
