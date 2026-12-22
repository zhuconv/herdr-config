#!/usr/bin/env python3
"""hc-find with Pi and omp sessions: the name their terminal titles show, their session file by
the id the agent-note extension labels, and --read on it (prompts, replies, compactions)."""
from __future__ import annotations

import importlib.util
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIND = ROOT / "agent-plugin/shared/skills/hc-find/find.py"
ID = "019e1f2a-7b3c-7d4e-8f50-1a2b3c4d5e6f"

spec = importlib.util.spec_from_file_location("find", FIND)
find = importlib.util.module_from_spec(spec)
spec.loader.exec_module(find)


def entries(title=None):
    """A session file's lines, as Pi writes them; omp writes a title line first."""
    out = [{"type": "title", "v": 1, "title": title, "source": "user"}] if title else []
    out += [
        {"type": "session", "version": 3, "id": ID, "timestamp": "2026-11-15T07:11:42.289Z", "cwd": "/home/me/web-app"},
        {"type": "message", "id": "a1", "timestamp": "2026-11-15T07:12:00.000Z",
         "message": {"role": "system", "content": "You are a coding assistant"}},
        {"type": "message", "id": "a2", "timestamp": "2026-11-15T07:12:01.000Z",
         "message": {"role": "user", "content": [{"type": "text", "text": "fix the parser"}]}},
        {"type": "message", "id": "a3", "timestamp": "2026-11-15T07:12:05.000Z",
         "message": {"role": "assistant", "content": [{"type": "thinking", "thinking": "hmm"},
                                                      {"type": "toolCall", "id": "c1", "name": "read"}]}},
        {"type": "message", "id": "a4", "timestamp": "2026-11-15T07:12:06.000Z",
         "message": {"role": "toolResult", "content": [{"type": "text", "text": "file text"}]}},
        {"type": "message", "id": "a5", "timestamp": "2026-11-15T07:12:09.000Z",
         "message": {"role": "assistant", "content": [{"type": "text", "text": "Fixed: the parser skips blank lines now."}]}},
        {"type": "compaction", "id": "a6", "timestamp": "2026-11-15T07:20:00.000Z", "summary": "…"},
        {"type": "message", "id": "a7", "timestamp": "2026-11-15T07:21:00.000Z",
         "message": {"role": "user", "content": "now the tests"}},
    ]
    return "".join(json.dumps(e) + "\n" for e in out)


class PiOmp(unittest.TestCase):
    def test_titles(self) -> None:
        t = lambda kind, title, cwd="/home/me/web-app": find.title(
            {"address": "t5", "title": title, "cwd": cwd, "status": {"app": kind}, "labels": {}})
        self.assertEqual(t("pi", "π - parser-cleanup - web-app"), "parser-cleanup")
        self.assertEqual(t("pi", "π - web-app"), "")
        self.assertEqual(t("omp", "π > \U000F0209 PARSE: parser-cleanup"), "parser-cleanup")
        self.assertEqual(t("omp", "π ⠋ parser-cleanup"), "parser-cleanup")
        # An unnamed omp session's title is its folder.
        self.assertEqual(t("omp", "π > web-app"), "")

    def test_session_file_and_turns(self) -> None:
        with tempfile.TemporaryDirectory() as home:
            for kind, folder, title in (("pi", "--home-me-web-app--", None), ("omp", "-web-app", "\U000F0209 PARSE: parser-cleanup")):
                d = pathlib.Path(home, ".%s/agent/sessions/%s" % (kind, folder))
                d.mkdir(parents=True)
                f = d / ("2026-11-15T07-11-42-289Z_%s.jsonl" % ID)
                f.write_text(entries(title))
                env = dict(os.environ, HOME=home)
                env.pop("PI_CODING_AGENT_DIR", None)
                probe = json.dumps({"session": ID, "cwd": "/home/me/web-app", "kind": kind, "title": "parser-cleanup"})
                r = subprocess.run([sys.executable, str(FIND), "--probe", probe], env=env, capture_output=True, text=True)
                got = json.loads(r.stdout)
                self.assertEqual((got["session"], got["transcript"]), (ID, str(f)))
                # No id labeled: the newest session of that folder with that name.
                probe = json.dumps({"session": "", "cwd": "/home/me/web-app", "kind": kind, "title": "parser-cleanup"})
                r = subprocess.run([sys.executable, str(FIND), "--probe", probe], env=env, capture_output=True, text=True)
                self.assertEqual(json.loads(r.stdout)["session"], ID)
                r = subprocess.run([sys.executable, str(FIND), "--turns", str(f), "5", "0"], env=env, capture_output=True, text=True)
                self.assertEqual(r.returncode, 0, r.stderr)
                out = r.stdout
                self.assertIn("── user · 11-15 07:12\nfix the parser", out)
                self.assertIn("── %s · 11-15 07:12\nFixed: the parser skips blank lines now." % kind, out)
                self.assertIn("── compacted", out)
                self.assertIn("── user · 11-15 07:21\nnow the tests", out)
                self.assertNotIn("You are a coding assistant", out)
                self.assertNotIn("file text", out)


if __name__ == "__main__":
    unittest.main()
