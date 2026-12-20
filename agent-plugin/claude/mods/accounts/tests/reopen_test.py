"""reopen: closes a Claude Code session and opens it again as another account,
for /auth on a build where a mod can't switch it in place, leaving what Claude
Code asks there to the person. Checks what it decides from what it reads, and
its steps against a fake terminal: python3 tests/reopen_test.py"""
import importlib.machinery
import importlib.util
import os
import sys
import unittest

# Loading the script must leave no __pycache__ in the mod folder, which install.sh copies whole.
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "..", "reopen")
_loader = importlib.machinery.SourceFileLoader("reopen", SCRIPT)
_spec = importlib.util.spec_from_loader("reopen", _loader)
reopen = importlib.util.module_from_spec(_spec)
_loader.exec_module(reopen)


class FakeTerminal:
    """A terminal running the session (pid 100), then its shell once /exit is
    typed, then Claude Code again (pid 200, asking something) once the reopen
    command is; with `starts` false, cswap runs but Claude Code never comes up."""

    def __init__(self, state="done", starts=True):
        self.stage, self.state, self.starts = "session", state, starts
        self.calls = []

    def hc(self, *args, timeout=30):
        self.calls.append(args)
        if args[0] == "send":
            text = args[-1]
            if text == "/exit" and self.stage == "session":
                self.stage = "shell"
            elif text.startswith("cd ") and self.stage == "shell":
                self.stage = "claude" if self.starts else "cswap"
        return reopen.subprocess.CompletedProcess(args, 0, "", "")

    def terminal(self, _term):
        if self.stage == "session":
            return {"foreground": {"pid": 100, "argv": ["claude"]}, "status": {"state": self.state}}
        if self.stage == "shell":
            return {"foreground": {"pid": 50, "argv": ["-zsh"]}, "status": {}}
        if self.stage == "cswap":
            return {"foreground": {"pid": 150, "argv": ["python3", "/home/me/.local/bin/cswap", "run", "3"]}, "status": {}}
        return {"foreground": {"pid": 200, "argv": ["/home/me/.local/bin/claude"]}, "status": {"state": "blocked"}}

    def alive(self, pid):
        return pid == 100 and self.stage == "session"


class Args:
    terminal, session, slot, then = "t9", "abc-123", "3", None


FOUND = {
    "pid": 100,
    "record": {"cwd": "/w", "name": "w1"},
    "terminal": {"foreground": {"pid": 100, "argv": ["claude", "--permission-mode", "auto", "-n", "w1", "do the task"]}},
    "cswap": "cswap",
}


class ReopenTest(unittest.TestCase):
    def setUp(self):
        self.saved = {n: getattr(reopen, n) for n in ("hc", "terminal", "alive", "log")}
        reopen.log = lambda session, text: None
        # A clock that a sleep moves on at once.
        self.clock = (reopen.time.time, reopen.time.sleep)
        now = [1000.0]
        reopen.time.time = lambda: now[0]
        reopen.time.sleep = lambda s: now.__setitem__(0, now[0] + s)

    def tearDown(self):
        for n, v in self.saved.items():
            setattr(reopen, n, v)
        reopen.time.time, reopen.time.sleep = self.clock

    def fake(self, t):
        reopen.hc, reopen.terminal, reopen.alive = t.hc, t.terminal, t.alive

    def test_a_worker_keeps_its_flags_not_its_task(self):
        self.assertEqual(reopen.kept_flags(["claude", "--permission-mode", "auto", "-n", "w1", "do the task"]), ["--permission-mode", "auto"])
        self.assertEqual(
            reopen.kept_flags(["claude", "--resume", "abc", "--model=opus", "--debug", "--settings", '{"a": 1}', "--dangerously-skip-permissions", "-c"]),
            ["--model=opus", "--settings", '{"a": 1}', "--dangerously-skip-permissions"],
        )
        self.assertEqual(reopen.kept_flags(["claude"]), [])

    def test_the_reopen_command_is_quoted_for_the_shell(self):
        self.assertEqual(
            reopen.reopen_command("/home/me/my repo", "/home/me/.local/bin/cswap", "3", ["--settings", '{"a": 1}'], "skydive-infer", "abc-123"),
            "cd '/home/me/my repo' && /home/me/.local/bin/cswap run 3 --share-history -- --settings '{\"a\": 1}' -n skydive-infer --resume abc-123",
        )
        self.assertEqual(reopen.reopen_command("/w", "cswap", "1", [], None, "x"), "cd /w && cswap run 1 --share-history -- --resume x")

    def test_background_commands_are_found_among_the_sessions_children(self):
        ps = "\n".join([
            "  100     1 claude --resume abc",
            "  200   100 /bin/zsh -c source /home/me/.claude/shell-snapshots/snapshot-zsh-1.sh && eval 'sleep 90'",
            "  201   200 sleep 90",
            "  300   100 node /home/me/mcp/server.js",
            "  400   999 /bin/zsh -c source /home/me/.claude/shell-snapshots/snapshot-zsh-2.sh && eval 'other session'",
        ])
        self.assertEqual(reopen.background_shells(ps, 100), ["sleep 90"])
        self.assertEqual(reopen.background_shells(ps, 300), [])

    def test_a_session_whose_turn_is_done_or_failed_gets_the_text_but_not_one_at_a_dialog(self):
        for state, expected in (("idle", [("send", "--if", "idle", "t9", "/exit")]), ("done", [("send", "t9", "/exit")]), ("error", [("send", "t9", "/exit")])):
            t = FakeTerminal(state=state)
            self.fake(t)
            self.assertTrue(reopen.send_when_idle("t9", "/exit", 10))
            self.assertEqual(t.calls, expected)
        t = FakeTerminal(state="blocked")
        self.fake(t)
        self.assertFalse(reopen.send_when_idle("t9", "/exit", 10))
        self.assertEqual(t.calls, [])

    def test_it_closes_the_session_and_opens_it_again_pressing_nothing_else(self):
        t = FakeTerminal()
        self.fake(t)
        reopen.reopen(Args, FOUND)
        self.assertEqual(
            [c[-1] for c in t.calls if c[0] == "send"],
            ["/exit", "cd /w && cswap run 3 --share-history -- --permission-mode auto -n w1 --resume abc-123"],
        )
        # What Claude Code asks once it is open is the person's: no key is pressed.
        self.assertEqual([c for c in t.calls if c[0] == "keys"], [])
        self.assertEqual(t.stage, "claude")

    def test_cswap_without_claude_code_after_it_is_reported(self):
        t = FakeTerminal(starts=False)
        self.fake(t)
        with self.assertRaises(reopen.Stop) as caught:
            reopen.reopen(Args, FOUND)
        self.assertIn("didn't start", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
