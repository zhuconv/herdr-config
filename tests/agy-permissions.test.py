#!/usr/bin/env python3
"""add-permissions.py's rule for `hc … "$(cat <file>)"`: what it lets run, and what still asks."""
from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import pathlib
import re
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "agent-plugin/antigravity/add-permissions.py"
spec = importlib.util.spec_from_file_location("add_permissions", SCRIPT)
assert spec and spec.loader
perms = importlib.util.module_from_spec(spec)
spec.loader.exec_module(perms)

F = "/home/me/.cache/workers/report-1225-232600.txt"
RUNS = [
    f'hc send mac/t7 "$(cat {F})"',
    f'hc send mac/t7 "$(cat "{F}")"',
    'hc send mac/t7 "$(cat ~/.cache/workers/report.txt)" 2>&1',
    'hc send --if idle t7 "$(cat ./report.txt)" --json',
    'hc get "$(cat ./term.txt)" --json',
    f'~/.local/bin/hc send t7 "$(cat {F})"',
    f'/home/me/.local/bin/hc send t7 "$(cat {F})"',
]
ASKS = [
    f'hc send t7 "$(cat {F}; touch x)"',
    f'hc send t7 "$(cat $(echo {F}))"',
    f'hc send t7 "$(cat `echo {F}`)"',
    f'hc send t7 "$(cat {F} > x)"',
    f'hc send t7 "$(cat {F} other)"',
    'hc send t7 "$(touch x)"',
    f'hc send t7 "$(cat {F})"; touch x',
    f'hc send t7 "$(cat {F})" && touch x',
    f'hc send t7 "$(cat {F})" | tee x',
    f'hc send t7 "$(cat {F})" > x',
    f'hc send t7 "$(cat {F})"\ntouch x',
    f'touch x; hc send t7 "$(cat {F})"',
    f'hc send $(touch x) "$(cat {F})"',
    f'/tmp/hc send t7 "$(cat {F})"',
    f'nothc send t7 "$(cat {F})"',
]


class AgyPermissionsTest(unittest.TestCase):
    def setUp(self) -> None:
        self._home, perms.HOME = perms.HOME, "/home/me"

    def tearDown(self) -> None:
        perms.HOME = self._home

    def test_hc_cat(self) -> None:
        rule = perms.hc_cat()
        self.assertTrue(rule.startswith("command(regex:") and rule.endswith(")"))
        pattern = re.compile(rule[len("command(regex:"):-1], re.ASCII)
        for cmd in RUNS:
            self.assertTrue(pattern.fullmatch(cmd), cmd)
        for cmd in ASKS:
            self.assertFalse(pattern.fullmatch(cmd), cmd)

    def test_added_once_and_own_rules_stay(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            cli, perms.CLI = perms.CLI, tmp
            try:
                path = pathlib.Path(tmp) / "settings.json"
                path.write_text(json.dumps({"model": "m", "permissions": {"allow": ["command(mine)"]}}))
                with contextlib.redirect_stdout(io.StringIO()):
                    perms.main()
                    once = path.read_text()
                    perms.main()
                self.assertEqual(path.read_text(), once)
                allow = json.loads(once)["permissions"]["allow"]
                self.assertEqual(allow[0], "command(mine)")
                self.assertEqual(allow.count(perms.hc_cat()), 1)
            finally:
                perms.CLI = cli


if __name__ == "__main__":
    unittest.main()
