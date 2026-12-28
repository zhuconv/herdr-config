# What this repo carries: "repo path|live path" pairs, read by install.sh and save.sh.
# A trailing slash marks a directory, synced whole except the files Herdr writes into
# every mod folder itself (gpui-kit.d.ts, jsconfig.json), and those Claude Code writes into
# its mods' (tsconfig.json, .claude-plugin/types/).
H="$HOME/.config/herdr-app"
ITEMS=(
  "herdr-app/keys.json|$H/keys.json"
  "herdr-app/settings.json|$H/settings.json"
  "herdr-app/programs.json|$H/programs.json"
  "herdr-app/my-icons/|$H/my-icons/"
  # Hack 3.003, the terminal font settings.json names: neither macOS nor Herdr has it (Herdr would
  # fall back to its own JetBrains Mono). Herdr loads the fonts in this folder.
  "herdr-app/fonts/|$H/fonts/"
  "herdr-app/layouts/my-main.json|$H/layouts/my-main.json"
  "herdr-app/themes/warp-dracula.json|$H/themes/warp-dracula.json"
  "herdr-app/mods/my-tabs/|$H/mods/my-tabs/"
  "herdr-app/mods/my-agents/|$H/mods/my-agents/"
  "herdr-app/mods/my-projects/|$H/mods/my-projects/"
  "herdr-app/mods/my-pane/|$H/mods/my-pane/"
  "herdr-app/mods/my-menu/|$H/mods/my-menu/"
  "herdr-app/mods/my-peek/|$H/mods/my-peek/"
  "herdr-app/mods/my-glow/|$H/mods/my-glow/"
  "herdr-app/mods/my-toast/|$H/mods/my-toast/"
  "herdr-app/mods/my-chrome/|$H/mods/my-chrome/"
  "herdr-app/mods/my-typort/|$H/mods/my-typort/"
  "herdr-app/mods/my-files/|$H/mods/my-files/"
  "herdr-app/mods/my-changes/|$H/mods/my-changes/"
  "herdr-app/mods/my-new-menu/|$H/mods/my-new-menu/"
  "herdr-app/mods/agent-switcher/|$H/mods/agent-switcher/"
  "herdr-app/mods/agent-deck-overview/|$H/mods/agent-deck-overview/"
  "herdr-app/mods/agent-deck-labels/|$H/mods/agent-deck-labels/"
  "agent-plugin/shared/agent-note|$HOME/.local/bin/agent-note"
  "agent-plugin/shared/artifact-site-mcp|$HOME/.local/bin/artifact-site-mcp"
  "agent-plugin/shared/artifact-md|$HOME/.local/bin/artifact-md"
  "agent-plugin/shared/hcme|$HOME/.local/bin/hcme"
  "herdr-app/bin/hcs-open|$HOME/.local/bin/hcs-open"
  "herdr-app/links/herdr-link|$HOME/.local/bin/herdr-link"
  "typort/typort-link|$HOME/.local/bin/typort-link"
  "agent-plugin/codex/codex.sh|$HOME/.local/share/agent-note/codex.sh"
  # Pi's and omp's extension: agent-plugin/pi/add-agent-note.py links it into their folders.
  "agent-plugin/pi/agent-note.js|$HOME/.local/share/agent-note/agent-note.js"
  "agent-plugin/codex/codex-hooks-trust|$HOME/.local/bin/codex-hooks-trust"
  "agent-plugin/shared/skills/hc-workers/|$HOME/.agents/skills/hc-workers/"
  "agent-plugin/shared/skills/hc-find/|$HOME/.agents/skills/hc-find/"
  "agent-plugin/claude/mods/short-names/|$HOME/.claude/mods/short-names/"
  "agent-plugin/claude/mods/accounts/|$HOME/.claude/mods/accounts/"
  "agent-plugin/claude/statusline.sh|$HOME/.claude/statusline.sh"
  "agent-plugin/antigravity/statusline.sh|$HOME/.config/antigravity/statusline.sh"
  "agent-plugin/antigravity/edit-guard.py|$HOME/.local/bin/agy-edit-guard"
  "raycast/postkey.c|$HOME/.local/share/postkey/postkey.c"
  # Raycast's global ⌘G. Not in ~/Documents: iCloud offloads files there when the disk runs
  # low, and Raycast then drops the script it can't read, and its ⌘G with it.
  "raycast/herdr-waiting.sh|$HOME/raycast-scripts/herdr-waiting.sh"
  "herdr-shell/|$HOME/.config/herdr-shell/"
)
SKIP=(--exclude gpui-kit.d.ts --exclude jsconfig.json --exclude .DS_Store --exclude __pycache__/
  --exclude /tsconfig.json --exclude /.claude-plugin/types/)
