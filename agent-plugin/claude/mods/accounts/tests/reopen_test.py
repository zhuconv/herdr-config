"""reopen: brings a Claude Code session back signed in as another account,
for /auth on a build where a mod can't switch it in place. Checks what
it decides from what it reads, and walks the dialogs against a fake terminal:
python3 tests/reopen_test.py"""
import importlib.machinery
import importlib.util
import json
import os
import tempfile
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

EMAIL = "gt@example.com"
TRANSCRIPT = ["❯ /auth", "  ⎿  accounts: Claude accounts on this machine (now ut):", ""]


def owner_dialog(selected):
    options = ["Exit Claude Code", "Change login", "Copy to %s (Graphcom) and continue" % EMAIL]
    return TRANSCRIPT + [
        "  This session belongs to another account",
        "  Started as    another account",
        "  Logged in as  %s (Graphcom)" % EMAIL,
    ] + [("  ❯ " if i == selected else "    ") + o for i, o in enumerate(options)] + ["  enter to confirm · n to exit"]


def confirm_dialog(selected):
    options = ["Continue", "Go Back"]
    return TRANSCRIPT + [
        "  Copy this session to %s (Graphcom)?" % EMAIL,
        "  Continuing this conversation in a new account shares its history, including the files that Claude read, with that account.",
    ] + [("  ❯ " if i == selected else "    ") + o for i, o in enumerate(options)] + ["  enter to confirm · n to cancel"]


def trust_dialog(selected):
    options = ["No, exit", "Yes, I trust this folder"]
    return TRANSCRIPT + [" Trust this folder?", " /w"] + [(" ❯ " if i == selected else "   ") + o for i, o in enumerate(options)]


class FakeTerminal:
    """Claude Code's startup dialogs as a terminal shows them, moved by the keys
    pressed: from `start`, past folder trust to `trusted` (the copy dialogs, or
    the session resumed with none); `copied_line` says whether the copy's
    "Copied to" line is still on the screen."""

    def __init__(self, logged_in=EMAIL, start="owner", trusted="owner", copied_line=True):
        self.state, self.selected, self.keys = start, 0, []
        self.logged_in, self.trusted, self.copied_line = logged_in, trusted, copied_line

    def screen(self, _term):
        if self.state == "trust":
            return trust_dialog(self.selected)
        if self.state == "owner":
            return [line.replace(EMAIL, self.logged_in) for line in owner_dialog(self.selected)]
        if self.state == "confirm":
            return confirm_dialog(self.selected)
        if self.state == "copied" and self.copied_line:
            return TRANSCRIPT + ["∷ Copied to %s (Graphcom). The original stays with the account that started it." % EMAIL, "❯ "]
        return TRANSCRIPT + ["❯ "]

    def hc(self, *args, timeout=30):
        if args[0] == "keys":
            key = args[2]
            self.keys.append(key)
            if key in ("down", "up"):
                self.selected += 1 if key == "down" else -1
            elif self.state == "trust" and self.selected == 1:
                self.state, self.selected = self.trusted, 0
            elif self.state == "owner" and self.selected == 2:
                self.state, self.selected = "confirm", 1
            elif self.state == "confirm" and self.selected == 0:
                self.state = "copied"
        return reopen.subprocess.CompletedProcess(args, 0, "", "")

    def terminal(self, _term):
        state = "blocked" if self.state in ("trust", "owner", "confirm") else "idle"
        return {"foreground": {"argv": ["claude"], "pid": 2}, "status": {"state": state}}


class Args:
    terminal, email = "t9", EMAIL


class ReopenTest(unittest.TestCase):
    def setUp(self):
        self.saved = {n: getattr(reopen, n) for n in ("screen", "hc", "terminal", "MAIN_CONFIG")}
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
        reopen.screen, reopen.hc, reopen.terminal = t.screen, t.hc, t.terminal

    def test_a_worker_keeps_its_flags_not_its_task(self):
        self.assertEqual(reopen.kept_flags(["claude", "--permission-mode", "auto", "-n", "w1", "do the task"]), ["--permission-mode", "auto"])
        self.assertEqual(
            reopen.kept_flags(["claude", "--resume", "abc", "--model=opus", "--debug", "--settings", '{"a": 1}', "--dangerously-skip-permissions", "-c"]),
            ["--model=opus", "--settings", '{"a": 1}', "--dangerously-skip-permissions"],
        )
        self.assertEqual(reopen.kept_flags(["claude"]), [])

    def test_trust_follows_the_machines_own_config(self):
        with tempfile.TemporaryDirectory() as d:
            config = os.path.join(d, "claude.json")
            with open(config, "w") as f:
                json.dump({"projects": {"/home/me/work": {"hasTrustDialogAccepted": True}, "/home/me": {"hasTrustDialogAccepted": False}}}, f)
            self.assertTrue(reopen.trusts(config, "/home/me/work/repo/sub"))
            self.assertFalse(reopen.trusts(config, "/home/me/other"))
            with open(config, "w") as f:
                json.dump({"projects": {"/": {"hasTrustDialogAccepted": True}}}, f)
            self.assertTrue(reopen.trusts(config, "/anywhere"))
            self.assertFalse(reopen.trusts(os.path.join(d, "missing.json"), "/anywhere"))

    def test_the_reopen_command_is_quoted_for_the_shell(self):
        self.assertEqual(
            reopen.reopen_command("/home/me/my repo", "/home/me/.local/bin/cswap", "3", ["--settings", '{"a": 1}'], "skydive-infer", "abc-123"),
            "cd '/home/me/my repo' && /home/me/.local/bin/cswap run 3 --share-history -- --settings '{\"a\": 1}' -n skydive-infer --resume abc-123",
        )
        self.assertEqual(reopen.reopen_command("/w", "cswap", "1", [], None, "x"), "cd /w && cswap run 1 --share-history -- --resume x")

    def test_a_copy_gets_the_sessions_name_back(self):
        self.assertEqual(reopen.rename_command("skydive-infer"), "/rename skydive-infer")
        self.assertEqual(reopen.rename_command("  two\nwords "), "/rename two words")
        self.assertIsNone(reopen.rename_command(None))
        self.assertIsNone(reopen.rename_command("  "))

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

    def test_the_selection_moves_to_the_option_past_the_transcripts_own_marks(self):
        self.assertEqual(reopen.cursor_step(owner_dialog(0), reopen.is_copy_option), "down")
        self.assertEqual(reopen.cursor_step(owner_dialog(2), reopen.is_copy_option), "enter")
        self.assertEqual(reopen.cursor_step(confirm_dialog(1), reopen.is_continue_option), "up")
        self.assertEqual(reopen.cursor_step(confirm_dialog(0), reopen.is_continue_option), "enter")
        self.assertIsNone(reopen.cursor_step(TRANSCRIPT, reopen.is_copy_option))

    def test_the_dialogs_are_answered_until_the_copy_runs(self):
        t = FakeTerminal()
        self.fake(t)
        self.assertEqual(reopen.watch(Args, "/w", reopen.time.time() + 60), "copied")
        self.assertEqual(t.keys, ["down", "down", "enter", "up", "enter"])

    def test_a_trusted_folder_is_answered_and_a_session_resumed_without_a_copy_counts(self):
        reopen.MAIN_CONFIG = self.trusting()
        t = FakeTerminal(start="trust", trusted="resumed")
        self.fake(t)
        self.assertEqual(reopen.watch(Args, "/w", reopen.time.time() + 60), "resumed")
        self.assertEqual(t.keys, ["down", "enter"])

    def test_a_copy_whose_copied_line_is_gone_counts_once_it_is_quiet(self):
        reopen.MAIN_CONFIG = self.trusting()
        t = FakeTerminal(start="trust", copied_line=False)
        self.fake(t)
        self.assertEqual(reopen.watch(Args, "/w", reopen.time.time() + 60), "copied")
        self.assertEqual(t.keys, ["down", "enter", "down", "down", "enter", "up", "enter"])

    def trusting(self):
        d = tempfile.mkdtemp()
        self.addCleanup(lambda: (os.remove(os.path.join(d, "claude.json")), os.rmdir(d)))
        with open(os.path.join(d, "claude.json"), "w") as f:
            json.dump({"projects": {"/": {"hasTrustDialogAccepted": True}}}, f)
        return os.path.join(d, "claude.json")

    def test_a_session_whose_turn_is_done_or_failed_gets_the_text_but_not_one_at_a_dialog(self):
        for state, expected in (("idle", [("send", "--if", "idle", "t9", "/exit")]), ("done", [("send", "t9", "/exit")]), ("error", [("send", "t9", "/exit")])):
            sent = []
            reopen.terminal = lambda _term, state=state: {"status": {"state": state}}
            reopen.hc = lambda *args, timeout=30: (sent.append(args), reopen.subprocess.CompletedProcess(args, 0, "", ""))[1]
            self.assertTrue(reopen.send_when_idle("t9", "/exit", 10))
            self.assertEqual(sent, expected)
        sent = []
        reopen.terminal = lambda _term: {"status": {"state": "blocked"}}
        reopen.hc = lambda *args, timeout=30: (sent.append(args), reopen.subprocess.CompletedProcess(args, 0, "", ""))[1]
        self.assertFalse(reopen.send_when_idle("t9", "/exit", 10))
        self.assertEqual(sent, [])

    def test_another_account_signed_in_there_is_left_alone(self):
        t = FakeTerminal(logged_in="someone@example.com")
        self.fake(t)
        with self.assertRaises(reopen.Stop):
            reopen.watch(Args, "/w", reopen.time.time() + 60)
        self.assertEqual(t.keys, [])

    def test_an_untrusted_folder_is_left_to_the_person(self):
        t = FakeTerminal()
        t.screen = lambda _term: TRANSCRIPT + [" Trust this folder?", " /w", " ❯ No, exit", "   Yes, I trust this folder"]
        self.fake(t)
        reopen.MAIN_CONFIG = os.path.join(HERE, "no-such-config.json")
        with self.assertRaises(reopen.Stop) as caught:
            reopen.watch(Args, "/w", reopen.time.time() + 60)
        self.assertIn("answer it yourself", str(caught.exception))
        self.assertEqual(t.keys, [])


if __name__ == "__main__":
    unittest.main()
