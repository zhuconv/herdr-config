"""agent-note's resume records (OSC 7577, herdr-core 0.1.23): how a lost terminal brings its agent
back. Each record is checked against a Python copy of the core's own check
(herdr-core crates/herdr-core/src/resume/protocol.rs: authenticate, parse, decode, command), and
resume_here is checked for the command it reports (with the flags a session keeps) and for when it
reports nothing. Run: python3 tests/agent-note-resume.test.py"""
import base64
import hashlib
import importlib.machinery
import importlib.util
import os
import pathlib
import subprocess
import sys
import tempfile
import time
import unittest

sys.dont_write_bytecode = True  # no __pycache__ beside agent-note in the repo
ROOT = pathlib.Path(__file__).resolve().parents[1]
os.environ["XDG_STATE_HOME"] = tempfile.mkdtemp()

loader = importlib.machinery.SourceFileLoader("agent_note", str(ROOT / "agent-plugin/shared/agent-note"))
spec = importlib.util.spec_from_loader("agent_note", loader)
note = importlib.util.module_from_spec(spec)
loader.exec_module(note)

TOKEN = "0123456789abcdef" * 4


def core_reads(frame, token, now):
    """protocol.rs in Python: {pid, argv} for a record the core takes, None for one it refuses."""
    assert frame.startswith(b"\x1b]7577;") and frame.endswith(b"\x07")
    body = frame[len(b"\x1b]7577;"):-1]
    assert len(b"\x1b]7577;") + len(body) + 1 <= 8192
    end = len(body) - (len(b":mac=") + 64)
    body, suffix = body[:end], body[end:]
    assert suffix.startswith(b":mac=")
    if hashlib.sha256(body + b":" + token.encode()).hexdigest().encode() != suffix[len(b":mac="):]:
        return None
    fields = dict(pair.split(b"=", 1) for pair in body.split(b":"))
    t, pid = fields[b"time"], fields[b"pid"]
    assert t[:1] in b"123456789" and t.isdigit() and pid[:1] in b"123456789" and pid.isdigit()
    if abs(now - int(t)) > 60:
        return None
    seen, argv = {"mac"}, None
    for pair in body.decode().split(":"):
        key, value = pair.split("=", 1)
        assert key and key.isascii() and key.isalpha() and key.islower() and key not in seen
        seen.add(key)
        assert all(c.isascii() and (c.isalnum() or c in "_.,+/=-") for c in value)
        if key == "argv":
            argv = []
            for v in value.split(","):
                raw = base64.b64decode(v + "=" * (-len(v) % 4))
                assert v in (base64.b64encode(raw).decode(), base64.b64encode(raw).decode().rstrip("="))
                text = raw.decode()
                assert not any(ord(c) < 32 or ord(c) == 127 for c in text)
                argv.append(text)
            assert len(argv) <= 64
            assert argv[0].startswith("/") or (not argv[0].startswith("-") and "/" not in argv[0] and argv[0] not in ("", ".", ".."))
    return {"pid": int(pid), "argv": argv}


def written(fn):
    """What fn writes to the agent's terminal, through a pipe standing in for it (each open of the
    terminal is a copy of its end, which resume_report closes)."""
    r, w = os.pipe()
    saved = note.claude_tty
    note.claude_tty = lambda pid=None: os.dup(w)
    try:
        fn()
    finally:
        note.claude_tty = saved
        os.close(w)
    with os.fdopen(r, "rb") as f:
        return f.read()


class Records(unittest.TestCase):
    def setUp(self):
        os.environ["OSC7577_TOKEN"] = TOKEN

    def test_the_core_takes_them(self):
        for argv in (["claude", "--resume", "11111111-2222-4333-8444-555555555555"],
                     ["codex", "resume", "--no-daemon", "019a0000-0000-7000-8000-000000000001"],
                     ["agy", "--mode", "auto", "--conversation", "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"],
                     ["cswap", "run", "6", "--share-history", "--", "--resume", "11111111-2222-4333-8444-555555555555"],
                     ["/bin/echo", "résumé ok", "with:colon,comma"]):
            frame = written(lambda: note.resume_report(argv, 4242))
            self.assertEqual(core_reads(frame, TOKEN, int(time.time())), {"pid": 4242, "argv": argv})
            self.assertIsNone(core_reads(frame, "f" * 64, int(time.time())))  # another terminal's token
            self.assertIsNone(core_reads(frame, TOKEN, int(time.time()) + 61))  # a stale record

    def test_nothing_without_a_token(self):
        del os.environ["OSC7577_TOKEN"]
        self.assertEqual(written(lambda: note.resume_report(["claude", "--resume", "s"], 4242)), b"")


class Flags(unittest.TestCase):
    def test_kept_with_their_values(self):
        self.assertEqual(note.kept_flags("agy", ["agy", "--mode", "auto", "-i", "a prompt that says --model x"]), ["--mode", "auto"])
        self.assertEqual(
            note.kept_flags("claude", ["claude", "--permission-mode", "auto", "-n", "nm", "--resume", "old", "--plugin-dir", "/a b", "--plugin-dir=/c", "--model=opus", "do it"]),
            ["--permission-mode", "auto", "--plugin-dir", "/a b", "--plugin-dir=/c", "--model=opus"])
        self.assertEqual(note.kept_flags("codex", ["codex", "--no-daemon", "-c", "model=x", "-s", "workspace-write", "fix it"]), ["-c", "model=x", "-s", "workspace-write"])
        self.assertEqual(note.kept_flags("agy", ["agy", "--model", "a\nb", "--mode", "auto", "--effort"]), ["--mode", "auto"])

    def test_exact_command_line(self):
        child = subprocess.Popen(["/bin/sh", "-c", "sleep 5; :", "an arg with spaces", "--mode", ""])
        try:
            time.sleep(0.3)
            self.assertEqual(note.proc_argv(child.pid), ["/bin/sh", "-c", "sleep 5; :", "an arg with spaces", "--mode", ""])
        finally:
            child.kill()
            child.wait()


class ResumeHere(unittest.TestCase):
    def setUp(self):
        self.saved = {k: getattr(note, k) for k in ("via", "resume_report", "agent_process", "proc_argv")}
        self.env = {k: os.environ.get(k) for k in ("OSC7577_TOKEN", "CLAUDE_JOB_DIR", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CONFIG_DIR")}
        os.environ["OSC7577_TOKEN"] = TOKEN
        os.environ.pop("CLAUDE_JOB_DIR", None)
        os.environ.pop("CLAUDE_CONFIG_DIR", None)
        os.environ["CLAUDE_CODE_ENTRYPOINT"] = "cli"
        self.calls, self.exact = [], None
        note.via = lambda: None
        note.resume_report = lambda argv, pid, up=None: self.calls.append((argv, pid)) or True
        note.agent_process = lambda agent, pid=None: (777, (self.exact or [agent])[0].split())
        note.proc_argv = lambda pid: self.exact

    def tearDown(self):
        for k, v in self.saved.items():
            setattr(note, k, v)
        for k, v in self.env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def test_the_command(self):
        self.exact = ["claude", "--permission-mode", "auto", "-n", "w1", "task"]
        self.assertTrue(note.resume_here("claude", "s1"))
        self.assertEqual(self.calls[-1], (["claude", "--permission-mode", "auto", "--resume", "s1"], 777))
        self.exact = ["codex", "--no-daemon", "fix the exec bug"]  # "exec" in its prompt only
        self.assertTrue(note.resume_here("codex", "s2"))
        self.assertEqual(self.calls[-1], (["codex", "resume", "--no-daemon", "s2"], 777))
        self.exact = ["agy", "--mode", "auto", "-i", "task"]
        self.assertTrue(note.resume_here("agy", "s3"))
        self.assertEqual(self.calls[-1], (["agy", "--mode", "auto", "--conversation", "s3"], 777))
        self.exact = None  # no exact command line: the plain command
        self.assertTrue(note.resume_here("claude", "s1"))
        self.assertEqual(self.calls[-1], (["claude", "--resume", "s1"], 777))

    def test_as_its_account(self):
        # /auth reopened it with `cswap run`: it comes back as that account, not as the machine's login.
        self.exact = ["/home/me/.local/bin/claude", "--model", "opus", "-n", "shop-api", "--resume", "old"]
        for folder in ("/Users/me/.claude-swap-backup/sessions/12-me_example.com", "/home/me/.local/share/claude-swap/sessions/12-me_example.com/"):
            os.environ["CLAUDE_CONFIG_DIR"] = folder
            self.assertTrue(note.resume_here("claude", "s1"))
            self.assertEqual(self.calls[-1], (["cswap", "run", "12", "--share-history", "--", "--model", "opus", "--resume", "s1"], 777))
        self.exact = ["codex", "--no-daemon"]  # a Codex that Claude started has its folder too
        self.assertTrue(note.resume_here("codex", "s2"))
        self.assertEqual(self.calls[-1], (["codex", "resume", "--no-daemon", "s2"], 777))
        self.exact = ["claude"]
        for folder in ("", "/Users/me/.claude", "/srv/sessions/12-config"):  # the machine's login, a folder of your own
            os.environ["CLAUDE_CONFIG_DIR"] = folder
            self.assertTrue(note.resume_here("claude", "s1"))
            self.assertEqual(self.calls[-1], (["claude", "--resume", "s1"], 777))

    def test_silent(self):
        self.assertFalse(note.resume_here("claude", ""))  # no session yet
        os.environ["CLAUDE_CODE_ENTRYPOINT"] = "sdk-cli"  # claude -p, the Agent SDK
        self.assertFalse(note.resume_here("claude", "s1"))
        os.environ["CLAUDE_CODE_ENTRYPOINT"] = "cli"
        os.environ["CLAUDE_JOB_DIR"] = "/tmp/job"  # a background session
        self.assertFalse(note.resume_here("claude", "s1"))
        del os.environ["CLAUDE_JOB_DIR"]
        self.exact = ["codex", "exec", "--json", "task"]
        self.assertFalse(note.resume_here("codex", "s2"))
        note.agent_process = lambda agent, pid=None: None  # no agent process found
        self.assertFalse(note.resume_here("claude", "s1"))
        note.agent_process = lambda agent, pid=None: (777, ["claude"])
        note.via = lambda: "login1"  # a compute node: the terminal's hc is on the login node
        self.assertFalse(note.resume_here("claude", "s1"))
        note.via = lambda: None
        del os.environ["OSC7577_TOKEN"]  # a terminal from an older core
        self.assertFalse(note.resume_here("claude", "s1"))
        self.assertEqual(self.calls, [])


class JobName(unittest.TestCase):
    def test_in_the_folder_claude_runs_with(self):
        sid, saved = "0e1f2a3b-1111-4222-8333-444455556666", {k: os.environ.get(k) for k in ("HOME", "CLAUDE_CONFIG_DIR")}
        home = pathlib.Path(tempfile.mkdtemp())
        own = home / ".claude-swap-backup/sessions/6-me_example.com"
        for folder, name in ((home / ".claude", "of-the-login"), (own, "of-the-account")):
            (folder / "jobs/0e1f2a3b").mkdir(parents=True)
            (folder / "jobs/0e1f2a3b/state.json").write_text('{"sessionId": "%s", "name": "%s"}' % (sid, name))
        try:
            os.environ["HOME"] = str(home)
            os.environ.pop("CLAUDE_CONFIG_DIR", None)
            self.assertEqual(note.job_name(sid), "of-the-login")
            os.environ["CLAUDE_CONFIG_DIR"] = str(own)
            self.assertEqual(note.job_name(sid), "of-the-account")
        finally:
            for k, v in saved.items():
                os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)


if __name__ == "__main__":
    unittest.main()
