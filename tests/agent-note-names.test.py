#!/usr/bin/env python3
"""agent-note's session names: a title an agent gave its session made a short hyphenated English
name, and for Claude the hook that names a session from its first message (`agent-note
claude-name`, added by agent-plugin/claude/add-agent-note.py). Haiku is stubbed: haiku() is
replaced, and background() runs its work at once."""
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
from unittest import mock

sys.dont_write_bytecode = True  # no __pycache__ beside agent-note in the repo
ROOT = pathlib.Path(__file__).resolve().parents[1]
STATE = tempfile.mkdtemp()
os.environ["XDG_STATE_HOME"] = STATE  # read once, as agent-note loads

loader = importlib.machinery.SourceFileLoader("agent_note", str(ROOT / "agent-plugin/shared/agent-note"))
spec = importlib.util.spec_from_loader("agent_note", loader)
assert spec
note = importlib.util.module_from_spec(spec)
loader.exec_module(note)
note.background = lambda work: work()
note.TITLE_WAIT = dict.fromkeys(note.TITLE_WAIT, 0)


def line(entry: dict) -> str:
    return json.dumps(entry, ensure_ascii=False) + "\n"


def prompt_line(text: str) -> str:
    return line({"type": "user", "message": {"role": "user", "content": text}})


class Stubbed(unittest.TestCase):
    def setUp(self) -> None:
        self.calls: list[tuple[str, str]] = []
        self.answer: str | None = "CSV export garbled text"
        note.haiku = lambda system, message, wait=60: self.calls.append((system, message)) or self.answer
        self.sid = f"s{id(self)}-{self._testMethodName}"


class TitleNameTest(Stubbed):
    def test_a_short_english_title_is_kept_as_it_is(self) -> None:
        for title, name in [("webhook retry backoff", "webhook-retry-backoff"),
                            ("Logging Levels and Output Formats", "logging-levels-output-formats"),
                            ("Largest Planet in Our Solar System", "largest-planet-solar-system"),
                            ("Python 3.13 release notes", "python-3.13-release-notes"),
                            ("scratchpad", "scratchpad"),
                            ("Postgres 16, MySQL 9 and SQLite 3 speed", "postgres-mysql-sqlite-speed"),  # numbers go first
                            ("Ubuntu 24.04, Debian 13 and Fedora 41 boot time", "ubuntu-debian-fedora-boot-time")]:
            self.assertEqual(note.title_name(title), name, title)
        self.assertEqual(self.calls, [])

    def test_an_answer_is_made_a_name_of_at_most_five_words(self) -> None:
        for answer, name in [("Postgres 16 MySQL 9 SQLite 3 benchmark", "postgres-mysql-sqlite-benchmark"),
                             ("Find SSH failure chat logs", "ssh-failure-chat-logs"),
                             ("Auto-naming for Claude, Codex and agy", "auto-naming-claude-codex-agy"),
                             ("Antigravity agy edit defects and Gemini harness", "antigravity-agy-edit-defects"),
                             ('"OAuth token retry."', "oauth-token-retry"),
                             ("Docker's role in local dev", "docker-role-local-dev"),
                             ("COVID-19 dashboard data export pipeline", "covid-19-dashboard-data-export")]:  # COVID-19 isn't a number
            self.assertEqual(note.answer_name(answer), name, answer)
        self.assertIsNone(note.answer_name("None."))

    def test_a_long_answer_loses_its_linking_words_or_is_cut_where_a_phrase_ends(self) -> None:
        for answer, name in [("Auth service Express to Fastify migration", "auth-service-express-fastify-migration"),
                             ("Fix flaky checkpoint resume test after data loader refactor", "flaky-checkpoint-resume-test"),
                             ("S3 upload retry with backoff for export worker", "s3-upload-retry-backoff"),
                             ("GitHub Actions docs deploy to Cloudflare Pages", "github-actions-docs-deploy"),
                             ("Redis and Memcached eviction policy benchmark results",  # no head of two words or more
                              "redis-memcached-eviction-policy-benchmark"),
                             ("Google sign-in", "google-sign-in")]:  # not cut, so a linking word may end it
            self.assertEqual(note.answer_name(answer), name, answer)

    def test_haiku_shortens_the_rest_with_the_first_message_for_context(self) -> None:
        for title in ("订单导出 CSV 乱码", "Stripe billing portal, invoices and webhook setup for teams",
                      "Postgres 16-to-17 upgrade notes", "search artifact a1b2c3d4e5f6g7h8"):
            self.assertIsNone(note.plain_title(title), title)
        self.assertEqual(note.title_name("订单导出 CSV 乱码", "导出订单的 CSV 里中文是乱码"), "csv-export-garbled-text")
        ((system, message),) = self.calls
        self.assertEqual(system, note.TITLE_ASK)
        self.assertIn("<title>\n订单导出 CSV 乱码\n</title>", message)
        self.assertIn("<first-message>\n导出订单的 CSV 里中文是乱码\n</first-message>", message)
        self.assertTrue(message.endswith(note.NAME_CUE), message)  # the length, last thing Haiku reads
        self.answer = None
        self.assertIsNone(note.title_name("Raft 共识算法简介"))  # a failed call
        self.assertIsNone(note.title_name("  "))


class ClaudeNameTest(Stubbed):
    def hook(self, **fields) -> str:
        event = {"hook_event_name": "UserPromptSubmit", "session_id": self.sid, "transcript_path": self.path,
                 "prompt": "导出订单的 CSV 里中文是乱码", "source": "user", **fields}
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            note.claude_name(event)
        return out.getvalue()

    def setUp(self) -> None:
        super().setUp()
        fd, self.path = tempfile.mkstemp(suffix=".jsonl")
        os.close(fd)

    def tearDown(self) -> None:
        os.unlink(self.path)

    def write(self, *lines: str) -> None:
        with open(self.path, "a") as f:
            f.writelines(lines)

    def test_the_first_message_names_the_session_at_once(self) -> None:
        out = self.hook()
        self.assertEqual(json.loads(out), {"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "sessionTitle": "csv-export-garbled-text"}})
        ((system, message),) = self.calls
        self.assertEqual(system, note.NAME_ASK)
        self.assertIn("导出订单的 CSV 里中文是乱码", message)
        self.assertEqual(note.given_name("claude", self.sid), "csv-export-garbled-text")
        self.write(prompt_line("导出订单的 CSV 里中文是乱码"))
        self.assertEqual(self.hook(prompt="还有 Excel 打开的时候", session_title="csv-export-garbled-text"), "")
        self.assertEqual(len(self.calls), 1)

    def test_a_slow_name_comes_at_the_next_prompt(self) -> None:
        later: list = []
        self.addCleanup(setattr, note, "background", note.background)
        self.addCleanup(setattr, note, "NAME_NOW", note.NAME_NOW)
        note.background, note.NAME_NOW = later.append, 0.1
        self.assertEqual(self.hook(), "")  # the call outlasts NAME_NOW
        later.pop()()  # and ends
        self.write(prompt_line("导出订单的 CSV 里中文是乱码"))
        out = self.hook(prompt="还有 Excel 打开的时候")
        self.assertEqual(json.loads(out)["hookSpecificOutput"]["sessionTitle"], "csv-export-garbled-text")
        self.assertEqual((len(self.calls), later), (1, []))

    def test_a_first_message_with_no_task_leaves_it_to_the_next(self) -> None:
        self.answer = None  # Haiku's "none"
        self.assertEqual(self.hook(prompt="hey there"), "")  # through as soon as the call ends, not at NAME_NOW
        self.write(prompt_line("hey there"))
        self.answer = "CSV export encoding"
        self.assertIn("csv-export-encoding", self.hook())
        self.assertIn("导出订单的 CSV 里中文是乱码", self.calls[-1][1])

    def test_a_named_session_keeps_its_name(self) -> None:
        self.assertEqual(self.hook(session_title="paper"), "")
        self.assertIsNone(note.given_name("claude", self.sid))
        self.assertEqual(self.calls, [])

    def test_only_a_persons_prompts_count(self) -> None:
        for source in ("sdk", "system", "loop_wakeup", "schedule_wakeup", "poll_event"):
            self.assertEqual(self.hook(source=source), "")
        self.assertEqual(self.hook(agent_id="a1"), "")
        self.assertEqual(self.hook(prompt=" ok "), "")  # no task yet: no namer
        self.write(prompt_line("ok"))
        self.assertEqual(self.calls, [])
        self.assertIn("csv-export-garbled-text", self.hook(source=None))  # a build that doesn't say yet
        self.assertIn("导出订单的 CSV 里中文是乱码", self.calls[-1][1])  # this one, not the "ok" before

    def test_no_name_is_tried_again_up_to_name_within(self) -> None:
        self.answer = None
        for _ in range(note.NAME_WITHIN + 2):
            self.assertEqual(self.hook(), "")
        self.assertEqual(len(self.calls), note.NAME_WITHIN)

    def test_a_resumed_session_with_a_history_stays_unnamed(self) -> None:
        self.write(prompt_line("first task"),
                   line({"type": "user", "message": {"role": "user", "content": [{"type": "tool_result", "content": "x"}]}}),
                   prompt_line("<command-name>/model</command-name>"), prompt_line("second task"))
        self.assertIn("csv-export-garbled-text", self.hook())  # two prompts before this one: it's named, from the first
        self.assertIn("first task", self.calls[-1][1])
        self.sid += "-b"
        self.write(prompt_line("third task"))
        self.assertEqual(self.hook(), "")
        self.assertIsNone(note.given_name("claude", self.sid))
        self.assertEqual(note.tries("claude", self.sid), note.NAME_WITHIN)

    def test_the_command_prints_only_json(self) -> None:
        event = {"hook_event_name": "UserPromptSubmit", "session_id": "x", "prompt": "hi", "session_title": "t"}
        r = subprocess.run([sys.executable, str(ROOT / "agent-plugin/shared/agent-note"), "claude-name"],
                           input=json.dumps(event), capture_output=True, text=True, timeout=30,
                           env={**os.environ, "XDG_STATE_HOME": STATE})
        self.assertEqual((r.returncode, r.stdout), (0, ""))


class AskedNameTest(Stubbed):
    """A Codex or agy started in a terminal with a name for its session (label note.name)."""

    def setUp(self) -> None:
        super().setUp()
        self.labels = {"note.name": "explain-订单 导出 (fork)", "note.state": "working"}
        self.renamed: list[str] = []
        for name, stub in {"hc": self.hc, "claude_tty": lambda: None, "codex_thread": lambda sid: {}, "agy_made_title": lambda cid: "",
                           "codex_rename": lambda own, sid, name: self.renamed.append(name),
                           "codex_meta": lambda path: {"cli_version": "0.179.0", "originator": "codex_cli_rs"}}.items():
            patch = mock.patch.object(note, name, stub)
            patch.start()
            self.addCleanup(patch.stop)

    def hc(self, *args: str) -> str:
        if args[0] == "label":
            for key, _, value in (pair.partition("=") for pair in args[2:]):
                self.labels.pop(key, None) if not value else self.labels.update({key: value})
        return json.dumps({"address": args[1], "labels": self.labels})

    def test_codex_is_renamed_once_it_has_named_the_thread_itself(self) -> None:
        # A /rename before that is lost: seen on 0.179, where Codex's name came 3-5 s in.
        titles, waits = iter(["", "", "", "Explain the ABA problem"]), []  # the claim, the first message, then the wait
        with mock.patch.object(note, "codex_thread", lambda sid: {"name": next(titles)}), \
                mock.patch.dict(note.TITLE_WAIT, codex=60), mock.patch.object(note.time, "sleep", waits.append):
            note.codex_claim("t7", self.sid, "Read …", None)
        self.assertEqual((self.renamed, waits), (["explain-订单 导出 (fork)"], [1.0]))

    def test_it_gets_that_name_as_it_is_and_the_next_session_one_of_its_own(self) -> None:
        for agent, name in (("codex", note.codex_name), ("agy", note.agy_name)):
            self.labels["note.name"] = "explain-订单 导出 (fork)"
            args = (lambda sid: ("t7", sid, 'Read gpu1/t5 session. explain "x"', None)) if agent == "codex" else (lambda sid: (sid, "Read …", None, "t7"))
            name(*args(self.sid + agent))
            self.assertEqual(note.given_name(agent, self.sid + agent), "explain-订单 导出 (fork)")
            self.assertEqual((self.calls, self.labels), ([], {"note.state": "working"}))  # Haiku wasn't asked
            name(*args(self.sid + agent + "2"))  # after /new: from its message, as any other
            self.assertEqual(note.given_name(agent, self.sid + agent + "2"), "csv-export-garbled-text")
            self.calls.clear()
        self.assertEqual(self.renamed, ["explain-订单 导出 (fork)", "csv-export-garbled-text"])


class AgyTitleTest(Stubbed):
    def title(self, title: str = "", cid: str | None = None, version: str | None = "1.6.1") -> str:
        out = io.StringIO()
        with contextlib.redirect_stdout(out), mock.patch.dict(os.environ, HC_TERMINAL_ID=""):
            note.agy_title({"conversation_id": self.sid if cid is None else cid, "conversation_title": title, "version": version})
        return out.getvalue()

    def test_the_name_given_here_shows_over_agys_own_title_and_a_rename_over_both(self) -> None:
        self.assertEqual(self.title(cid=""), "\n")
        self.assertEqual(self.title(), "\n")
        self.assertEqual(self.title("Explaining  Locks"), "Explaining Locks\n")  # no name yet
        note.put(note.name_file("agy", self.sid), "explain-api-fix")
        for title, shown in (("Explaining Locks", "explain-api-fix"), ("my locks", "my locks"), ("Explaining Locks", "explain-api-fix"), ("", "explain-api-fix")):
            self.assertEqual(self.title(title), shown + "\n", title)

    def test_a_name_given_before_agys_title_stays_as_that_comes(self) -> None:
        note.put(note.name_file("agy", self.sid), "explain-api-fix")
        for title in ("", "", "Explaining Locks", "Explaining Locks"):
            self.assertEqual(self.title(title), "explain-api-fix\n", title)

    def test_before_agy_1_5_28_only_a_rename_comes_in_the_state(self) -> None:
        for version in ("1.5.27", None):
            sid = f"{self.sid}-{version}"
            note.put(note.name_file("agy", sid), "explain-api-fix")
            for title, shown in (("", "explain-api-fix"), ("my locks", "my locks"), ("my locks", "my locks")):
                self.assertEqual(self.title(title, sid, version), shown + "\n", (version, title))

    def test_a_conversation_named_before_its_first_message_keeps_that(self) -> None:
        note.put(note.name_file("agy", self.sid), "locks")
        self.assertEqual(self.title("my locks"), "my locks\n")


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
