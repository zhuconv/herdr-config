# herdr-config

English | [中文](README.zh-CN.md)

**My [Herdr](https://herdr.dev) desktop workspace for running Claude Code, Codex, and Antigravity (`agy`) side by side across Macs, Linux servers, and Slurm clusters.**

Projects span machines and directories. The top bar shows one project at a time, grouped by folder, while keyboard shortcuts, cross-agent hooks, and shared skills tie every local and remote session together. One command installs everything on a Mac or remote host; one command saves changes back.

![Herdr with this setup: the Projects panel on the left, the current project's tabs grouped by directory along the top, the Agents list at the bottom left](docs/herdr-demo.png)

> **Try the interactive mock in your browser:** [zhuconv.github.io/herdr-config](https://zhuconv.github.io/herdr-config/) — drag tabs onto each other to split, click a project's **+**, or right-click tabs and panes.

---

## Agent Support at a Glance

| Capability | Claude Code (`cc`) | Codex | Antigravity (`agy`) | Pi | oh-my-pi (`omp`) |
|---|:---:|:---:|:---:|:---:|:---:|
| Live session title in tabs, pane headers & Agents list | ✅ (auto-named via Haiku) | ✅ (workspace suffix stripped) | ✅ (via `agy-title` hook) | ✅ (auto-named via Haiku; `π` and folder stripped) | ✅ (auto-named via Haiku in place of its own title; `π`, state and card stripped) |
| Rename tab → renames the underlying conversation | ✅ | Tab label | ✅ | ✅ (`/name`) | ✅ (`/rename`) |
| `⌃Tab` switcher cards with last prompt & reply | ✅ | ✅ (+ pending approval ask) | ✅ | ✅ (`agent-note` extension) | ✅ (`agent-note` extension) |
| Ring / toast on finish or input needed + `⌘G` jump | ✅ (incl. `claude attach`) | ✅ | ✅ | ✅ (its own status reports) | ✅ (its own status reports) |
| `⌘⇧T` reopens closed tabs & resumes exited sessions | ✅ (`--resume`) | Tab reopen | ✅ (`--conversation`) | ✅ (`--session`) | ✅ (`--resume`) |
| Fork a session from its pane header | ✅ | ✅ | ✅ | ✅ (`--fork`) | ✅ (`--fork`) |
| Remote fleet hooks via `./install.sh --remote` | ✅ | ✅ (`--no-daemon` + auto-trust) | ✅ | ✅ (where Pi runs) | ✅ (where omp runs) |
| Unified Artifact workspace (self-hosted [Yours / `artifact-site`](https://github.com/lexmount/artifact-site)) | ✅ (all `/auth` accounts) | ✅ | ✅ | ✅ | ✅ |
| Status line: model · context used · folder & git · effort · plan usage | ✅ (`statusline.sh`, weekly limit) | ✅ (built-in items, Catppuccin Mocha theme) | ✅ (`statusline.sh`, weekly limit) | Its own footer | Its own status line |

---

## What It Does

### 1. Projects, Tabs & Window Layout

| Feature | What it gives you |
|---|---|
| **Cross-machine Projects panel** | Group *machine · directory* pairs into projects (subdirectories inherit their parent; unfiled paths go to *Unsorted*). Click a project to fold it, click a folder pill to list conversations, or drag pills between projects. Drag a project up or down to reorder: its row lifts and the others make room. |
| **Focused project tab bar** | Shows only the active project's tabs across every space and machine, grouped by directory (marked with a color dot and underline when a folder has 2+ tabs) and numbered for `⌘1–⌘9`. |
| **Drag-to-split panes** | Drop one tab onto another for a side-by-side split (hold `⌥` to stack vertically), or onto an edge to reorder. Drag a name out, right-click, or use the pane header button to unsplit. |
| **New directory on any machine** | Click **+** on a project row (or right-click → *New directory…*) to pick a machine and path with live remote Tab-completion, create the folder, register it, and start an agent there. |
| **ActivityWatch time tracking** | Sets Herdr's OS window title to `Herdr — <project> · <conversation> · <program>` so a single regex rule per project (`^Herdr — paper( ·\|$)` ) tracks active time accurately. |

### 2. Multi-Agent Session UX (`cc` · `Codex` · `agy` · Pi · `omp`)

| Feature | What it gives you |
|---|---|
| **One name per agent** | Pane headers, tabs, Agents list, `⌃Tab`, and notifications all use the session's real name. Double-click a single-agent Claude, `agy`, Pi or `omp` tab to rename the session itself; new Claude, Codex, `agy`, Pi and `omp` sessions get 2–5 lowercase hyphenated English words (Claude's, Pi's and `omp`'s from their first message, Codex's and `agy`'s from the agent's own auto-title: Haiku shortens or translates the titles that need it, mostly to two or three words). |
| **`⌃Tab` context cards** | Switches across panes in MRU order—including background sessions, shells, and the other half of a split—showing each agent's latest prompt and reply (plus what an awaiting Codex wants to run). |
| **`⌘G` jump with border halo** | Jumps from any macOS app (via Raycast) to the agent that most recently rang. A color-matched glow spreads around the target pane's outer border and fades so you spot it immediately inside a split tab. |
| **Quiet agents (Bg)** | The bell on an Agents list row moves that agent into a *Bg* group at the bottom. Its status keeps updating there, but its finish makes no sound, no toast and no phone notification, and `⌘G` passes it by. When it needs you, it rings as usual and moves up to *Needs you*. |
| **Pinned order** | Drag a pinned agent up or down in the Agents list to reorder *Pinned*, the same way as projects. The order then holds still whatever their states, the same on every Herdr client, and a new pin joins at the bottom. |
| **Resume exited agents (`⌘⇧T`)** | Exiting a standalone agent (`Ctrl+C`, `/exit`, crash) closes its pane cleanly; `⌘⇧T` resumes the conversation in place (`claude --resume`, `agy --conversation`, `pi --session`, `omp --resume`) or jumps to it if already running elsewhere. A pane closed with `⌘W` also returns to its old place and size in the splits, and a closed split tab returns with its splits. |
| **One-click Fork (local & Slurm)** | Hover a Claude pane header and click **Fork right** or **Fork below** (`--resume <id> --fork-session`) to branch `<name> (fork)` on that side—including `claude attach` sessions and sessions running on Slurm compute nodes over `ssh`/`idev`. Codex, `agy`, Pi (`--fork`, then `/name`) and `omp` (`--fork`, then `/rename`) fork the same way. |
| **Explain a selection** | Drag over a passage in a Claude Code pane and right-click: **Explain in codex** or **Explain in agy** (or **in pi** / **in omp**, where installed) starts that agent as the Claude's worker and opens a peek at it, with `Read <machine>/<terminal> session, named <name>. explain "<the passage>"` as its first message. It has no tab (*keep* makes it one), runs where that Claude runs, nests under it in the Agents list, where a click peeks at it again, ends when you quit it or that Claude ends, and its session is called `explain-<name>`. |
| **Background jobs & silent compactions** | `claude attach` sessions report live *working / needs you / done* states on Mac and remote servers. Idle and `/compact` compactions clear transient status so Herdr never fires false "done" alerts. |
| **Matching status lines** | Claude Code and `agy` show the same line under the prompt: the model (Claude's in its clay orange, `agy`'s in blue), how full the context is, the folder and its git branch (`*` when it has changes), how long the session has run, the effort, and the plan's weekly usage with its reset time (for `agy`, that of the running model's group: Gemini, or Claude and GPT). A ⚡ before the folder means permissions are skipped. Codex shows its own built-in items in the same order, in color, with the Catppuccin Mocha theme. |

### 3. Multi-Machine Workers & Fleet Control (`hc`)

| Feature | What it gives you |
|---|---|
| **Remote workers (`hc-workers`)** | Any Claude, Codex, `agy`, Pi or `omp` manager can spawn and steer workers of any of them across your machines via `hc run`, handle prompts, and receive structured reports; workers nest under their manager in the Agents list. |
| **Keep as tab, Peek & Send back** | Promote any worker from the Agents list (or Peek bar) into a full tab right next to its manager on the worker's own machine. Closing that tab (`⌘W`) or clicking *Send back* parks it under its manager again without stopping it. |
| **Safe manager close** | Closing a pane, tab, or space whose terminal spawned running `hc` children prompts first—highlighting in red which workers *Close* vs *End all* will terminate (with a grace window so `⌘⇧T` still recovers everything). |
| **Typort on every machine (`typort-link`)** | ⌘-click a file path in any terminal, on the Mac or on a server, and it opens in [Typort](https://github.com/zhuconv/Typort) Desktop on the Mac (Markdown as WYSIWYG, code in Monaco, HTML with a preview); edits save back to the file. Editors' file links that agents print (`vscode://file/…`, `cursor://…`) open there too, and typing `typort <file>` does the same. The click starts `typort` in an `hc` terminal of its own on that machine, which goes when the file's tab closes. `typort-link`, a launchd agent, keeps Typort's port open from every machine `hc` reaches over ssh, on a connection of its own: a machine added to `hc` gets it within 15 s, the port is asked for again until it binds, a dead tunnel still holding it there is ended, and Typort Desktop's token is kept in `~/.typort/token` there (`0600`). Folders and binary files go on to Herdr's own handling. `typort-link status` shows each machine's link and the last ⌘-clicks. |
| **Cross-machine session lookup (`hc-find`)** | Ask an agent to find any Claude, Codex, `agy`, Pi or `omp` session by tab name, session title, `hc` address, or ID prefix across every reachable machine and read its live screen or recent transcript turns. |

### 4. Accounts, Shared Artifacts & Safety Tooling

| Feature | What it gives you |
|---|---|
| **Per-session Claude account rotation** | `/auth <alias>` switches only the current Claude session (and its subagents) via `cswap`. From Claude Code ~2.1.347 a mod can no longer change a running session's model requests, so there `/auth` reopens the session instead: in its hc terminal, `reopen` closes it and runs `cswap run <slot> --share-history -- --resume <id>`, which opens the conversation again signed in as that account; what Claude Code asks there (trust the folder, "Copy to … and continue", Continue) is left to you. Outside hc, `/auth` prints the command. Herdr finds a session moved this way like any other: **Fork**, `⌘⇧T` and *Copy link* work on it, as do the phone's Fork and Restore, and a copy or a reopened session runs as the same account. So does one that comes back after a reboot or a crash. The mod finds out by itself, at the end of the first turn on each build, which builds can't switch in place. `/auth-all <alias>` switches the whole machine; `~/.claude/mods/accounts/signin` signs in missing/expired slots sequentially. Account aliases live in `~/.config/claude-accounts/accounts.json` (outside git). |
| **Unified Artifacts (`Yours` / `artifact-site`) & `diagram-design`** | Claude (across all `/auth` accounts), Codex, `agy`, Pi and `omp` share one [Yours (`artifact-site`)](https://github.com/lexmount/artifact-site) workspace, our own self-hosted deployment of that project, via `~/.config/artifact-site` (outside git: its address and token live there, and `--remote` syncs them at `0600`), with Claude's built-in `claude.ai` `Artifact` tool disabled so `/auth` switches never break write access. Each agent publishes the way that built-in tool does: finished work meant for others, and anything made to be looked at or used, goes out unasked as a private page with its link (the rule follows the built-in tool's policy, in our own words). Diagrams across all three agents use [`cathrynlavery/diagram-design`](https://github.com/cathrynlavery/diagram-design) (installed via `npx skills` into `~/.agents/skills/diagram-design` and linked for Claude and `agy`, replacing Claude Code's built-in `artifact-diagramming`); Claude Code's `artifact-design` skill comes in a Yours edition under the same name for all three agents, while `artifact-capabilities` and `artifact-diagramming` are turned off via `skillOverrides`. `artifact-md` renders Markdown (GFM, callouts, Mermaid, KaTeX, code highlight) to standalone HTML and updates `/s/<slug>` links in place. |
| **Claude command short names** | `/ren` (`/rename`), `/u` (`/usage`), `/m` (`/model`), and `/st` (`/status`) expand inline on Space or execute directly on Enter. |
| **Antigravity (`agy`) edit guard** | A `PreToolUse` hook (`agy-edit-guard`) gives `agy` Claude Code's `str_replace` safety: `edit_file` `Target` must match uniquely once (blocking silent replace-all), and `write_file` cannot overwrite existing non-empty files outside scratch space (`/tmp`, `$TMPDIR`, agy's brain folder, `~/.cache/workers`). Its allow rules (`add-permissions.py`) let `hc` (a worker's report, `hc send … "$(cat <file>)"`, included), Yours (`artifact-site`, `artifact-md`, the artifact-site MCP tools) and the hc-find and diagram-design scripts run without asking; changing a work's access or deleting one still asks. |
| **Pre/post Herdr update check** | Whenever Herdr stages an update, the tab bar runs `herdr-update-check` automatically and posts whether it is safe to restart (checking internal mod APIs, layout schemas, and custom `herdr-core` builds), then verifies every mod loaded after restart. |

---

## Keyboard Shortcuts

| Keys | Action |
|---|---|
| `⌥1–⌥9` | Switch to the *N*th project's tabs (hold `⌥` to reveal numbers) |
| `⌘1–⌘8`, `⌘9` | Jump to the *N*th tab in the bar (`⌘9` = last tab) |
| `⌃Tab`, `⌃⇧Tab` | Cycle panes in MRU order with prompt/reply preview cards |
| `⌘G` | Jump to the last agent that rang (works system-wide with Raycast) |
| `⌘`-click a file path | Open it in Typort Desktop, from a terminal on the Mac or on any server |
| `⌘W` / `⌘⇧T` (`⌘⇧W`) | Close pane → tab → space / Reopen closed item where it was & resume exited agent |
| `⌘T` | New tab in the current space |
| `⌘H` `⌘J` `⌘K` `⌘L` | Move focus left / down / up / right across split panes |

> If the active machine is unreachable (e.g. awaiting MFA login), `⌘T` and `⌘W` open a local terminal instead and show the machine's login command in a toast.

---

## Quick Start

### Requirements

- **macOS** with [Herdr](https://herdr.dev) installed and opened at least once
- **Xcode Command Line Tools** (`clang`, for two lightweight macOS input/modifier helpers)
- **Python 3** + whichever coding agents you use: [Claude Code](https://claude.com/claude-code), [Codex](https://github.com/openai/codex), and/or Antigravity (`agy`)
- **jq**, for the Claude Code and `agy` status lines (macOS 15 and later include it)
- *Optional:* **Node.js** (Node 24+ for local `@artifact-site/cli`—Python fallback works without it; [`cathrynlavery/diagram-design`](https://github.com/cathrynlavery/diagram-design) comes from [`zhuconv/viberesearch`](https://github.com/zhuconv/viberesearch)'s skill bootstrap, not from here), `cswap` (`uv tool install claude-swap`, for `/auth`), [Raycast](https://www.raycast.com) (for global `⌘G`), and [Typort](https://github.com/zhuconv/Typort) Desktop (for `⌘`-click on files)

### 1. Install on a Mac

```sh
git clone https://github.com/zhuconv/herdr-config.git ~/herdr-config
~/herdr-config/install.sh
```

Existing files are backed up to `~/.config/herdr-app.backup-<timestamp>/` before replacement, and `./install.sh` is idempotent. Finish two one-time macOS steps afterward:

1. **Raycast → Settings → Extensions:** press **+ → Add Script Directory** pointing to `~/raycast-scripts`, then bind `⌘G` to *Go to Waiting Agent*.
2. **System Settings → Privacy & Security → Accessibility:** allow **Raycast** (so `⌘G` still forwards *Find Next* inside VS Code).

### 2. Provision a Remote Machine (`hc`)

Install the cross-agent `agent-note` hooks (`cc`, Codex `--no-daemon` + hook trust, `agy`, and the Pi / `omp` extension where they run), the Antigravity CLI itself where it's missing (it asks to sign in at its first start), shared skills (`hc-workers`, `hc-find`, `artifact-site`), the skills this Mac has (`zhuconv/viberesearch`'s bootstrap, `diagram-design` included, plus `zenius`'s skill; where the bootstrap can't run, without Node 24 or under a login node's thread cap, this Mac's copies), Claude mods (`short-names`, `/auth`), the three agents' status lines (and Codex's theme), Typort's agent (this Mac's `typort`, where Node 18+ is), Yours' `artifact-site` CLI (this Mac's version, where Node 24 with npm is; elsewhere agents publish through `artifact-md` and the MCP's Python relay), private `~/.config/claude-accounts` + `~/.config/artifact-site` credentials (`0600`), and the Warp-style shell layer (`herdr-shell/`, with starship, Atuin and the zsh plugins) onto any `hc` host, then check it against this Mac:

```sh
./install.sh --remote <machine>      # <machine> from `hc machine ls` (requires python3 on remote; zsh 5.8+ for the shell layer)
./install.sh --remote --all          # every connected machine, after refreshing this Mac's skills: run it after a skill or config update
```

On Slurm clusters where agents run on compute nodes, the hook forwards pane metadata (`note.session`, `note.cwd`, `note.host`) back to the login node over SSH (`$HC_VIA` or `$SLURM_SUBMIT_HOST`), enabling one-click **Fork** directly onto the right compute node.

To send only a shell-layer edit out, run the layer's own installer, which `--remote` calls:

```sh
~/.config/herdr-shell/install-server <machine>...
```

### 3. Save & Sync Config Edits

```sh
# On the Mac where you modified Herdr mods, layouts, or scripts:
./save.sh                  # syncs live files into repo, commits, and pushes

# On your other Macs:
git pull && ./install.sh
```

### 4. Check Herdr Updates Manually

`my-tabs` runs this automatically whenever Herdr downloads an update, or run it by hand:

```sh
herdr-update-check                 # check pending Herdr release before Restart
herdr-update-check --after         # verify mods & remote cores after Restart
herdr-update-check --show before   # inspect last pre-restart (or `after`) report
herdr-update-check --from 0.1.16 --to 0.1.17
```

---

## Repository Structure (`What's Inside`)

### Herdr Desktop Mods & Layout (`herdr-app/`)

| Path | Role |
|---|---|
| `herdr-app/keys.json`, `settings.json`, `programs.json`, `themes/` | Keybindings, font/zoom/theme (`option_as_alt: "on"` so `⌥1–⌥9` works under CJK IMEs), and custom program icons. |
| `herdr-app/fonts/` | Hack 3.003, the terminal font `settings.json` names (MIT and Bitstream Vera licenses, `Hack-LICENSE.md`). Neither macOS nor Herdr ships it; without it Herdr falls back to JetBrains Mono. |
| `herdr-app/layouts/my-main.json` | Layout *my-main*: soft blue-gray focus border, compact sidebar (`my-chrome` → `my-projects` → `my-agents`), custom headers, and menus. |
| `herdr-app/mods/my-projects/` | Cross-machine Projects panel, `optwatch.c` (`⌥` badge helper), `title.js` (ActivityWatch window titles), and `sortable.js` (drag-to-reorder, shared with *Pinned*). |
| `herdr-app/mods/my-tabs/` | Project-scoped tab bar, drag-to-split (`layoutdoc.js`), tab-to-session rename (`rename.js`), reopen in place & exited-agent resume (`reopen.js`), safe manager close (`ask.js`, `workers.js`), Explain in codex / agy (`explain.js`), `⌘G` target layout (`waiting.js`, `glow.js`), background job watcher (`jobs.js`), and automatic update checks (`updatecheck.js`). |
| `herdr-app/mods/my-agents/`, `my-peek/` | Agents list (`agent · space`, worker nesting, machine badges, inline *Keep as tab*, the quiet *Bg* group, drag-ordered *Pinned*) and remote-aware worker Peek bar. |
| `herdr-app/mods/my-pane/`, `my-menu/` | Pane headers with hover **Fork right** / **Fork below** (local & Slurm compute nodes) and **Move to new tab**, plus split/worker context menus, with Explain for the text selected in a Claude pane (`selected.js`). |
| `herdr-app/mods/my-glow/`, `my-toast/`, `my-chrome/` | Outer-border `⌘G` halo overlays, session-named notifications that also play the finish sound (Herdr's own is set to a silent file, so *Bg* agents stay quiet), and minimal top sidebar strip. |
| `herdr-app/mods/my-typort/` | `⌘`-click handler (`link.js`): runs `typort <file>` on the clicked terminal's machine through `hc` (`open.js`: the script it runs there and the path it gets). |
| `herdr-app/mods/my-files/`, `my-changes/` | Copies of Herdr's Files and Changes panels (Herdr restores its own at every start). One change: in a pane where `hcs` attached a shell on another machine, they show that machine's folder, not this Mac's, and Changes commits there. |
| `herdr-app/mods/my-new-menu/`, `herdr-app/bin/hcs-open` | A copy of Herdr's tab-bar **+** menu, and `hcs` as a command (the `hcs` shell function calls it): a shell on another `hc` machine in a given folder, optionally starting a program there, attached in the pane. In a pane where `hcs` attached a shell on another machine, `⌘T`, `⌘D` / `⌘⇧D`, the menus' *Split* and *New tab*, the **+** menu (Terminal, agents, worktrees), **Fork** and `⌘⇧W` start it, so they open on that machine and folder, as a pane opened there would. |
| `herdr-app/mods/agent-switcher/` | `⌃Tab` / `⌃⇧Tab` MRU popup with last prompt & reply cards. |
| `herdr-app/mods/agent-deck-*` | Overview panel from [zztalker/herdr-agent-deck](https://github.com/zztalker/herdr-agent-deck). |
| `herdr-app/links/` | Links to Claude sessions. *Copy link* on an Overview card copies `herdr-resume://<machine>/<session id>`; a click on one anywhere on this Mac shows that session in Herdr, or opens it again in a new tab, in its folder and as its account. `install-mac` builds `~/Applications/Herdr Links.app`, which macOS gives the links to, and `mods/my-tabs/link.js` does the rest. Delete the app to turn it off. |

### Cross-Agent Hooks, Mods & Skills (`agent-plugin/`)

| Path | Role |
|---|---|
| `agent-plugin/shared/agent-note` | Unified hook & title helper across **Claude Code**, **Codex** (`agent-note codex`), and **Antigravity** (`agent-note antigravity` + `agent-note agy-title`): populates `⌃Tab` cards, gives new sessions their short English names (Claude's through `agent-note claude-name`, a `UserPromptSubmit` hook whose answer is the name; a Codex or `agy` started with the label `note.name` gets that one), tracks `claude attach` background states, labels compute-node hosts for Fork, and silences idle compactions. |
| `agent-plugin/shared/artifact-site-mcp`, `artifact-md`, `add-artifact-site.py` | Shared integration with the self-hosted [Yours (`artifact-site`)](https://github.com/lexmount/artifact-site) across Claude, Codex, and `agy` (no built-in address: each machine reads it from `~/.config/artifact-site/config.json`, and nothing falls back to a hosted service): stdio MCP launcher (native Node 24 CLI with zero-dependency Python 3.9+ HTTP fallback for remote servers), Markdown/Mermaid/KaTeX single-page HTML publisher (`artifact-md`), and idempotent 3-agent config installer (MCP, the publishing & `diagram-design` routing rule in each agent's global rules, Claude's `Artifact` tool off, and `artifact-capabilities` + `artifact-diagramming` hidden). |
| `agent-plugin/shared/hcme` | Prints the `hc` address of the terminal it runs in (e.g. `mba/t5c`). It's a command in `~/.local/bin` rather than a shell function, so an agent's `!` and shell tool find it too, on every machine `install.sh` sets up. |
| `agent-plugin/shared/skills/hc-workers/`, `hc-find/` | Multi-machine worker orchestration (`hc-workers`, incl. Slurm `vista.md`) and cross-machine session/transcript search (`hc-find`), installed into `~/.agents/skills/` and linked for Claude Code (Codex and `agy` read `~/.agents/skills/` themselves, so they need no links). |
| `agent-plugin/claude/` | Claude Code `short-names` mod (slash aliases), `accounts` mod (`/auth`, `/auth-all`, `signin`, `#acct=` link tags), its status line (`statusline.sh`; when Claude Code passes no usage, it asks Anthropic's usage endpoint at most once a minute), and `settings.json` installers (the status line's keeps one you set yourself). `builtin-skills/` is a private submodule: the Yours edition of Claude Code's `artifact-design` skill, adapted from the copy [Piebald-AI/claude-code-system-prompts](https://github.com/Piebald-AI/claude-code-system-prompts) extracts and kept private because the text is Anthropic's; `install.sh` links it for all three agents where it is checked out, and without it Claude Code keeps its own. |
| `agent-plugin/codex/` | Shell wrapper (`codex.sh`, runs `--no-daemon` inside Herdr panes), hook installer, and `codex-hooks-trust` auto-truster. `tui.toml` holds its status line items and theme: `add-statusline.py` writes them into `[tui]` in `~/.codex/config.toml` (`install.sh`) and copies them back (`save.sh`), and the rest of that file stays out of the repo. |
| `agent-plugin/antigravity/` | Wires `agent-note` hooks, the `PreToolUse` edit guard (`edit-guard.py` / `add-edit-guard.py`), allow and ask rules for the tools our skills use (`add-permissions.py`), dynamic conversation terminal titles, and its status line (`statusline.sh`, set by `add-statusline.py`) into `~/.gemini` for `agy`. |
| `agent-plugin/pi/` | One extension for Pi and `omp` (`agent-note.js`, in `~/.local/share/agent-note`): it runs `agent-note pi` at a session's start, each prompt and each finished run, for the `⌃Tab` cards, Fork, `⌘⇧T` and the session's short name. `add-agent-note.py` links it into `~/.pi/agent/extensions` and `~/.omp/agent/extensions` where each has run, and `omp` into `~/.local/bin` where only the shell's startup file puts it on `PATH`, so `hc` starts it. |

### Shell Layer for Herdr Panes (`herdr-shell/`)

| Path | Role |
|---|---|
| `herdr-shell/` | The Warp-style zsh layer for Herdr terminals on the Mac and every server (bash on a server hands Herdr panes to it): a starship prompt in Warp's colors and icons with the command on the next line, autosuggestions, syntax highlighting, completion, Atuin's Ctrl+R, and `ask.zsh`, which sends a question typed at the prompt to Claude (Mac only). `install.sh` sets it up on a Mac (through `install-mac`: its lines at the end of `~/.zshrc`, and starship, Atuin and the zsh plugins where that Mac has none); `./install.sh --remote <machine>` on a server (through `install-server`). Details in `herdr-shell/README.md`. |

### Install, Sync & Utilities

| Path | Role |
|---|---|
| `install.sh`, `save.sh`, `paths.sh` | Idempotent Mac & `--remote <machine>` / `--remote --all` installer, live-to-repo saver, and synced path manifest. (Runtime Herdr state like `shared.json`, `view.json`, `data/`, and private account/token files stay outside git.) |
| `update-check.py` | `herdr-update-check` static & runtime compatibility verifier for Herdr upgrades. |
| `typort/` | `typort-link` (`~/.local/bin`): Typort Desktop's port on every machine `hc` reaches over ssh, plus its token there; `install-mac` makes it a launchd agent (`dev.herdr.typort-link`). |
| `raycast/` | Global `⌘G` Raycast script + `postkey.c` (passes `⌘G` through to VS Code for *Find Next*). |
| `docs/`, `tests/` | Interactive Preact browser mock ([zhuconv.github.io/herdr-config](https://zhuconv.github.io/herdr-config/)) and automated Node/Python test suites. |

---

## Credits

Project icons from [Lucide](https://lucide.dev) (ISC, `herdr-app/mods/my-projects/icons/LICENSE-lucide.txt`). Overview panel from [herdr-agent-deck](https://github.com/zztalker/herdr-agent-deck) by zztalker; the app that opens its session links follows that project's `resume-link` (link format by Martin Krcho). Browser mock powered by [Preact](https://preactjs.com) (MIT, `docs/LICENSE-preact.txt`).
