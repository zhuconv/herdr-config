#!/usr/bin/env python3
"""PreToolUse guard for Antigravity (agy): gives it Claude Code's str_replace safety.

 Installed in ~/.gemini/config/hooks.json as `herdr-edit-guard` (~/.local/bin/agy-edit-guard):
 1. `edit_file` (and IDE `replace_file_content` / `multi_replace_file_content`): `Target` must
    match uniquely (once) in the file; multiple matches are denied instead of silently replacing
    every occurrence.
 2. `write_file` (and IDE `write_to_file`): overwriting an existing non-empty file is denied (use
    `edit_file` instead; `Append=true` and populating a 0-byte placeholder file stay allowed).
 3. `run_command`: commands or scripts that write, move or delete files return `force_ask`, so the
    user confirms them (even in auto mode or when the interpreter binary was previously
    always-allowed), while read-only commands, tests, and `2>/dev/null` pass straight through.

 Scratch space is exempt: writes that provably land only in the temp folders (/tmp, $TMPDIR),
 agy's own brain folder (a conversation's artifacts and scratch/) or ~/.cache/workers (the
 hc-workers reports) pass without asking, and there an existing file may be overwritten. A
 write target is followed through shell variables set in the same command, `cd`, `$(mktemp)`,
 here-documents, and Python's own path expressions; anything it can't follow asks, as before.
 Helper scripts that installed skills ship (~/.agents/skills, …) are not read for writes.

Antigravity's PreToolUse hooks are fail-closed on script errors, so any unexpected internal
exception falls back to `{"decision": "allow"}`.
"""
from __future__ import annotations

import ast
import itertools
import json
import os
import re
import shlex
import sys


def _resolve_path(raw: str | None, cwd: str | None) -> str | None:
    if not raw or not isinstance(raw, str):
        return None
    expanded = os.path.expanduser(raw.strip())
    if not os.path.isabs(expanded):
        base = cwd if cwd and os.path.isabs(cwd) else os.getcwd()
        expanded = os.path.join(base, expanded)
    return expanded


# ---------------------------------------------------------------- scratch space


def scratch_roots() -> list[tuple[str, int]]:
    """(folder, depth): a path counts as scratch when it lies at least `depth` levels inside the
    folder. agy's brain needs 2 (brain/<conversation>/<file>), so no command may wipe a whole
    conversation's folder or the brain itself without asking."""
    home = os.path.expanduser("~")
    roots = [
        ("/tmp", 1),
        ("/var/tmp", 1),
        (os.environ.get("TMPDIR") or "", 1),
        (os.path.join(home, ".gemini", "antigravity-cli", "brain"), 2),
        (os.path.join(home, ".cache", "workers"), 1),
    ]
    out: list[tuple[str, int]] = []
    for root, depth in roots:
        if root:
            real = os.path.realpath(root)
            if real != "/" and (real, depth) not in out:
                out.append((real, depth))
    return out


_GLOB = re.compile(r"[*?\[]")


def in_scratch(path: str | None) -> bool:
    if not path or not os.path.isabs(path):
        return False
    real = os.path.realpath(path)
    for root, depth in scratch_roots():
        rel = os.path.relpath(real, root)
        if rel == "." or rel == ".." or rel.startswith("../"):
            continue
        parts = rel.split("/")
        if any(_GLOB.search(p) for p in parts[:-1]):
            continue
        last = parts[-1]
        # A pattern needs some name of its own (probe_*.py, *.json), so `rm -rf /tmp/*` still asks.
        if _GLOB.search(last) and len(re.sub(r"[*?\[\].!]", "", last)) < 2:
            continue
        if len(parts) >= depth:
            return True
    return False


def _skill_roots() -> list[str]:
    home = os.path.expanduser("~")
    return [
        os.path.realpath(os.path.join(home, p))
        for p in (".agents/skills", ".claude/skills", ".codex/skills", ".gemini/config/skills")
    ]


def is_skill_script(path: str) -> bool:
    """A helper script an installed skill ships (diagram-design's export_png.py, hc-find's
    find.py): the user installed it, so its source isn't screened; its own arguments say where
    it writes."""
    real = os.path.realpath(path)
    return any(real.startswith(root + "/") for root in _skill_roots())


# ---------------------------------------------------------------- edit_file / write_file


def check_edit_file(args: dict, cwd: str | None) -> dict:
    path = _resolve_path(args.get("Path") or args.get("TargetFile"), cwd)
    if not path or not os.path.isfile(path):
        return {"decision": "allow"}

    try:
        with open(path, encoding="utf-8") as f:
            content = f.read()
    except (OSError, UnicodeDecodeError):
        return {"decision": "allow"}

    # CLI `edit_file` uses `Target`; IDE `replace_file_content` / `multi_replace_file_content`
    # uses `TargetContent` or `ReplacementChunks`.
    targets: list[tuple[str, bool]] = []
    if "Target" in args and isinstance(args.get("Target"), str):
        targets.append((args["Target"], False))
    if "TargetContent" in args and isinstance(args.get("TargetContent"), str):
        targets.append((args["TargetContent"], bool(args.get("AllowMultiple"))))
    for chunk in args.get("ReplacementChunks") or []:
        if isinstance(chunk, dict) and isinstance(chunk.get("TargetContent"), str):
            targets.append((chunk["TargetContent"], bool(chunk.get("AllowMultiple"))))

    for target, allow_multiple in targets:
        if target == "":
            return {
                "decision": "deny",
                "reason": f"Empty Target in edit of {path}. Supply the exact lines to replace.",
            }
        count = content.count(target)
        if count == 0:
            return {
                "decision": "deny",
                "reason": (
                    f"Target was not found in {path}. Read the file again and match its exact "
                    "text and whitespace."
                ),
            }
        if count > 1 and not allow_multiple:
            return {
                "decision": "deny",
                "reason": (
                    f"Target matched {count} times in {path} (agy's edit_file would silently "
                    "replace all of them). Include more surrounding lines so Target matches "
                    "uniquely once."
                ),
            }
    return {"decision": "allow"}


def check_write_file(args: dict, cwd: str | None) -> dict:
    if args.get("Append") is True:
        return {"decision": "allow"}
    path = _resolve_path(args.get("Path") or args.get("TargetFile"), cwd)
    if not path or not os.path.exists(path) or in_scratch(path):
        return {"decision": "allow"}
    try:
        if os.path.isfile(path) and os.path.getsize(path) == 0:
            return {"decision": "allow"}
    except OSError:
        pass
    return {
        "decision": "deny",
        "reason": (
            f"Refusing full-file overwrite of existing file {path}. Read the file and use "
            "edit_file with a unique Target instead."
        ),
    }


# ---------------------------------------------------------------- code that writes files

_INLINE_WRITE_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\.(?:write_text|write_bytes)\s*\("), "Path.write_text/write_bytes"),
    (re.compile(r"\b(?:writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream)\s*\("), "fs write"),
    (re.compile(r"\bos\.(?:replace|rename|remove|unlink)\s*\("), "os.replace/rename/remove"),
    (re.compile(r"\bshutil\.(?:copy\w*|move|rmtree)\s*\("), "shutil copy/move/rmtree"),
    (re.compile(r"\bopen\s*\([^)\n]*,\s*(?:mode\s*=\s*)?['\"][wax+][^'\"]*['\"]"), "open(..., write mode)"),
    (re.compile(r"\bfileinput\.input\s*\([^)]*inplace\s*=\s*True"), "fileinput inplace"),
)


def _scan_code_writes(code: str) -> str | None:
    for rx, label in _INLINE_WRITE_PATTERNS:
        if rx.search(code):
            return label
    return None


def _join(base: str, part: str) -> str:
    if part.startswith("/") or part.startswith("~"):
        return part
    return base.rstrip("/") + "/" + part if base else part


def _product(sets: list[set[str]], combine) -> set[str] | None:
    total = 1
    for s in sets:
        total *= max(len(s), 1)
    if total > 256:
        return None
    out: set[str] = set()
    for combo in itertools.product(*sets):
        acc = combo[0]
        for piece in combo[1:]:
            acc = combine(acc, piece)
        out.add(acc)
    return out


def _dotted(node: ast.AST) -> str:
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        inner = _dotted(node.value)
        return f"{inner}.{node.attr}" if inner else ""
    return ""


_PATH_CTORS = {"Path", "PurePath", "PosixPath", "pathlib.Path", "pathlib.PurePath", "pathlib.PosixPath",
               "os.path.join", "posixpath.join"}
_PASS_THROUGH = {"str", "os.fspath", "os.path.expanduser", "os.path.abspath", "os.path.realpath",
                 "os.path.normpath", "os.path.expandvars"}
_TEMP_CALLS = {"tempfile.mkdtemp", "tempfile.mkstemp", "tempfile.gettempdir", "tempfile.mktemp",
               "mkdtemp", "mkstemp", "gettempdir"}


class _PyPaths:
    """Follows a Python expression to the paths it can hold, or None when it can't tell."""

    def __init__(self, tree: ast.AST):
        self.values: dict[str, list[ast.AST | None]] = {}
        self.inside: dict[str, list[ast.AST]] = {}  # loop names bound to entries of a folder
        loops = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    self._bind(target, node.value)
            elif isinstance(node, (ast.AnnAssign, ast.NamedExpr)) and node.value is not None:
                self._bind(node.target, node.value)
            elif isinstance(node, ast.AugAssign):
                self._bind(node.target, None)
            elif isinstance(node, (ast.For, ast.AsyncFor, ast.comprehension)):
                loops.append(node)
            elif isinstance(node, (ast.With, ast.AsyncWith)):
                for item in node.items:
                    if item.optional_vars is not None:
                        self._bind(item.optional_vars, item.context_expr)
            elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
                for a in node.args.args + node.args.kwonlyargs + node.args.posonlyargs:
                    self.values.setdefault(a.arg, []).append(None)
        for node in loops:  # after the assignments, so `for a, b in PAIRS` can read PAIRS
            self._bind_loop(node.target, node.iter)

    def _bind(self, target: ast.AST, value: ast.AST | None) -> None:
        if isinstance(target, ast.Name):
            self.values.setdefault(target.id, []).append(value)
        elif isinstance(target, (ast.Tuple, ast.List)):
            elts = value.elts if isinstance(value, (ast.Tuple, ast.List)) else None
            for i, t in enumerate(target.elts):
                self._bind(t, elts[i] if elts is not None and i < len(elts) else None)

    def _literal_items(self, it: ast.AST) -> list[ast.AST] | None:
        """The items of a literal list, tuple or set, also through a name bound to one only."""
        if isinstance(it, (ast.List, ast.Tuple, ast.Set)):
            return it.elts
        if isinstance(it, ast.Name):
            bound = self.values.get(it.id, [])
            if len(bound) == 1 and isinstance(bound[0], (ast.List, ast.Tuple, ast.Set)):
                return bound[0].elts
        return None

    def _bind_loop(self, target: ast.AST, it: ast.AST) -> None:
        if (isinstance(target, ast.Name) and isinstance(it, ast.Call) and isinstance(it.func, ast.Attribute)
                and it.func.attr in ("glob", "rglob", "iterdir")):
            self.inside.setdefault(target.id, []).append(it.func.value)
            return
        items = self._literal_items(it)
        if items is None:
            self._bind(target, None)
            return
        for item in items:
            self._bind(target, item)

    def paths(self, node: ast.AST | None, seen: frozenset = frozenset(), depth: int = 0) -> set[str] | None:
        if node is None or depth > 12:
            return None
        nxt = depth + 1
        if isinstance(node, ast.Constant):
            return {node.value} if isinstance(node.value, str) else None
        if isinstance(node, ast.JoinedStr):
            parts: list[set[str]] = []
            for v in node.values:
                got = self.paths(v.value if isinstance(v, ast.FormattedValue) else v, seen, nxt)
                if got is None:
                    return None
                parts.append(got)
            return _product(parts, lambda a, b: a + b) if parts else {""}
        if isinstance(node, ast.Name):
            if node.id in seen:
                return None
            seen = seen | {node.id}
            out: set[str] = set()
            for base in self.inside.get(node.id, []):
                got = self.paths(base, seen, nxt)
                if got is None:
                    return None
                out |= {_join(b, "x") for b in got}
            for value in self.values.get(node.id, []):
                got = self.paths(value, seen, nxt)
                if got is None:
                    return None
                out |= got
            return out or None
        if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Div, ast.Add)):
            left, right = self.paths(node.left, seen, nxt), self.paths(node.right, seen, nxt)
            if left is None or right is None:
                return None
            return _product([left, right], _join if isinstance(node.op, ast.Div) else (lambda a, b: a + b))
        if isinstance(node, ast.Attribute) and node.attr in ("parent", "name", "stem"):
            base = self.paths(node.value, seen, nxt)
            if base is None:
                return None
            if node.attr == "parent":
                return {os.path.dirname(b.rstrip("/")) or "." for b in base}
            return {os.path.basename(b.rstrip("/")) for b in base}
        if isinstance(node, ast.Call):
            name = _dotted(node.func)
            if name in _TEMP_CALLS or name.startswith("tempfile."):
                return {os.path.join(os.environ.get("TMPDIR") or "/tmp", "tmp-x")}
            if name in _PATH_CTORS:
                if not node.args:
                    return {"."}
                parts = []
                for a in node.args:
                    got = self.paths(a, seen, nxt)
                    if got is None:
                        return None
                    parts.append(got)
                return _product(parts, _join)
            if name in _PASS_THROUGH and node.args:
                return self.paths(node.args[0], seen, nxt)
            if isinstance(node.func, ast.Attribute):
                attr = node.func.attr
                base = self.paths(node.func.value, seen, nxt)
                if base is None:
                    return None
                if attr in ("expanduser", "resolve", "absolute", "as_posix", "strip", "lower", "upper",
                            "rstrip", "lstrip") and not node.args:
                    return {getattr(b, attr)() if attr in ("strip", "lower", "upper", "rstrip", "lstrip") else b
                            for b in base}
                if attr == "replace" and len(node.args) == 2:
                    old, new = (self.paths(a, seen, nxt) for a in node.args)
                    if old is None or new is None or len(old) != 1 or len(new) != 1:
                        return None
                    return {b.replace(next(iter(old)), next(iter(new))) for b in base}
                if attr == "joinpath":
                    parts = [base]
                    for a in node.args:
                        got = self.paths(a, seen, nxt)
                        if got is None:
                            return None
                        parts.append(got)
                    return _product(parts, _join)
                if attr in ("with_suffix", "with_name", "with_stem") and node.args:
                    arg = self.paths(node.args[0], seen, nxt)
                    if arg is None:
                        return None
                    out = set()
                    for b, a in itertools.product(base, arg):
                        head, tail = os.path.split(b)
                        stem, ext = os.path.splitext(tail)
                        new = {"with_suffix": stem + a, "with_name": a, "with_stem": a + ext}[attr]
                        out.add(os.path.join(head, new))
                    return out
        return None


def _write_mode(call: ast.Call, pos: int, unknown: bool = True) -> bool:
    """Whether the call opens for writing; `unknown` is the answer when the mode isn't a literal
    (builtin open: assume writing; a method named open, like PIL's Image.open: don't)."""
    mode = call.args[pos] if len(call.args) > pos else None
    for kw in call.keywords:
        if kw.arg == "mode":
            mode = kw.value
    if mode is None:
        return False
    if isinstance(mode, ast.Constant) and isinstance(mode.value, str):
        return bool(re.fullmatch(r"[rwaxbtU+]{1,4}", mode.value)) and any(c in mode.value for c in "wax+")
    return unknown


def _python_write_sites(call: ast.Call) -> list[tuple[ast.AST | None, str]]:
    func, name = call.func, _dotted(call.func)
    args = call.args
    first = args[0] if args else None
    second = args[1] if len(args) > 1 else None
    if isinstance(func, ast.Attribute):
        attr = func.attr
        if attr in ("write_text", "write_bytes"):
            return [(func.value, attr)]
        if name in ("os.replace", "os.rename", "os.renames"):
            return [(first, name), (second, name)]
        if name in ("os.remove", "os.unlink", "os.rmdir", "os.removedirs", "os.truncate"):
            return [(first, name)]
        if name in ("shutil.copy", "shutil.copy2", "shutil.copyfile", "shutil.copytree"):
            return [(second, name)]
        if name == "shutil.move":
            return [(first, name), (second, name)]
        if name == "shutil.rmtree":
            return [(first, name)]
        if name in ("io.open", "codecs.open") and _write_mode(call, 1):
            return [(first, f"{name}(..., write mode)")]
        if name == "fileinput.input" and any(
            kw.arg == "inplace" and not (isinstance(kw.value, ast.Constant) and not kw.value.value)
            for kw in call.keywords
        ):
            return [(first, "fileinput inplace")]
        if attr == "open" and not name.startswith(("os.", "io.", "codecs.")) and _write_mode(call, 0, False):
            return [(func.value, "Path.open(write mode)")]
        if attr in ("unlink", "rmdir") and not args:
            return [(func.value, f"Path.{attr}")]
        if attr in ("rename", "replace") and len(args) == 1 and not call.keywords:
            return [(func.value, f"Path.{attr}"), (first, f"Path.{attr}")]
        return []
    if name == "open" and _write_mode(call, 1):
        return [(first, "open(..., write mode)")]
    return []


def python_write_reason(code: str, cwd: str | None, label: str) -> str | None:
    """Why this Python code needs asking (a write outside scratch space), or None."""
    try:
        tree = ast.parse(code)
    except (SyntaxError, ValueError):
        hit = _scan_code_writes(code)
        return f"{label} ({hit})" if hit else None
    paths = _PyPaths(tree)
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        for expr, what in _python_write_sites(node):
            got = paths.paths(expr)
            if not got:
                return f"{label} ({what} to a path it can't follow)"
            for p in got:
                full = _resolve_path(p, cwd)
                if not in_scratch(full):
                    return f"{label} ({what} to {full})"
    return None


_STRING_LITERAL = re.compile(r"""'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`([^`$]*)`""")
_PATHISH = re.compile(r"^(?:~?/|\.\.?/)|^[\w.-]+/[\w./-]+$|^[\w.-]+\.[A-Za-z0-9]{1,5}$")


def other_write_reason(code: str, cwd: str | None, label: str) -> str | None:
    """Node, Ruby, Perl: a write is fine when every path the code names is in scratch space."""
    hit = _scan_code_writes(code)
    if not hit:
        return None
    named = []
    for m in _STRING_LITERAL.finditer(code):
        s = next(g for g in m.groups() if g is not None)
        if _PATHISH.search(s) and " " not in s:
            named.append(s)
    if not named:
        return f"{label} ({hit} to a path it can't follow)"
    for s in named:
        full = _resolve_path(s, cwd)
        if not in_scratch(full):
            return f"{label} ({hit}; names {full})"
    return None


# ---------------------------------------------------------------- shell commands

_SUB_OPEN = "\x02"
_SUB_CLOSE = "\x03"
_SQ_DOLLAR = "\x01"  # a `$` inside single quotes: literal, never expanded
_PUNCT = "<>|&;()\n"
_MASKED = ""
_MASK = str.maketrans(_PUNCT, _MASKED)  # quoted or escaped: a character, not an operator
_UNMASK = str.maketrans(_MASKED, _PUNCT)
_HEREDOC_RE = re.compile(r"<<(-?)[ \t]*(?:'([^'\n]*)'|\"([^\"\n]*)\"|\\?([A-Za-z_][A-Za-z0-9_]*))")
_OPS = re.compile(r"&>>|&>|>&|<&|>>|>\||<<<|<<|<>|&&|\|\||;;|\|&|[<>();|&\n]")
_REDIRECT_OPS = {">", ">>", ">|", "&>", "&>>", ">&", "<", "<<", "<<<", "<>", "<&"}


def _match_paren(cmd: str, i: int) -> int:
    """Index just past the `)` closing the `$(` whose `(` is at cmd[i]."""
    depth, quote, j, n = 0, None, i, len(cmd)
    while j < n:
        ch = cmd[j]
        if quote:
            if ch == "\\" and quote == '"':
                j += 2
                continue
            if ch == quote:
                quote = None
        elif ch == "\\":
            j += 2
            continue
        elif ch in "'\"":
            quote = ch
        elif ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0:
                return j + 1
        j += 1
    return n


def _preprocess(cmd: str) -> tuple[str, list[str], list[str]]:
    """Puts placeholders for $(…) and `…`, masks quoted and escaped operator characters and
    single-quoted `$`, drops comments, and takes out here-document bodies. Returns
    (text, substitution bodies, here-document bodies in order)."""
    out: list[str] = []
    subs: list[str] = []
    docs: list[str] = []
    pending: list[tuple[bool, str]] = []
    i, n, quote = 0, len(cmd), None

    def substitution(i: int) -> int:
        if cmd[i] == "`":
            j = i + 1
            while j < n and cmd[j] != "`":
                j += 2 if cmd[j] == "\\" else 1
            body, end = cmd[i + 1 : j], min(j + 1, n)
        else:
            end = _match_paren(cmd, i + 1)
            body = cmd[i + 2 : end - 1]
        subs.append(body)
        out.append(f"{_SUB_OPEN}{len(subs) - 1}{_SUB_CLOSE}")
        return end

    while i < n:
        ch = cmd[i]
        if quote == "'":
            if ch == "'":
                quote = None
            out.append(_SQ_DOLLAR if ch == "$" else ch.translate(_MASK) if ch != "'" else ch)
            i += 1
            continue
        if quote == '"':
            if ch == "\\" and i + 1 < n:
                out.append(cmd[i : i + 2].translate(_MASK))
                i += 2
            elif ch == '"':
                quote = None
                out.append(ch)
                i += 1
            elif cmd.startswith("$(", i) or ch == "`":
                i = substitution(i)
            else:
                out.append(ch.translate(_MASK))
                i += 1
            continue
        if ch == "\\" and i + 1 < n:
            nxt = cmd[i + 1]
            out.append(nxt.translate(_MASK) if nxt in _PUNCT else cmd[i : i + 2])
            i += 2
        elif ch in "'\"":
            quote = ch
            out.append(ch)
            i += 1
        elif ch == "#" and (i == 0 or cmd[i - 1] in " \t\n;&|("):
            end = cmd.find("\n", i)
            i = end if end >= 0 else n
        elif cmd.startswith("$(", i) or ch == "`":
            i = substitution(i)
        elif cmd.startswith("<<", i) and not cmd.startswith("<<<", i) and _HEREDOC_RE.match(cmd, i):
            m = _HEREDOC_RE.match(cmd, i)
            delim = next(g for g in m.groups()[1:] if g is not None)
            pending.append((m.group(1) == "-", delim))
            out.append(" << HEREDOC ")
            i = m.end()
        elif ch == "\n" and pending:
            out.append("\n")
            i += 1
            for strip, delim in pending:
                body: list[str] = []
                while i < n:
                    end = cmd.find("\n", i)
                    line = cmd[i : end if end >= 0 else n]
                    i = end + 1 if end >= 0 else n
                    if (line.lstrip("\t") if strip else line) == delim:
                        break
                    body.append(line)
                docs.append("\n".join(body))
            pending = []
        else:
            out.append(ch)
            i += 1
    return "".join(out), subs, docs


def _lex(text: str) -> list[str]:
    """Shell words and operators; quoted text keeps its operator characters masked."""
    lex = shlex.shlex(text, posix=True, punctuation_chars=_PUNCT)
    lex.whitespace = " \t\r"
    lex.whitespace_split = True
    lex.commenters = ""
    out: list[str] = []
    for tok in lex:
        if tok and all(c in _PUNCT for c in tok):
            out.extend(_OPS.findall(tok))
        else:
            out.append(tok)
    return out


_WRAPPERS = frozenset({"sudo", "env", "nohup", "time", "nice", "command", "exec", "timeout", "stdbuf",
                       "caffeinate", "xargs"})
_INTERPRETERS = re.compile(r"^(?:python(?:3(?:\.\d+)?)?|node|ruby|perl|sh|bash|zsh|dash)$")
_SCRIPT_EXTS = (".py", ".sh", ".bash", ".zsh", ".js", ".mjs", ".cjs", ".ts", ".rb", ".pl")
_DEV_OK = re.compile(r"^/dev/(?:null|stdout|stderr|tty|fd/\d+)$")
_KEYWORDS = frozenset({"if", "then", "elif", "else", "fi", "do", "done", "while", "until", "for", "select",
                       "{", "}", "!", "case", "esac", "time"})
_FIND_MUTATORS = ("rm", "mv", "cp", "tee", "sed", "truncate", "shred", "unlink")


def _is_test_invocation(tokens: list[str], script_arg: str | None) -> bool:
    if any(t in ("--test", "-n", "--check", "pytest", "unittest", "py_compile") for t in tokens):
        return True
    if script_arg:
        base = os.path.basename(script_arg)
        if ".test." in base or ".spec." in base or base.startswith("test_") or base.endswith("_test.py"):
            return True
    return False


class _Shell:
    """Walks a shell command and finds the first write that isn't provably in scratch space."""

    def __init__(self, cwd: str | None, depth: int = 0, env: dict[str, str | None] | None = None):
        self.cwd: str | None = cwd if cwd and os.path.isabs(cwd) else os.getcwd()
        self.depth = depth
        self.vars: dict[str, str | None] = dict(env or {})
        self.made: dict[str, str | None] = {}  # paths this command writes → here-doc text, if known

    # -- words → paths

    def text(self, word: str, subs: list[str]) -> str | None:
        """The word as the shell would expand it, or None when it can't tell."""

        def sub(m: re.Match) -> str:
            body = subs[int(m.group(1))].strip()
            if re.match(r"^mktemp(\s+-[A-Za-z]+)*(\s+[^\s/$`]+)?\s*$", body):
                return os.path.join(os.environ.get("TMPDIR") or "/tmp", "tmp.x")
            if re.match(r"^(date|uuidgen|whoami|hostname|id\s+-u)\b[^/$`;|&<>]*$", body):
                return "x"
            return "\x00"

        word = re.sub(f"{_SUB_OPEN}(\\d+){_SUB_CLOSE}", sub, word)

        def var(m: re.Match) -> str:
            name = m.group(1) or m.group(2) or m.group(4)
            if name in ("$", "RANDOM", "PPID", "EPOCHSECONDS"):
                return "x"
            if name in self.vars:
                value = self.vars[name]
            elif name == "PWD":
                value = self.cwd
            else:
                value = os.environ.get(name) if name in ("HOME", "TMPDIR", "USER") else None
            if value is None and m.group(3) is not None:
                value = self.text(m.group(3), subs)
            return value if value is not None else "\x00"

        word = re.sub(r"\$(?:([A-Za-z_][A-Za-z0-9_]*)|\{([A-Za-z_][A-Za-z0-9_]*)(?::?-([^}]*))?\}|(\$))",
                      var, word)
        if "\x00" in word or "$" in word or "`" in word:
            return None
        word = word.translate(_UNMASK).replace(_SQ_DOLLAR, "$")
        if word == "~" or word.startswith("~/"):
            word = os.path.expanduser(word)
        return word

    def path(self, word: str, subs: list[str]) -> str | None:
        text = self.text(word, subs)
        if text is None:
            return None
        if not text.startswith("/"):
            if not self.cwd:
                return None
            text = os.path.join(self.cwd, text)
        return os.path.normpath(text)

    def target(self, word: str, subs: list[str], why: str) -> str | None:
        shown = word.translate(_UNMASK).replace(_SQ_DOLLAR, "$")
        if _DEV_OK.match(shown):
            return None
        path = self.path(word, subs)
        if path is None:
            return f"{why} to {shown}, which it can't follow"
        if not in_scratch(path):
            return f"{why} to {path}"
        self.made.setdefault(path, None)
        return None

    # -- commands

    def run(self, text: str) -> str | None:
        if self.depth > 3:
            return "commands nested too deep to follow"
        body, subs, docs = _preprocess(text)
        for s in subs:
            inner = _Shell(self.cwd, self.depth + 1, self.vars).run(s)
            if inner:
                return inner
        try:
            tokens = _lex(body)
        except ValueError:
            return "a command it can't parse"
        docs_left = iter(docs)
        stack: list[str | None] = []
        seg: list[str] = []
        for tok in tokens + [";"]:
            if tok in _REDIRECT_OPS or not tok or not all(c in _PUNCT for c in tok):
                seg.append(tok)
                continue
            if seg:
                why = self.segment(seg, subs, docs_left)
                if why:
                    return why
                seg = []
            for c in tok:
                if c == "(":
                    stack.append(self.cwd)
                elif c == ")" and stack:
                    self.cwd = stack.pop()
        return None

    def segment(self, toks: list[str], subs: list[str], docs) -> str | None:
        words: list[str] = []
        outputs: list[str] = []
        heredoc: str | None = None
        i = 0
        while i < len(toks):
            tok = toks[i]
            if tok in _REDIRECT_OPS:
                arg = toks[i + 1] if i + 1 < len(toks) else ""
                i += 2
                if words and words[-1].isdigit():
                    words.pop()  # the fd number of `2>file`
                if tok == "<<":
                    heredoc = next(docs, "")
                elif tok in (">&",) and (arg.isdigit() or arg == "-"):
                    pass
                elif tok not in ("<", "<<<", "<&"):
                    outputs.append(arg)
                continue
            words.append(tok)
            i += 1
        for arg in outputs:
            why = self.target(arg, subs, "shell redirect")
            if why:
                return why

        while words and words[0] in _KEYWORDS:
            if words[0] in ("for", "select") and len(words) > 1:
                self.vars[words[1]] = None  # a loop variable: its values aren't followed
                words = []
                break
            words = words[1:]
        if words and os.path.basename(words[0]) == "read":
            for w in words[1:]:
                if not w.startswith("-"):
                    self.vars[w] = None
            return None
        if words and words[0] in ("export", "local", "declare", "readonly", "typeset"):
            for w in words[1:]:
                m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)=(.*)$", w, re.S)
                if m:
                    self.vars[m.group(1)] = self.text(m.group(2), subs)
            return None
        while words and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", words[0]):
            name, value = words[0].split("=", 1)
            self.vars[name] = self.text(value, subs)
            words = words[1:]
        if not words:
            return None

        fed = False  # arguments that come from stdin (xargs): where they point is unknown
        while words:
            base = os.path.basename(words[0])
            if base not in _WRAPPERS:
                break
            fed = fed or base == "xargs"
            words = words[1:]
            while words and (words[0].startswith("-") or (base == "env" and "=" in words[0])
                             or (base == "timeout" and re.match(r"^\d", words[0]))):
                words = words[1:]
        if not words:
            return None
        prog, rest = os.path.basename(words[0]), words[1:]
        operands = [w for w in rest if w and not w.startswith("-")]

        if heredoc is not None and prog in ("cat", "tee"):
            for arg in outputs + (operands if prog == "tee" else []):
                p = self.path(arg, subs)
                if p:
                    self.made[p] = heredoc

        if prog in ("cd", "pushd"):
            dest = rest[0] if rest else "~"
            self.cwd = None if dest == "-" else self.path(dest, subs)
            return None
        if prog == "popd":
            self.cwd = None
            return None

        def all_of(paths: list[str], why: str) -> str | None:
            if fed:
                return f"{why} (arguments from xargs)"
            for w in paths:
                r = self.target(w, subs, why)
                if r:
                    return r
            return None

        if prog in ("rm", "unlink", "rmdir", "shred"):
            return all_of(operands, f"{prog} file deletion")
        if prog == "truncate":
            ops = [w for j, w in enumerate(rest)
                   if not w.startswith("-") and not (j and rest[j - 1] in ("-s", "-r"))]
            return all_of(ops, "truncate")
        if prog == "mv":
            return all_of(operands, "mv command")
        if prog == "tee":
            return all_of(operands, "tee command")
        if prog in ("cp", "rsync", "install", "ln"):
            for j, w in enumerate(rest):
                if w in ("-t", "--target-directory") and j + 1 < len(rest):
                    return all_of([rest[j + 1]], f"{prog} command")
                if w.startswith("--target-directory="):
                    return all_of([w.split("=", 1)[1]], f"{prog} command")
            return all_of(operands[-1:] or [""], f"{prog} command")
        if prog == "dd":
            return all_of([w[3:] for w in rest if w.startswith("of=")], "dd")
        if prog == "patch":
            return "patch command"
        if prog == "git" and rest[:1] == ["apply"]:
            return "git apply"
        if prog in ("sed", "gsed") and any(a.startswith("-i") or a.startswith("--in-place") for a in rest):
            files, script_given, skip = [], False, False
            for j, w in enumerate(rest):
                if skip:
                    skip = False
                    continue
                if w in ("-e", "-f", "--expression", "--file"):
                    script_given, skip = True, True
                    continue
                if w == "" and j and rest[j - 1] == "-i":
                    continue  # BSD sed's `-i ''`
                if not w.startswith("-"):
                    files.append(w)
            return all_of(files if script_given else files[1:], f"{prog} -i in-place edit")
        if prog in ("perl", "ruby") and any(re.match(r"^-[A-Za-z]*i", a) for a in rest):
            files, skip = [], False
            for w in rest:
                if skip:
                    skip = False
                elif re.match(r"^-[A-Za-z]*[eE]$", w):
                    skip = True
                elif not w.startswith("-"):
                    files.append(w)
            return all_of(files, f"{prog} -i in-place edit")
        if prog in ("awk", "gawk") and ("inplace" in rest or "-i" in rest):
            return f"{prog} inplace edit"
        if prog == "tar" and (any(a in ("-x", "--extract") or re.match(r"^-[A-Za-z]*x", a) for a in rest)
                              or (rest and re.match(r"^[A-Za-z]*x[A-Za-z]*$", rest[0]))):
            dest = next((rest[j + 1] for j, w in enumerate(rest) if w in ("-C", "--directory") and j + 1 < len(rest)), ".")
            return all_of([dest + "/x"], "tar extract")
        if prog == "unzip" and not any(a in ("-l", "-t", "-v", "-p", "-Z") for a in rest):
            dest = next((rest[j + 1] for j, w in enumerate(rest) if w == "-d" and j + 1 < len(rest)), ".")
            return all_of([dest + "/x"], "unzip extract")
        if prog == "find" and ("-delete" in rest or any(
            w in ("-exec", "-execdir", "-ok") and j + 1 < len(rest) and os.path.basename(rest[j + 1]) in _FIND_MUTATORS
            for j, w in enumerate(rest)
        )):
            roots = []
            for w in rest:
                if w.startswith("-") or w in ("(", "!"):
                    break
                roots.append(w)
            return all_of([r + "/x" for r in roots or ["."]], "find -delete/-exec")

        # Code: `python3 -c …`, `node -e …`, `bash -c …`, a here-document, or a script file.
        if _INTERPRETERS.match(prog):
            if _is_test_invocation([prog, *rest], None):
                return None
            for j, a in enumerate(rest):
                if a in ("-c", "-e") and j + 1 < len(rest):
                    return self.code_reason(prog, self.unplace(rest[j + 1], subs), "inline script")
                if a == "-m":
                    return None
                if a == "-":
                    break
                if not a.startswith("-"):
                    return self.script_reason(prog, a, subs, rest)
            if heredoc is not None:
                return self.code_reason(prog, heredoc, "script from a here-document")
            return None
        if prog.endswith(_SCRIPT_EXTS) or "/" in words[0]:
            return self.script_reason(prog, words[0], subs, rest)
        return None

    @staticmethod
    def unplace(code: str, subs: list[str]) -> str:
        code = re.sub(f"{_SUB_OPEN}(\\d+){_SUB_CLOSE}", lambda m: "$(" + subs[int(m.group(1))] + ")", code)
        return code.translate(_UNMASK).replace(_SQ_DOLLAR, "$")

    def code_reason(self, prog: str, code: str, label: str) -> str | None:
        if prog.startswith("python"):
            return python_write_reason(code, self.cwd, label)
        if prog in ("sh", "bash", "zsh", "dash"):
            inner = _Shell(self.cwd, self.depth + 1, self.vars).run(code)
            return f"{label}: {inner}" if inner else None
        return other_write_reason(code, self.cwd, label)

    def script_reason(self, prog: str, word: str, subs: list[str], rest: list[str]) -> str | None:
        path = self.path(word, subs)
        if path is None:
            return f"a script it can't follow ({word.translate(_UNMASK)})"
        if _is_test_invocation([prog, *rest], path) or is_skill_script(path):
            return None
        name = os.path.basename(path)
        if path in self.made:
            src = self.made[path]
            if src is None:
                return f"script {name}, written by this same command"
        else:
            try:
                with open(path, encoding="utf-8", errors="ignore") as f:
                    src = f.read(262144)
            except FileNotFoundError:
                return f"script {name}, which doesn't exist yet (something in this command may write it)"
            except OSError:
                return None
        kind = prog
        if path.endswith(".py"):
            kind = "python3"
        elif path.endswith((".sh", ".bash", ".zsh")):
            kind = "bash"
        elif path.endswith((".js", ".mjs", ".cjs", ".ts", ".rb", ".pl")):
            kind = "node"
        elif src.startswith("#!"):
            first = src.split("\n", 1)[0]
            kind = "python3" if "python" in first else "bash" if re.search(r"\b(?:ba|z|da)?sh\b", first) else "node"
        return self.code_reason(kind, src, f"script {name}")


def detect_script_file_write(cmd: str, cwd: str | None) -> str | None:
    if not cmd or not cmd.strip():
        return None
    return _Shell(cwd).run(cmd)


def evaluate(event: dict) -> dict:
    call = event.get("toolCall") or {}
    name = str(call.get("name") or "")
    args = call.get("args") if isinstance(call.get("args"), dict) else {}
    cwd = event.get("cwd") if isinstance(event.get("cwd"), str) else None

    if name in ("edit_file", "replace_file_content", "multi_replace_file_content"):
        return check_edit_file(args, cwd)
    if name in ("write_file", "write_to_file"):
        return check_write_file(args, cwd)
    if name == "run_command":
        cmd = str(args.get("CommandLine") or "")
        cmd_cwd = args.get("Cwd") if isinstance(args.get("Cwd"), str) and args.get("Cwd") else cwd
        why = detect_script_file_write(cmd, cmd_cwd)
        if why:
            return {
                "decision": "force_ask",
                "reason": (
                    f"Command modifies files ({why}). Prefer edit_file for file edits, write "
                    "throwaway files under /tmp or your scratch folder, or confirm if running "
                    "this script/command is intentional."
                ),
            }
    return {"decision": "allow"}


def main() -> None:
    try:
        raw = sys.stdin.read()
        event = json.loads(raw) if raw.strip() else {}
        verdict = evaluate(event) if isinstance(event, dict) else {"decision": "allow"}
    except Exception:
        verdict = {"decision": "allow"}
    sys.stdout.write(json.dumps(verdict, ensure_ascii=False) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
