#!/bin/bash
# Sets this Mac's Herdr up like the others: keys, the my-main layout, the mods, the theme,
# the Claude Code (and Codex, Antigravity CLI, Pi and omp) hook behind the ⌃Tab cards, the Antigravity
# CLI's title command (its terminals take their conversation's name), the hc-workers and hc-find
# skills (for Claude Code, Codex and the Antigravity CLI), hcme (the terminal's hc address), Claude Code's short command names (/ren, /u, /m, /st), the
# status lines of Claude Code, Codex and the Antigravity CLI (and Codex's theme), Yours
# (artifact-site) for all five (with Pi and omp), Claude Code's artifact-design skill in its Yours edition where
# the private submodule
# agent-plugin/claude/builtin-skills is checked out, the shell layer for Herdr panes (herdr-shell/,
# through its own install-mac), typort-link (Typort Desktop's port on every machine hc reaches, so
# `typort <file>` there, and ⌘-click on a file in any terminal, opens it in Typort here; where
# Typort Desktop is set up), and the Raycast ⌘G script.
# Safe to run again to update. Anything it replaces is copied first to
# ~/.config/herdr-app.backup-<time>/ (paths relative to your home folder).
#
#   ./install.sh --remote <machine>   (a machine from `hc machine ls`)
# puts the hook on that machine, so Claude, Codex, Antigravity (agy), Pi and omp sessions running there in
# Herdr terminals fill their ⌃Tab cards too (codex there runs --no-daemon in them, and Codex is
# asked to trust the hook; agy's terminals take their conversation's name). It also brings agy
# itself where it's missing (its first start asks to sign in), the hc-workers and hc-find skills,
# so an agent there can be a manager and find a session by its name, hcme, the short command names, the
# status lines of Claude Code, Codex and agy as here (and Codex's theme), the skills this Mac has (zhuconv/viberesearch's bootstrap and zenius's skill, or this Mac's copies
# where the bootstrap can't run), Typort's agent (this Mac's typort, where it's missing or differs
# and Node 18+ is), and the shell layer for Herdr panes (herdr-shell/, through its own install-server).
# Last, it checks the machine against this Mac. It needs python3 there, and
# zsh 5.8+ for the shell layer.
#   ./install.sh --remote --all
# refreshes this Mac's skills with the bootstrap first, then does that for every machine hc lists.
set -euo pipefail
cd "$(dirname "$0")"

# Codex in Herdr's terminals runs its sessions itself (--no-daemon), so the hook knows their
# terminal: the codex shell function in agent-plugin/codex/codex.sh, loaded by this line in ~/.bashrc and
# ~/.zshrc (each one there, and the login shell's even if not yet; added once, after a copy).
RC_LINE='if [ -f "$HOME/.local/share/agent-note/codex.sh" ]; then . "$HOME/.local/share/agent-note/codex.sh"; fi  # agent-note: Codex in Herdr terminals (herdr-config agent-plugin/codex/codex.sh)'
ADD_RC='for f in "$HOME/.bashrc" "$HOME/.zshrc"; do
  case $f in */."${SHELL##*/}"rc) ;; *) [ -f "$f" ] || continue ;; esac
  grep -qsF share/agent-note/codex.sh "$f" && continue
  if [ -f "$f" ]; then cp "$f" "$f.bak-$(date +%Y%m%d-%H%M%S)"; fi
  printf "\n%s\n" "$1" >>"$f" && echo "codex in Herdr terminals runs --no-daemon: loaded from $f"
done'
# codex-hooks-trust on a machine: does Codex there trust the hooks (and trust them if not). A Vista
# login node runs no Codex, so there it runs on a compute node of yours, which has the same home.
trust_on() { # machine
  case $1 in
    vista | vista2 | vista3)
      hc exec --on "$1" -- bash -c 'n=$(squeue --me -h -t R -o %N 2>/dev/null | head -1)
        n=$(scontrol show hostnames "$n" 2>/dev/null | head -1)
        if [ -z "$n" ]; then echo "codex-hooks-trust: not run (no compute node of yours is running); the codex command runs it on one."; exit 0; fi
        timeout 120 ssh -o ConnectTimeout=10 "$n" .local/bin/codex-hooks-trust </dev/null' || true ;;
    *) hc exec --on "$1" -- .local/bin/codex-hooks-trust || true ;;
  esac
}

# ./install.sh --remote --all: this Mac's skills first, from viberesearch's bootstrap, since the
# machines that can't run it get this Mac's copies and every machine is checked against this Mac.
# Then every machine `hc machine ls` shows as connected, side by side; each one's output follows
# once all are done.
if [ "${1:-}" = "--remote" ] && [ "${2:-}" = "--all" ]; then
  logs=$(mktemp -d)
  trap 'rm -rf "$logs"' EXIT
  if npx --yes github:zhuconv/viberesearch >"$logs/bootstrap.log" 2>&1; then
    echo "This Mac: skills refreshed (viberesearch's bootstrap)."
  else
    tail -20 "$logs/bootstrap.log"
    echo "This Mac: viberesearch's bootstrap failed (above), so no machine was touched." >&2
    exit 1
  fi
  started="" off="" failed=""
  while read -r name status; do
    if [ "$status" = connected ]; then
      ./install.sh --remote "$name" >"$logs/$name.log" 2>&1 &
      started="$started $name:$!"
    else
      off="$off $name"
    fi
  done < <(hc machine ls --json | python3 -c 'import json, sys
for m in json.load(sys.stdin)["machines"]: print(m["name"], m.get("state", ""))')
  if [ -z "$started$off" ]; then
    echo "hc lists no machines here (hc machine ls)." >&2
    exit 1
  fi
  for job in $started; do
    wait "${job##*:}" || failed="$failed ${job%%:*}"
  done
  for job in $started; do
    echo "======== ${job%%:*}"
    cat "$logs/${job%%:*}.log"
  done
  echo
  [ -z "$off" ] || echo "Not connected, so left out:$off. Run ./install.sh --remote <machine> once it is."
  [ -z "$failed" ] || echo "Not all in place on:$failed (see above)."
  [ -z "$off$failed" ] || exit 1
  echo "Every machine is set up and checked against this Mac."
  exit 0
fi

if [ "${1:-}" = "--remote" ]; then
  m=${2:?usage: ./install.sh --remote <machine>, or --remote --all}
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  : >"$tmp/sent"
  problems=""
  send() { # <path there, from its home> <file here>: copies it, and lists it for the check at the end
    hc file write --on "$m" "$1" <"$2" >/dev/null
    printf '%s|%s\n' "$1" "$2" >>"$tmp/sent"
  }
  # The Antigravity CLI (agy) where it's missing, first, so the steps below set it up too
  # (agent-plugin/antigravity/install-agy.sh). Signing in is left to its first start.
  hc exec --on "$m" --timeout 300 -- bash -c "$(cat agent-plugin/antigravity/install-agy.sh)" || problems="$problems, agy"
  send .local/bin/agent-note agent-plugin/shared/agent-note
  send .local/bin/agy-edit-guard agent-plugin/antigravity/edit-guard.py
  send .local/bin/artifact-site-mcp agent-plugin/shared/artifact-site-mcp
  send .local/bin/artifact-md agent-plugin/shared/artifact-md
  send .local/bin/hcme agent-plugin/shared/hcme
  hc exec --on "$m" -- chmod +x .local/bin/agent-note .local/bin/agy-edit-guard .local/bin/artifact-site-mcp .local/bin/artifact-md .local/bin/hcme
  hc exec --on "$m" -i -- python3 - <agent-plugin/claude/add-agent-note.py
  hc exec --on "$m" -i -- python3 - <agent-plugin/codex/add-agent-note.py
  hc exec --on "$m" -i -- python3 - <agent-plugin/antigravity/add-agent-note.py
  hc exec --on "$m" -i -- python3 - <agent-plugin/antigravity/add-edit-guard.py
  hc exec --on "$m" -i -- python3 - <agent-plugin/antigravity/add-permissions.py
  hc exec --on "$m" -i -- python3 - <agent-plugin/shared/add-artifact-site.py
  # The status lines, as on this Mac: Claude Code's and agy's run the scripts sent here; Codex's is
  # its own, with its theme, from agent-plugin/codex/tui.toml (only where Codex has run). Codex's
  # script reads tui.toml beside itself, so both go to a folder there for the run.
  send .claude/statusline.sh agent-plugin/claude/statusline.sh
  send .config/antigravity/statusline.sh agent-plugin/antigravity/statusline.sh
  hc exec --on "$m" -- chmod +x .claude/statusline.sh .config/antigravity/statusline.sh
  hc exec --on "$m" -i -- python3 - <agent-plugin/claude/add-statusline.py
  hc exec --on "$m" -i -- python3 - <agent-plugin/antigravity/add-statusline.py
  hc file write --on "$m" .cache/herdr-codex-tui/add-statusline.py <agent-plugin/codex/add-statusline.py >/dev/null
  hc file write --on "$m" .cache/herdr-codex-tui/tui.toml <agent-plugin/codex/tui.toml >/dev/null
  hc exec --on "$m" -- sh -c 'python3 .cache/herdr-codex-tui/add-statusline.py; e=$?; rm -rf .cache/herdr-codex-tui; exit $e'
  # The settings a server's agy has, with this Mac's model (agent-plugin/antigravity/add-server-settings.py).
  model=$(python3 -c 'import json, os; print(json.load(open(os.path.expanduser("~/.gemini/antigravity-cli/settings.json"))).get("model", ""))' 2>/dev/null || true)
  hc exec --on "$m" -i -- python3 - "$model" <agent-plugin/antigravity/add-server-settings.py
  hc exec --on "$m" -- mkdir -p .local/share/agent-note
  send .local/share/agent-note/codex.sh agent-plugin/codex/codex.sh
  # Pi's and omp's extension, linked into their folders where they have run.
  send .local/share/agent-note/agent-note.js agent-plugin/pi/agent-note.js
  hc exec --on "$m" -i -- python3 - <agent-plugin/pi/add-agent-note.py
  send .local/bin/codex-hooks-trust agent-plugin/codex/codex-hooks-trust
  hc exec --on "$m" -- chmod +x .local/bin/codex-hooks-trust
  hc exec --on "$m" -- sh -c "$ADD_RC" sh "$RC_LINE"
  trust_on "$m"
  # Typort's agent (`typort <file>` opens the file in Typort Desktop on this Mac, over the port
  # typort-link keeps open from here; ⌘-click on a file in Herdr runs it): this Mac's copy, where
  # it's missing or differs from this Mac's, so a run also updates it, and Node 18 or newer is.
  # A typort from elsewhere (npm, a checkout) is left alone. typort-link sends Typort Desktop's
  # token itself.
  if [ -f "$HOME/.typort/bin/typort" ]; then
    said=$(hc exec --on "$m" -i -- sh -c '
      t=$HOME/.typort/bin/typort
      new=$(mktemp) || exit 1
      trap "rm -f $new" EXIT
      cat >"$new"
      if [ -f "$t" ] && cmp -s "$new" "$t"; then echo "up to date"; exit 0; fi
      if [ ! -e "$t" ] && command -v typort >/dev/null 2>&1; then echo "there already, not from here: left alone"; exit 0; fi
      node=$(command -v node 2>/dev/null)
      [ -n "$node" ] || for d in "$HOME"/.nvm/versions/node/*/bin /opt/homebrew/bin /usr/local/bin; do [ -x "$d/node" ] && node=$d/node; done
      v=$([ -n "$node" ] && "$node" --version 2>/dev/null | sed "s/^v//; s/[.].*//")
      if [ -z "$v" ] || [ "$v" -lt 18 ]; then echo "not installed: it needs Node 18 or newer there"; exit 0; fi
      if [ -e "$t" ]; then result=updated; else result=installed; fi
      mkdir -p "$HOME/.typort/bin" "$HOME/.local/bin" && cat "$new" >"$t.new" && chmod +x "$t.new" && mv -f "$t.new" "$t" &&
        ln -sfn "$t" "$HOME/.local/bin/typort" && echo "$result"' <"$HOME/.typort/bin/typort") || said="not installed (above)"
    echo "$m: typort: $said"
    case $said in "not installed (above)") problems="$problems, typort" ;; esac
  fi
  # The skills as on a Mac (see below): one copy in ~/.agents/skills, a link in ~/.claude/skills.
  for s in hc-workers hc-find; do
    hc exec --on "$m" -- rm -rf ".agents/skills/$s"
    for f in "agent-plugin/shared/skills/$s"/*; do
      [ -f "$f" ] || continue # files only: not a __pycache__ that running find.py here left
      send ".agents/skills/$s/${f##*/}" "$f"
    done
    hc exec --on "$m" -- sh -c 'd=$HOME/.claude/skills/$1; mkdir -p "${d%/*}"
      if [ -L "$d" ] || [ ! -e "$d" ]; then ln -sfn "../../.agents/skills/$1" "$d"
      else echo "$d is a folder, so Claude Code keeps that copy" >&2; fi' sh "$s"
  done
  # Claude Code's mods in ~/.claude/mods, loaded by new sessions: the short command names, and
  # accounts (/auth, and the account tag on artifact links).
  (cd agent-plugin/claude/mods && find short-names accounts -type f ! -name .DS_Store ! -name tsconfig.json ! -path '*/.claude-plugin/types/*' ! -path '*/__pycache__/*') | while read -r f; do
    send ".claude/mods/$f" "agent-plugin/claude/mods/$f"
  done
  hc exec --on "$m" -- chmod +x .claude/mods/accounts/signin .claude/mods/accounts/token .claude/mods/accounts/reopen
  hc exec --on "$m" -i -- python3 - <agent-plugin/claude/add-mods.py
  # The accounts mod's table of aliases and emails, readable by its owner only.
  table="$HOME/.config/claude-accounts/accounts.json"
  if [ -f "$table" ]; then
    hc exec --on "$m" -i -- sh -c 'umask 077; d=$HOME/.config/claude-accounts
      mkdir -p "$d" && cat >"$d/accounts.json" && chmod 600 "$d/accounts.json"' <"$table"
    printf '%s|%s\n' .config/claude-accounts/accounts.json "$table" >>"$tmp/sent"
  fi
  # Yours (artifact-site) skill and personal connection token, readable by its owner only. macOS's
  # tar sends no metadata (COPYFILE_DISABLE, --no-xattrs), which Linux would keep as ._ files.
  if [ -d "$HOME/.agents/skills/artifact-site" ]; then
    COPYFILE_DISABLE=1 tar --no-xattrs -C "$HOME/.agents/skills" -cf - artifact-site | hc exec --on "$m" -i -- sh -c '
      mkdir -p "$HOME/.agents/skills" "$HOME/.claude/skills" &&
      rm -rf "$HOME/.agents/skills/artifact-site" &&
      tar -C "$HOME/.agents/skills" -xf - &&
      ln -sfn "../../.agents/skills/artifact-site" "$HOME/.claude/skills/artifact-site" &&
      if [ -d "$HOME/.codex" ]; then mkdir -p "$HOME/.codex/skills" && ln -sfn "../../.agents/skills/artifact-site" "$HOME/.codex/skills/artifact-site"; fi'
  fi
  # Remove retired artifact-diagramming if an earlier run placed it there; diagram-design replaces it.
  hc exec --on "$m" -- rm -rf .agents/skills/artifact-diagramming .claude/skills/artifact-diagramming .gemini/config/skills/artifact-diagramming
  # Claude Code's artifact-design skill in its Yours edition (from the private submodule, if it is
  # checked out here): one copy in ~/.agents/skills, a link in ~/.claude/skills, as above.
  bs=agent-plugin/claude/builtin-skills/skills
  if [ -f "$bs/artifact-design/SKILL.md" ]; then
    names=$(cd "$bs" && ls)
    COPYFILE_DISABLE=1 tar --no-xattrs -C "$bs" -cf - $names | hc exec --on "$m" -i -- sh -c '
      mkdir -p "$HOME/.agents/skills" "$HOME/.claude/skills" || exit 1
      for s in "$@"; do rm -rf "$HOME/.agents/skills/$s"; done
      tar -C "$HOME/.agents/skills" -xf - || exit 1
      for s in "$@"; do d=$HOME/.claude/skills/$s
        if [ -L "$d" ] || [ ! -e "$d" ]; then ln -sfn "../../.agents/skills/$s" "$d"
        else echo "$d is a folder, so Claude Code keeps that copy" >&2; fi
      done' sh $names
  fi
  if [ -f "$HOME/.config/artifact-site/config.json" ]; then
    # The tokens there mirror this Mac's, so a deployment retired here loses its token there too.
    COPYFILE_DISABLE=1 tar --no-xattrs -C "$HOME/.config" -cf - artifact-site | hc exec --on "$m" -i -- sh -c '
      umask 077; mkdir -p "$HOME/.config" && rm -rf "$HOME/.config/artifact-site/tokens" && tar -C "$HOME/.config" -xf - &&
      chmod 700 "$HOME/.config/artifact-site" "$HOME/.config/artifact-site/tokens" 2>/dev/null || true
      chmod 600 "$HOME/.config/artifact-site/config.json" "$HOME/.config/artifact-site/tokens/"* 2>/dev/null || true'
  fi
  # Yours' own CLI, the artifact-site command the agents' rules publish with, at this Mac's version,
  # where Node 24 with npm is there (agent-plugin/shared/install-artifact-site-cli.sh). Elsewhere
  # agents publish through artifact-md and the MCP's Python relay, which need no Node.
  if as_v=$(artifact-site --version 2>/dev/null) && [ -n "$as_v" ]; then
    if out=$(hc exec --on "$m" --timeout 300 -- bash -lc "$(cat agent-plugin/shared/install-artifact-site-cli.sh)" bash "$as_v" 2>&1); then
      if [ "$(printf '%s\n' "$out" | tail -1)" = none ]; then
        echo "$m: no Node 24 with npm there, so no artifact-site command: agents publish through artifact-md and the MCP."
      else
        echo "$m: the artifact-site command, $as_v."
      fi
    else
      printf '%s\n' "$out" | tail -5
      echo "$m: installing the artifact-site command failed (above)."
      problems="$problems, the artifact-site command"
    fi
  fi
  # The skills this Mac has: zhuconv/viberesearch's bootstrap and zenius's skill where Node 24 with
  # npm is there and threads aren't scarce (the bootstrap's git clones need some; a TACC login node
  # allows each user 100); this Mac's copies of the same skills elsewhere
  # (agent-plugin/shared/copy-skills.py). debug-live comes only beside VS Code's DebugMCP extension.
  # (The script is a variable first: macOS's bash 3.2 misreads it quoted inside $(...).)
  probe_sh='dm=no
    for d in .vscode/extensions .vscode-server/extensions .cursor/extensions; do
      if ls "$HOME/$d" 2>/dev/null | grep -q "^ozzafar.debugmcpextension"; then dm=yes; fi
    done
    u=$(ulimit -u)
    if [ "$u" = unlimited ] || [ "$u" -ge 1000 ]; then
      for b in $(ls -d "$HOME"/.nvm/versions/node/v*/bin 2>/dev/null | sort -V -r) ""; do
        v=$(PATH=${b:+$b:}$PATH node -p "parseInt(process.versions.node)" 2>/dev/null) || continue
        if [ "${v:-0}" -ge 24 ] && PATH=${b:+$b:}$PATH npm -v >/dev/null 2>&1; then echo "bootstrap $dm $b"; exit; fi
      done
    fi
    echo "copy $dm"'
  probe=$(hc exec --on "$m" -- bash -lc "$probe_sh" 2>/dev/null | tail -1) || probe=""
  read -r route dm nodebin <<<"$probe"
  if [ "$route" = bootstrap ]; then
    if hc exec --on "$m" --timeout 600 -- bash -lc 'export PATH=${1:+$1:}$PATH
        npx --yes github:zhuconv/viberesearch || exit 1
        a=""; if command -v claude >/dev/null; then a="$a claude-code"; fi; if command -v codex >/dev/null; then a="$a codex"; fi
        [ -z "$a" ] || npx -y skills add zhuconv/zenius --skill zenius -g -a $a -y' bash "$nodebin" >"$tmp/skills.log" 2>&1; then
      echo "$m: skills from viberesearch's bootstrap, and zenius's skill."
    else
      tail -20 "$tmp/skills.log"
      echo "$m: viberesearch's bootstrap failed (above)."
      problems="$problems, skills"
    fi
  else
    python3 agent-plugin/shared/copy-skills.py plan "${dm:-no}" >"$tmp/plan.json"
    names=$(python3 -c 'import json, sys; print(" ".join(json.load(open(sys.argv[1]))["skills"]))' "$tmp/plan.json")
    paths=""
    for s in $names; do paths="$paths .agents/skills/$s"; done
    if [ -d "$HOME/.diagram-design/profiles" ]; then paths="$paths .diagram-design/profiles"; fi
    COPYFILE_DISABLE=1 tar --no-xattrs -C "$HOME" -chf - $paths | hc exec --on "$m" -i -- sh -c '
      for s in "$@"; do rm -rf "$HOME/.agents/skills/$s"; done
      mkdir -p "$HOME/.agents/skills" && tar -C "$HOME" -xf -' sh $names
    hc file write --on "$m" .cache/herdr-skills-plan.json <"$tmp/plan.json" >/dev/null
    if said=$(hc exec --on "$m" -i -- python3 - apply <agent-plugin/shared/copy-skills.py); then
      echo "$m: $said"
    else
      echo "$m: copying this Mac's skills failed (above)."
      problems="$problems, skills"
    fi
  fi
  # The shell layer for Herdr panes, from this checkout's herdr-shell/: its own installer copies it,
  # sets up starship, atuin and the zsh plugins there, and checks it in a new terminal.
  herdr-shell/install-server "$m" || problems="$problems, the shell layer for Herdr panes"
  # Last, the machine against this Mac: the files sent above, and every skill
  # (agent-plugin/shared/check-remote.py).
  said=""
  python3 agent-plugin/shared/check-remote.py state >"$tmp/here.json"
  if hc exec --on "$m" -i -- python3 - state $(cut -d'|' -f1 "$tmp/sent") <agent-plugin/shared/check-remote.py >"$tmp/there.json" &&
    said=$(python3 agent-plugin/shared/check-remote.py compare "$tmp/here.json" "$tmp/there.json" "$tmp/sent" "${dm:-no}"); then
    echo "$m: $said"
  else
    echo "$m: ${said:-the check could not run}"
    problems="$problems, the check"
  fi
  later="Claude sessions there pick up the hook on their next prompt, Codex ones when they start; new shells and sessions see the rest."
  if [ -z "$problems" ]; then
    echo "$m: agent-note, artifact-site (plus artifact-design where the private submodule is here), agy, the codex function, the status lines, the skills, the short command names, /auth and the shell layer for Herdr panes are in place. $later"
    exit 0
  fi
  echo "$m: not all in place (${problems#, }: see above); the rest is. $later"
  exit 1
fi

. ./paths.sh

if [ ! -d "$H" ]; then
  echo "Herdr isn't set up yet: install it and open it once, then run this again." >&2
  exit 1
fi

backup="$HOME/.config/herdr-app.backup-$(date +%Y%m%d-%H%M%S)"
keep() { # keep <live path>: copy it into the backup before it changes
  local rel="${1#"$HOME"/}"
  mkdir -p "$backup/$(dirname "$rel")"
  cp -R "$1" "$backup/$rel"
}

for item in "${ITEMS[@]}"; do
  src=${item%%|*} dst=${item#*|}
  if [ -e "${dst%/}" ] && ! diff -rq -x gpui-kit.d.ts -x jsconfig.json -x .DS_Store -x tsconfig.json -x types -x __pycache__ "${src%/}" "${dst%/}" >/dev/null 2>&1; then
    keep "${dst%/}"
  fi
  mkdir -p "$(dirname "${dst%/}")"
  rsync -a --delete "${SKIP[@]}" "$src" "$dst"
done
chmod +x "$HOME/.local/bin/agent-note" "$HOME/.local/bin/agy-edit-guard" "$HOME/.local/bin/artifact-site-mcp" "$HOME/.local/bin/artifact-md" "$HOME/.local/bin/hcme" "$HOME/.local/bin/typort-link" "$HOME/.local/bin/hcs-open" "$HOME/.local/bin/herdr-link"

# Skills are laid out as `npx skills` installs them: one copy in ~/.agents/skills (paths.sh puts it
# there), which Codex and the Antigravity CLI read, and a link to it in ~/.claude/skills for Claude Code.
link_skill() { # name
  local d="$HOME/.claude/skills/$1"
  [ "$(readlink "$d" 2>/dev/null)" = "../../.agents/skills/$1" ] && return
  if [ -e "$d" ] || [ -L "$d" ]; then keep "$d"; rm -rf "$d"; fi
  mkdir -p "$HOME/.claude/skills"
  ln -s "../../.agents/skills/$1" "$d"
}
link_skill hc-workers
link_skill hc-find

# Yours (artifact-site): install @artifact-site/cli and its bundled skill when Node 24+ is here.
node24=""
for cand in "$(command -v node 2>/dev/null || true)" /opt/homebrew/opt/node@24/bin/node /opt/homebrew/bin/node /usr/local/opt/node@24/bin/node /usr/local/bin/node; do
  if [ -n "$cand" ] && [ -x "$cand" ] && [ "$("$cand" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 24 ] 2>/dev/null; then
    node24=$cand; break
  fi
done
if [ -n "$node24" ]; then
  node_dir=$(dirname "$node24")
  if ! PATH="$node_dir:$PATH" command -v artifact-site >/dev/null 2>&1 && [ -x "$node_dir/npm" ]; then
    PATH="$node_dir:$PATH" "$node_dir/npm" install -g @artifact-site/cli >/dev/null 2>&1 || true
  fi
  as_cli=$(PATH="$node_dir:/opt/homebrew/bin:/usr/local/bin:$PATH" command -v artifact-site 2>/dev/null || true)
  if [ -n "$as_cli" ] && [ ! -f "$HOME/.agents/skills/artifact-site/SKILL.md" ]; then
    "$node24" "$as_cli" skill install --bundled --dir "$HOME/.agents/skills/artifact-site" >/dev/null 2>&1 || true
  fi
fi
if [ -d "$HOME/.agents/skills/artifact-site" ]; then
  link_skill artifact-site
  if [ -d "$HOME/.codex" ]; then
    mkdir -p "$HOME/.codex/skills"
    ln -sfn "../../.agents/skills/artifact-site" "$HOME/.codex/skills/artifact-site"
  fi
fi

# Claude Code's own artifact-design skill in its Yours edition, from the private submodule
# agent-plugin/claude/builtin-skills, where it is checked out (`git -c
# submodule.agent-plugin/claude/builtin-skills.update=checkout submodule update --init
# agent-plugin/claude/builtin-skills`). It keeps the built-in name, so in Claude Code it takes the
# built-in one's place. ~/.agents/skills links to the checkout, and ~/.claude/skills links to that.
# Codex and the Antigravity CLI (since 1.5.19) read ~/.agents/skills themselves, so neither needs
# a link of its own. Built-in artifact-diagramming is retired in favor of
# cathrynlavery/diagram-design (and turned off in ~/.claude/settings.json), which
# zhuconv/viberesearch's bootstrap installs and links.
for dead in "$HOME/.agents/skills/artifact-diagramming" "$HOME/.claude/skills/artifact-diagramming" "$HOME/.gemini/config/skills/artifact-diagramming"; do
  if [ -L "$dead" ] || [ -e "$dead" ]; then rm -rf "$dead"; fi
done
bs="$PWD/agent-plugin/claude/builtin-skills/skills"
if [ -f "$bs/artifact-design/SKILL.md" ]; then
  for d in "$bs"/*/; do
    s=$(basename "$d") t="$HOME/.agents/skills/$(basename "$d")"
    if [ "$(readlink "$t" 2>/dev/null)" != "$bs/$s" ]; then
      if [ -e "$t" ] || [ -L "$t" ]; then keep "$t"; rm -rf "$t"; fi
      mkdir -p "$HOME/.agents/skills"
      ln -s "$bs/$s" "$t"
    fi
    link_skill "$s"
  done
fi

# Claude Code: run agent-note on UserPromptSubmit, Stop, SessionStart, PreCompact and
# PermissionRequest (added once, never twice). Codex: the same hook, trusted (only where Codex has run, ~/.codex).
# Antigravity CLI: the same hook, and agent-note as its title command (only where agy has run),
# its edit guard, and allow rules for what our skills run (hc, Yours, skill scripts).
# Pi and omp: an extension that runs it (only where each has run), and omp in ~/.local/bin, where
# only the shell's startup file puts it on PATH, so hc finds it.
# All share one Yours (artifact-site) MCP and rules configuration.
python3 agent-plugin/claude/add-agent-note.py
python3 agent-plugin/codex/add-agent-note.py
python3 agent-plugin/antigravity/add-agent-note.py
python3 agent-plugin/pi/add-agent-note.py
python3 agent-plugin/antigravity/add-edit-guard.py
python3 agent-plugin/antigravity/add-permissions.py
python3 agent-plugin/shared/add-artifact-site.py
# Claude Code's mods (agent-plugin/claude/mods/short-names and accounts, put in ~/.claude/mods by
# paths.sh): every new session loads them.
python3 agent-plugin/claude/add-mods.py
# Status lines: Claude Code's and the Antigravity CLI's run the scripts paths.sh puts in
# ~/.claude/statusline.sh and ~/.config/antigravity/statusline.sh (a status line of your own stays);
# Codex's is its own, with its theme, from agent-plugin/codex/tui.toml (only where Codex has run).
python3 agent-plugin/claude/add-statusline.py
python3 agent-plugin/antigravity/add-statusline.py
python3 agent-plugin/codex/add-statusline.py
# Codex in Herdr's terminals runs --no-daemon (see RC_LINE above), and Codex is asked whether it
# trusts the hooks, which are then trusted with its own hashes if not.
sh -c "$ADD_RC" sh "$RC_LINE"
chmod +x "$HOME/.local/bin/codex-hooks-trust"
"$HOME/.local/bin/codex-hooks-trust" || true

# The shell layer for Herdr panes (herdr-shell/, which paths.sh puts in ~/.config/herdr-shell): its
# own installer adds its block to ~/.zshrc and atuin's config, and starship, atuin and the zsh
# plugins where this Mac has none.
herdr-shell/install-mac || echo "The shell layer for Herdr panes isn't all set up (above)."

# typort-link (paths.sh puts it in ~/.local/bin): Typort Desktop's port on every machine hc reaches
# over ssh, so `typort <file>` there, and ⌘-click on a file in a terminal (mods/my-typort), opens it
# in Typort here. A launchd agent keeps it running, where Typort Desktop is set up.
typort/install-mac || echo "typort-link isn't running (above)."

# Links to Claude sessions (Copy link on an Overview card, herdr-resume://…): a small app that macOS
# opens for them, "~/Applications/Herdr Links.app", which hands them to Herdr (mods/my-tabs/link.js).
herdr-app/links/install-mac || echo "Herdr Links.app wasn't built (above): herdr-resume:// links won't open."

# Small C helpers. The Command Line Tools' default SDK can be newer than its compiler; then an
# older SDK that links is used.
build_c() { # source, binary
  for sdk in "" $(ls -d /Library/Developer/CommandLineTools/SDKs/MacOSX[0-9]*.sdk 2>/dev/null | sort -r); do
    clang -O2 ${sdk:+-isysroot "$sdk"} -framework ApplicationServices -o "$2" "$1" 2>/dev/null && return 0
  done
  return 1
}
# postkey hands ⌘G back to VS Code.
build_c "$HOME/.local/share/postkey/postkey.c" "$HOME/.local/bin/postkey" \
  || echo "postkey wasn't built (needs the Xcode Command Line Tools): ⌘G in VS Code won't find-next."
# herdr-optwatch tells the Projects panel when ⌥ is held, to show the projects' ⌥1–⌥9 numbers.
build_c "$H/mods/my-projects/optwatch.c" "$HOME/.local/bin/herdr-optwatch" \
  || echo "herdr-optwatch wasn't built (needs the Xcode Command Line Tools): holding ⌥ won't number the projects."

# herdr-update-check: run it when Herdr's update pill shows, and again after the restart.
ln -sfn "$PWD/update-check.py" "$HOME/.local/bin/herdr-update-check"

herdr-app do layout.switch --name my-main >/dev/null 2>&1 || true

[ -d "$backup" ] && echo "Replaced files were saved in $backup"
cat <<EOF
Done. Herdr picks the changes up live (in Herdr, ⌘⇧L switches layouts if my-main isn't shown).
Two steps only you can do, once per Mac:
  1. Raycast → Settings → Extensions: if "Go to Waiting Agent" isn't listed, press + →
     Add Script Directory → ~/raycast-scripts. Then record ⌘G as its hotkey.
  2. System Settings → Privacy & Security → Accessibility: allow Raycast
     (so ⌘G still does find-next in VS Code).
EOF
