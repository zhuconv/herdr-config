#!/usr/bin/env python3
"""hc-find --read on an agy fork: agy writes no transcript for a fork and keeps it only in its
database (conversations/<id>.db, a protobuf message per step), which find.py reads instead. The
database here is built with agy's own field numbers."""
from __future__ import annotations

import json
import pathlib
import sqlite3
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIND = ROOT / "agent-plugin/shared/skills/hc-find/find.py"
T0 = 1795892396  # 2026-11-28T18:59:56Z


def varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b, n = n & 0x7F, n >> 7
        out.append(b | 0x80 if n else b)
        if not n:
            return bytes(out)


def fld(f: int, v) -> bytes:
    if isinstance(v, int):
        return varint(f << 3) + varint(v)
    v = v.encode() if isinstance(v, str) else v
    return varint(f << 3 | 2) + varint(len(v)) + v


def step(kind: int, secs: int, **x) -> bytes:
    p = fld(1, kind) + fld(4, 3) + fld(5, fld(1, fld(1, secs)))
    if kind == 14:
        p += fld(19, fld(2, x["text"]))
    elif kind == 15:
        body = fld(1, x["text"]) if "text" in x else b""
        for name in x.get("calls", []):
            body += fld(7, fld(1, "call_1") + fld(2, name) + fld(3, "{}"))
        p += fld(20, body)
    elif kind == 132:
        p += fld(140, fld(2, fld(1, x["text"])))
    elif kind == 17:
        p += fld(24, fld(3, fld(2, x["error"])))
    elif kind == 23:
        p += fld(30, fld(5, "<summary>"))
    return p


class HcFindAgyForkTest(unittest.TestCase):
    def turns(self, steps, n=5):
        with tempfile.TemporaryDirectory() as tmp:
            db = pathlib.Path(tmp) / "0c0ffee0-1111-4222-8333-944455556666.db"
            con = sqlite3.connect(db)
            con.execute("create table steps (idx integer primary key, step_type integer, status integer, metadata blob, step_payload blob)")
            for i, payload in enumerate(steps):
                con.execute("insert into steps (idx, step_payload) values (?, ?)", (i, payload))
            con.commit()
            con.close()
            r = subprocess.run([sys.executable, str(FIND), "--turns", str(db), str(n), "0"],
                               capture_output=True, text=True, check=True)
            self.assertFalse((pathlib.Path(str(db) + "-shm")).exists())  # nothing written beside agy's files
            return r.stdout

    def test_prompts_replies_errors_and_compaction(self) -> None:
        out = self.turns([
            step(14, T0, text="draw the flow"),
            step(15, T0 + 2, text="Looking first.", calls=["run_command"]),
            step(132, T0 + 3, text="flow.png"),
            step(15, T0 + 5, text="It shows three steps."),
            step(17, T0 + 6, error="API error: quota used up"),
            step(23, T0 + 7),
            step(14, T0 + 60, text="make it bigger"),
            step(15, T0 + 61, calls=["edit_file", "run_command"]),
        ])
        self.assertIn("── user · 11-28 18:59\ndraw the flow\n", out)
        self.assertIn("── agy · 11-28 18:59\nLooking first.\n\nIt shows three steps.\n", out)
        self.assertIn("── error · 11-28 19:00\nAPI error: quota used up\n", out)
        self.assertIn("── compacted · 11-28 19:00\n", out)
        self.assertIn("── user · 11-28 19:00\nmake it bigger\n", out)
        self.assertIn("(then 2 tool calls with no words yet", out)
        self.assertNotIn("flow.png", out)  # a tool's result isn't a turn

    def test_last_n_prompts(self) -> None:
        out = self.turns([step(14, T0 + i, text="prompt %d" % i) for i in range(4)], n=2)
        self.assertIn("(2 earlier prompts left out)", out)
        self.assertNotIn("prompt 1\n", out)
        self.assertIn("prompt 3\n", out)


if __name__ == "__main__":
    unittest.main()
