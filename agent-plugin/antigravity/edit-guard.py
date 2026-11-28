#!/usr/bin/env python3
"""PreToolUse guard for Antigravity (agy): gives it Claude Code's str_replace safety.

 Installed in ~/.gemini/config/hooks.json as `herdr-edit-guard` (~/.local/bin/agy-edit-guard):
 1. `edit_file` (and IDE `replace_file_content` / `multi_replace_file_content`): `Target` must
    match uniquely (once) in the file; multiple matches are denied instead of silently replacing
    every occurrence.
 2. `write_file` (and IDE `write_to_file`): overwriting an existing non-empty file is denied (use
    `edit_file` instead; `Append=true` and populating a 0-byte placeholder file stay allowed).
 3. `run_command`: commands or scripts that write/mutate files return `force_ask` so the user
    explicitly confirms them (even in auto mode or when the interpreter binary was previously
    always-allowed), while read-only commands, tests, and `2>/dev/null` pass straight through.

Antigravity's PreToolUse hooks are fail-closed on script errors, so any unexpected internal
exception falls back to `{"decision": "allow"}`.
"""
from __future__ import annotations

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
    if not path or not os.path.exists(path):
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


def _strip_quotes(cmd: str) -> str:
    """Replaces single- and double-quoted spans with spaces so shell operators outside quotes
    can be matched without false positives from `=>` or `>` inside inline code strings."""
    out: list[str] = []
    i, n = 0, len(cmd)
    quote: str | None = None
    while i < n:
        ch = cmd[i]
        if quote is None:
            if ch == "\\":
                out.append("  ")
                i += 2
                continue
            if ch in ("'", '"'):
                quote = ch
                out.append(" ")
                i += 1
                continue
            out.append(ch)
            i += 1
        elif quote == "'":
            if ch == "'":
                quote = None
            out.append(" ")
            i += 1
        else:  # double quote
            if ch == "\\" and i + 1 < n:
                out.append("  ")
                i += 2
                continue
            if ch == '"':
                quote = None
            out.append(" ")
            i += 1
    return "".join(out)


_REDIRECT_RE = re.compile(
    r"(?:^|[\s;|&()])(?:\d*>>?|\&>>?|>>?\|)\s*(?!&)(?!/dev/(?:null|stdout|stderr)(?:$|[\s;|&()]))(\S+)"
)

_INLINE_WRITE_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\.(?:write_text|write_bytes)\s*\("), "Path.write_text/write_bytes"),
    (re.compile(r"\b(?:writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream)\s*\("), "fs write"),
    (re.compile(r"\bos\.(?:replace|rename|remove|unlink)\s*\("), "os.replace/rename/remove"),
    (re.compile(r"\bshutil\.(?:copy\w*|move|rmtree)\s*\("), "shutil copy/move/rmtree"),
    (re.compile(r"\bopen\s*\([^)\n]*,\s*(?:mode\s*=\s*)?['\"][wax+][^'\"]*['\"]"), "open(..., write mode)"),
    (re.compile(r"\bfileinput\.input\s*\([^)]*inplace\s*=\s*True"), "fileinput inplace"),
)

_SHELL_MUTATORS = frozenset({"tee", "cp", "mv", "rsync", "install", "dd", "truncate", "patch"})
_INTERPRETERS = frozenset({"python", "python3", "node", "ruby", "perl", "sh", "bash", "zsh"})
_SCRIPT_EXTS = (".py", ".sh", ".bash", ".zsh", ".js", ".mjs", ".cjs", ".ts", ".rb", ".pl")
_WRAPPERS = frozenset({"sudo", "env", "nohup", "time", "nice", "command", "exec"})


def _scan_code_writes(code: str) -> str | None:
    for rx, label in _INLINE_WRITE_PATTERNS:
        if rx.search(code):
            return label
    return None


def _is_test_invocation(tokens: list[str], script_arg: str | None) -> bool:
    if any(t in ("--test", "-n", "--check", "pytest", "unittest", "py_compile") for t in tokens):
        return True
    if script_arg:
        base = os.path.basename(script_arg)
        if ".test." in base or ".spec." in base or base.startswith("test_") or base.endswith("_test.py"):
            return True
    return False


def detect_script_file_write(cmd: str, cwd: str | None) -> str | None:
    if not cmd or not cmd.strip():
        return None

    unquoted = _strip_quotes(cmd)
    m_red = _REDIRECT_RE.search(unquoted)
    if m_red:
        return f"shell redirect to {m_red.group(1)}"

    hit_inline = _scan_code_writes(cmd)
    if hit_inline and re.search(r"\b(?:python3?|node|ruby|perl)\b", unquoted):
        return f"inline script ({hit_inline})"

    # Split unquoted command on shell control operators (`|`, `;`, `&&`, `||`, `\n`) to inspect each stage.
    segments = re.split(r"\|\||&&|[|;\n]", cmd)
    for seg in segments:
        seg = seg.strip().lstrip("(").rstrip(")").strip()
        if not seg:
            continue
        try:
            tokens = shlex.split(seg, posix=True)
        except ValueError:
            tokens = seg.split()
        # Strip leading VAR=val assignments and wrapper commands (sudo, env, …).
        idx = 0
        while idx < len(tokens):
            tok = tokens[idx]
            if "=" in tok and not tok.startswith("-") and tok.split("=", 1)[0].isidentifier():
                idx += 1
                continue
            if os.path.basename(tok) in _WRAPPERS:
                idx += 1
                while idx < len(tokens) and tokens[idx].startswith("-"):
                    idx += 1
                continue
            break
        if idx >= len(tokens):
            continue

        prog = os.path.basename(tokens[idx])
        rest = tokens[idx + 1 :]

        if prog in _SHELL_MUTATORS:
            return f"{prog} command"
        if prog == "rm" or prog == "unlink":
            return f"{prog} file deletion"
        if prog == "git" and rest[:1] == ["apply"]:
            return "git apply"
        if prog in ("sed", "gsed") and any(a == "-i" or a.startswith("-i") or a.startswith("--in-place") for a in rest):
            return f"{prog} -i in-place edit"
        if prog in ("perl", "ruby") and any(re.match(r"^-[A-Za-z]*i", a) for a in rest):
            return f"{prog} -i in-place edit"
        if prog in ("awk", "gawk") and ("inplace" in rest or "-i" in rest):
            return f"{prog} inplace edit"
        if prog == "tar" and any(a in ("-x", "--extract") or re.match(r"^-[A-Za-z]*x", a) for a in rest):
            return "tar extract"
        if prog == "unzip" and not any(a in ("-l", "-t", "-v", "-p") for a in rest):
            return "unzip extract"

        # Check executed script files: `./foo.sh`, `python3 setup.py`, `bash deploy.sh`
        script_candidate: str | None = None
        if prog in _INTERPRETERS:
            if _is_test_invocation([prog, *rest], None):
                continue
            for a in rest:
                if a in ("-c", "-e", "-m"):
                    break
                if not a.startswith("-"):
                    script_candidate = a
                    break
        elif prog.endswith(_SCRIPT_EXTS) or "/" in tokens[idx]:
            script_candidate = tokens[idx]

        if script_candidate and not _is_test_invocation([prog, *rest], script_candidate):
            resolved = _resolve_path(script_candidate, cwd)
            if resolved and os.path.isfile(resolved):
                try:
                    with open(resolved, encoding="utf-8", errors="ignore") as f:
                        src = f.read(65536)
                except OSError:
                    src = ""
                if resolved.endswith((".sh", ".bash", ".zsh")):
                    sub = _REDIRECT_RE.search(_strip_quotes(src))
                    if sub:
                        return f"script {os.path.basename(resolved)} redirects to {sub.group(1)}"
                    if re.search(r"\b(?:cp|mv|rsync|sed\s+-i|tee|rm)\b", _strip_quotes(src)):
                        return f"script {os.path.basename(resolved)} modifies files"
                code_hit = _scan_code_writes(src)
                if code_hit:
                    return f"script {os.path.basename(resolved)} ({code_hit})"

    return None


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
        why = detect_script_file_write(cmd, cwd)
        if why:
            return {
                "decision": "force_ask",
                "reason": (
                    f"Command modifies files ({why}). Prefer edit_file for file edits, or "
                    "confirm if running this script/command is intentional."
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
