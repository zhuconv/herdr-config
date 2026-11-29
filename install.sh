#!/bin/bash
# Sets this Mac's Herdr up like the others: keys, the my-main layout, the mods, the theme,
# the Claude Code (and Codex, and Antigravity CLI) hook behind the ⌃Tab cards, the Antigravity
# CLI's title command (its terminals take their conversation's name), the hc-workers and hc-find
# skills (for Claude Code, Codex and the Antigravity CLI), Claude Code's short command names (/ren, /u, /m, /st), the
# status lines of Claude Code, Codex and the Antigravity CLI (and Codex's theme), Yours
# (artifact-site) and diagram-design (cathrynlavery/diagram-design) for all three, with Claude
# Code's artifact-design skill in its Yours edition where the private submodule
# agent-plugin/claude/builtin-skills is checked out, and the Raycast ⌘G script.
# Safe to run again to update. Anything it replaces is copied first to
# ~/.config/herdr-app.backup-<time>/ (paths relative to your home folder).
#
#   ./install.sh --remote <machine>   (a machine from `hc machine ls`)
# puts the hook on that machine, so Claude, Codex and Antigravity (agy) sessions running there in
# Herdr terminals fill their ⌃Tab cards too (codex there runs --no-daemon in them, and Codex is
# asked to trust the hook; agy's terminals take their conversation's name), the hc-workers and
# hc-find skills, so an agent there can be a manager and find a session by its name, and the short
# command names. It needs python3 there.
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

if [ "${1:-}" = "--remote" ]; then
  m=${2:?usage: ./install.sh --remote <machine>}
  hc file write --on "$m" .local/bin/agent-note <agent-plugin/shared/agent-note >/dev/null
  hc file write --on "$m" .local/bin/agy-edit-guard <agent-plugin/antigravity/edit-guard.py >/dev/null
  hc file write --on "$m" .local/bin/artifact-site-mcp <agent-plugin/shared/artifact-site-mcp >/dev/null
  hc file write --on "$m" .local/bin/artifact-md <agent-plugin/shared/artifact-md >/dev/null
  hc exec --on "$m" -- chmod +x .local/bin/agent-note .local/bin/agy-edit-guard .local/bin/artifact-site-mcp .local/bin/artifact-md
  hc exec --on "$m" -i -- python3 - <agent-plugin/claude/add-agent-note.py
  hc exec --on "$m" -i -- python3 - <agent-plugin/codex/add-agent-note.py
  hc exec --on "$m" -i -- python3 - <agent-plugin/antigravity/add-agent-note.py
  hc exec --on "$m" -i -- python3 - <agent-plugin/antigravity/add-edit-guard.py
  hc exec --on "$m" -i -- python3 - <agent-plugin/shared/add-artifact-site.py
  hc exec --on "$m" -- mkdir -p .local/share/agent-note
  hc file write --on "$m" .local/share/agent-note/codex.sh <agent-plugin/codex/codex.sh >/dev/null
  hc file write --on "$m" .local/bin/codex-hooks-trust <agent-plugin/codex/codex-hooks-trust >/dev/null
  hc exec --on "$m" -- chmod +x .local/bin/codex-hooks-trust
  hc exec --on "$m" -- sh -c "$ADD_RC" sh "$RC_LINE"
  trust_on "$m"
  # The skills as on a Mac (see below): one copy in ~/.agents/skills, a link in ~/.claude/skills.
  for s in hc-workers hc-find; do
    hc exec --on "$m" -- rm -rf ".agents/skills/$s"
    for f in "agent-plugin/shared/skills/$s"/*; do
      hc file write --on "$m" ".agents/skills/$s/${f##*/}" <"$f" >/dev/null
    done
    hc exec --on "$m" -- sh -c 'd=$HOME/.claude/skills/$1; mkdir -p "${d%/*}"
      if [ -L "$d" ] || [ ! -e "$d" ]; then ln -sfn "../../.agents/skills/$1" "$d"
      else echo "$d is a folder, so Claude Code keeps that copy" >&2; fi' sh "$s"
  done
  # Claude Code's mods in ~/.claude/mods, loaded by new sessions: the short command names, and
  # accounts (/auth, and the account tag on artifact links).
  (cd agent-plugin/claude/mods && find short-names accounts -type f ! -name .DS_Store ! -name tsconfig.json ! -path '*/.claude-plugin/types/*') | while read -r f; do
    hc file write --on "$m" ".claude/mods/$f" <"agent-plugin/claude/mods/$f" >/dev/null
  done
  hc exec --on "$m" -- chmod +x .claude/mods/accounts/signin .claude/mods/accounts/token
  hc exec --on "$m" -i -- python3 - <agent-plugin/claude/add-mods.py
  # The accounts mod's table of aliases and emails, readable by its owner only.
  table="$HOME/.config/claude-accounts/accounts.json"
  if [ -f "$table" ]; then
    hc exec --on "$m" -i -- sh -c 'umask 077; d=$HOME/.config/claude-accounts
      mkdir -p "$d" && cat >"$d/accounts.json" && chmod 600 "$d/accounts.json"' <"$table"
  fi
  # Yours (artifact-site) skill and personal connection token, readable by its owner only.
  if [ -d "$HOME/.agents/skills/artifact-site" ]; then
    tar -C "$HOME/.agents/skills" -cf - artifact-site | hc exec --on "$m" -i -- sh -c '
      mkdir -p "$HOME/.agents/skills" "$HOME/.claude/skills" &&
      rm -rf "$HOME/.agents/skills/artifact-site" &&
      tar -C "$HOME/.agents/skills" -xf - &&
      ln -sfn "../../.agents/skills/artifact-site" "$HOME/.claude/skills/artifact-site" &&
      if [ -d "$HOME/.codex" ]; then mkdir -p "$HOME/.codex/skills" && ln -sfn "../../.agents/skills/artifact-site" "$HOME/.codex/skills/artifact-site"; fi'
  fi
  # Remove retired artifact-diagramming if an earlier run placed it there; diagram-design replaces it.
  hc exec --on "$m" -- rm -rf .agents/skills/artifact-diagramming .claude/skills/artifact-diagramming .gemini/config/skills/artifact-diagramming
  if [ -d "$HOME/.agents/skills/diagram-design" ]; then
    tar -C "$HOME/.agents/skills" -cf - diagram-design | hc exec --on "$m" -i -- sh -c '
      mkdir -p "$HOME/.agents/skills" "$HOME/.claude/skills" &&
      rm -rf "$HOME/.agents/skills/diagram-design" &&
      tar -C "$HOME/.agents/skills" -xf - &&
      if [ -L "$HOME/.claude/skills/diagram-design" ] || [ ! -e "$HOME/.claude/skills/diagram-design" ]; then
        ln -sfn "../../.agents/skills/diagram-design" "$HOME/.claude/skills/diagram-design"
      fi &&
      if [ -d "$HOME/.gemini/antigravity-cli" ]; then
        mkdir -p "$HOME/.gemini/config/skills" &&
        ln -sfn "$HOME/.agents/skills/diagram-design" "$HOME/.gemini/config/skills/diagram-design"
      fi'
  fi
  # Claude Code's artifact-design skill in its Yours edition (from the private submodule, if it is
  # checked out here): one copy in ~/.agents/skills, a link in ~/.claude/skills, as above.
  bs=agent-plugin/claude/builtin-skills/skills
  if [ -f "$bs/artifact-design/SKILL.md" ]; then
    names=$(cd "$bs" && ls)
    tar -C "$bs" -cf - $names | hc exec --on "$m" -i -- sh -c '
      mkdir -p "$HOME/.agents/skills" "$HOME/.claude/skills" || exit 1
      for s in "$@"; do rm -rf "$HOME/.agents/skills/$s"; done
      tar -C "$HOME/.agents/skills" -xf - || exit 1
      for s in "$@"; do d=$HOME/.claude/skills/$s
        if [ -L "$d" ] || [ ! -e "$d" ]; then ln -sfn "../../.agents/skills/$s" "$d"
        else echo "$d is a folder, so Claude Code keeps that copy" >&2; fi
      done' sh $names
  fi
  if [ -f "$HOME/.config/artifact-site/config.json" ]; then
    tar -C "$HOME/.config" -cf - artifact-site | hc exec --on "$m" -i -- sh -c '
      umask 077; mkdir -p "$HOME/.config" && tar -C "$HOME/.config" -xf - &&
      chmod 700 "$HOME/.config/artifact-site" "$HOME/.config/artifact-site/tokens" 2>/dev/null || true
      chmod 600 "$HOME/.config/artifact-site/config.json" "$HOME/.config/artifact-site/tokens/"* 2>/dev/null || true'
  fi
  echo "$m: agent-note, artifact-site, diagram-design (plus artifact-design where the private submodule is here), the codex function, the hc-workers and hc-find skills, the short command names and /auth are in place. Claude sessions there pick up the hook on their next prompt, Codex ones when they start; new shells and sessions see the rest."
  exit 0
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
chmod +x "$HOME/.local/bin/agent-note" "$HOME/.local/bin/agy-edit-guard" "$HOME/.local/bin/artifact-site-mcp" "$HOME/.local/bin/artifact-md"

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
# built-in one's place. ~/.agents/skills links to the checkout (Codex reads it there, and
# ~/.claude/skills links to that); the Antigravity CLI's global skills are ~/.gemini/config/skills,
# which also gets artifact-site and diagram-design. Built-in artifact-diagramming is retired in
# favor of cathrynlavery/diagram-design (and turned off in ~/.claude/settings.json).
for dead in "$HOME/.agents/skills/artifact-diagramming" "$HOME/.claude/skills/artifact-diagramming" "$HOME/.gemini/config/skills/artifact-diagramming"; do
  if [ -L "$dead" ] || [ -e "$dead" ]; then rm -rf "$dead"; fi
done
agy_skill() { # name, folder
  local d="$HOME/.gemini/config/skills/$1"
  [ "$(readlink "$d" 2>/dev/null)" = "$2" ] && return
  if [ -e "$d" ] || [ -L "$d" ]; then keep "$d"; rm -rf "$d"; fi
  mkdir -p "$HOME/.gemini/config/skills"
  ln -s "$2" "$d"
}
if [ ! -f "$HOME/.agents/skills/diagram-design/SKILL.md" ]; then
  npx_bin=$(PATH="${node24:+$(dirname "$node24"):}/opt/homebrew/bin:/usr/local/bin:$PATH" command -v npx 2>/dev/null || true)
  if [ -n "$npx_bin" ]; then
    PATH="$(dirname "$npx_bin"):/opt/homebrew/bin:/usr/local/bin:$PATH" \
      "$npx_bin" -y skills add cathrynlavery/diagram-design -g -a codex -s diagram-design -y >/dev/null 2>&1 || true
  fi
fi
if [ -d "$HOME/.agents/skills/diagram-design" ]; then
  link_skill diagram-design
  if [ -d "$HOME/.gemini/antigravity-cli" ]; then
    agy_skill diagram-design "$HOME/.agents/skills/diagram-design"
  fi
fi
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
    if [ -d "$HOME/.gemini/antigravity-cli" ]; then agy_skill "$s" "$bs/$s"; fi
  done
fi
if [ -d "$HOME/.agents/skills/artifact-site" ] && [ -d "$HOME/.gemini/antigravity-cli" ]; then
  agy_skill artifact-site "$HOME/.agents/skills/artifact-site"
fi

# Claude Code: run agent-note on UserPromptSubmit, Stop, SessionStart, PreCompact and
# PermissionRequest (added once, never twice). Codex: the same hook, trusted (only where Codex has run, ~/.codex).
# Antigravity CLI: the same hook, and agent-note as its title command (only where agy has run).
# All three share one Yours (artifact-site) MCP and rules configuration.
python3 agent-plugin/claude/add-agent-note.py
python3 agent-plugin/codex/add-agent-note.py
python3 agent-plugin/antigravity/add-agent-note.py
python3 agent-plugin/antigravity/add-edit-guard.py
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

rc=$(raycast_script)
mkdir -p "$(dirname "$rc")"
[ -e "$rc" ] && ! cmp -s raycast/herdr-waiting.sh "$rc" && keep "$rc"
cp raycast/herdr-waiting.sh "$rc"
chmod +x "$rc"

herdr-app do layout.switch --name my-main >/dev/null 2>&1 || true

[ -d "$backup" ] && echo "Replaced files were saved in $backup"
cat <<EOF
Done. Herdr picks the changes up live (in Herdr, ⌘⇧L switches layouts if my-main isn't shown).
Two steps only you can do, once per Mac:
  1. Raycast → Settings → Extensions: if "Go to Waiting Agent" isn't listed, press + →
     Add Script Directory → $(dirname "$rc"). Then record ⌘G as its hotkey.
  2. System Settings → Privacy & Security → Accessibility: allow Raycast
     (so ⌘G still does find-next in VS Code).
EOF
