# herdr-shell — Warp-style Herdr panes on every machine

One setup for Herdr panes on the Mac, a5k, 2a5k, 4vita2 and 4vita5 (set up 2026-11-08),
on vista, vista2, vista3 and horizon (TACC, 2026-11-19), and on max (a Mac Studio, 2026-11-29). Every server gets it:
`install-server` (below) sets up a new one. Outside Herdr panes (Warp, Kaku, Terminal.app,
plain SSH) nothing changes.

## What does what

| Piece | Where | Applies to |
|---|---|---|
| Theme `warp-dracula` (Warp's bundled Dracula), Hack 15 px | Mac: `~/.config/herdr-app/settings.json`, `themes/warp-dracula.json`, `fonts/Hack-*.ttf` | every pane, local and remote (the app draws them) |
| ⌘K clear, ⌘Z undo | Mac: `~/.config/herdr-app/keys.json` (`terminal` section) | every pane |
| Shell layer (suggestions, highlighting, completion, keys) | `zshrc.zsh` | zsh in Herdr panes, all machines |
| Prompt: one line in Warp's colors and icons (machine on servers, folder, branch, changes `4 • +19 -6`, env, time, exit code), pieces two spaces apart, and the command on the next line | `starship.toml` (identical everywhere); the line break in `zshrc.zsh` / `bashrc.bash` | all machines |
| Cursor: a pink underline while you edit a command (Herdr's bar is as tall as the row and would touch the line above), the terminal's own while a program runs | `zshrc.zsh` / `bashrc.bash` | all machines |
| Agent status: back at the prompt the shell sends OSC 7501 `state=clear`, so a pane showing it through `hc attach` (hcs) doesn't keep a crashed agent's last status (a spinner for good) | `zshrc.zsh` | zsh in hc terminals, all machines |
| Ctrl+R | atuin, `~/.config/atuin/config.toml` (copy of `atuin.toml`): history kept on each machine only (`~/.atuin/data/`), `auto_sync = false`, never logged in | all machines |

How it loads:
- Mac: `~/.zshrc` sources `zshrc.zsh` when `HC_TERMINAL_ID` is set; p10k everywhere else.
- Servers, in zsh: `zserver.zsh` loads the layer plus what servers need, whichever shell logs in.
  - The machine label is hc's core name, which is the Mac's name for the machine, wherever the
    pane's core runs (its socket `HC_TERMINAL_SOCKET` is on this host); elsewhere, e.g. an idev
    shell on a compute node, the host's own name (c6xx-xxx). A new server needs no entry for it.
  - The codex wrapper (`~/.local/share/agent-note/codex.sh`, `--no-daemon` in hc terminals),
    which `~/.bashrc` and `~/.zshrc` also load. (`hcme` is a command in `~/.local/bin`, from
    herdr-config's install.sh, so every shell finds it, an agent's included.)
  - conda's shell function from its `conda.sh` when zsh lacks it (no Python run); conda leaves
    PS1 alone (`CONDA_CHANGEPS1=false`): the prompt shows the env. `nvm` loads on first use.
- Servers whose login shell is bash: `~/.bashrc` runs as before (PATH, nvm, HF_HOME, tokens),
  then `bashrc.bash` hands an interactive Herdr pane to zsh with `ZDOTDIR=zdot`, so zsh inherits
  all of it. `bash -c` (agent launches, Herdr's checks), non-TTY use and plain SSH stay bash.
  zsh shares `~/.bash_history` with bash. zsh reads no bash files, so `bashrc.bash` passes your
  aliases along (`HERDR_BASH_ALIASES`; they win over the layer's `ll`/`ls`/`grep`).
  The top block of `~/.bashrc` also unsets the macOS-only `LC_CTYPE=UTF-8` that arrives over ssh;
  on a5k the Warp "Auto-Warpify" line is skipped inside Herdr panes, and it now ends with a
  standard terminator (ESC \), so `ssh a5k` typed in a local pane no longer hides the prompt.
  4vita2 has no system zsh: zsh 5.8.1 (the version the other servers have) is built from the
  official source, with ncurses 6.5, into `~/.local/opt/zsh-5.8.1`; `~/.local/bin/zsh` links to it.
- Servers whose login shell is zsh (horizon): the herdr-shell block at the end of `~/.zshrc`
  loads `zserver.zsh` after the rest of the file, as on the Mac. `zsh -c` (Herdr's
  `$SHELL -lic …` agent launches) and non-TTY use skip it, as bash skips `bash -c`. History is
  zsh's own, `~/.zsh_history` (horizon kept none before: no `HISTFILE`).
- TACC (vista, vista2, vista3 on Vista's login1; horizon on its login3), set in `zserver.zsh`:
  - `module`, `ml`, `cdw` and TACC's other functions come from TACC's own zsh files.
  - No git status, changed-file count or line counts in the prompt (the branch stays): on
    Lustre (`/work`, `/scratch`) git status took 0.05–0.8 s per prompt. zsh makes that copy of `starship.toml` in `$XDG_CACHE_HOME/herdr-shell/`.
  - Home is NFS: atuin's SQLite history must not be shared between hosts there, so atuin runs on
    the login node only (Ctrl+R on a compute node is zsh's search), and it adds about 70 ms before
    each command. `export HERDR_ATUIN=0` above the herdr-shell block turns it off.

Remote terminals: open them in that machine's Herdr space (a5k, 2a5k, 4vita2, 4vita5, vista, …).
⌘T / ⌘D there stay on that machine and get this layer, with no login. `ssh <host>` typed in a
local pane is a separate login with the stock shell, plus port-forward warnings: Herdr's own
connection already holds the forwards from `~/.ssh/config`.

## A new server, or a change to these files

On the Mac: `~/.config/herdr-shell/install-server <machine>...` (machines as hc names them).
- It copies this folder's files (the Mac's copy is the one to edit; servers hold copies), the
  plugins (from a5k), atuin's config, the pinned starship and atuin for the server's CPU
  (downloaded there, or sent from the Mac; sha256 checked), imports the shell's history into an
  empty atuin history, and adds the block to `~/.bashrc` or `~/.zshrc`, whichever shell logs in.
  Then it opens a terminal there to check.
- Rerunning only updates: after editing a file here, run it for every server to send it out.
- It backs up what it replaces in `~/.local/share/herdr-warp-setup/backups/<time>/` there.
- The server needs zsh 5.8+; without it, it stops and says so. Linux (x86_64, aarch64) and
  macOS on Apple silicon (max) are supported.

## Keys (same on every machine)

| Key | Does |
|---|---|
| Tab | accept the gray suggestion (your Warp binding); otherwise complete (Tab again: menu) |
| → / End / ⌃E | accept the whole suggestion |
| ⌥→ / ⌃→ | accept the next word of it |
| ↑ / ↓ | history that starts with what you typed |
| ⌃R | atuin search (Enter/Tab put the command on the line, Esc closes) |
| ⌥Enter | new line inside the command; ⌃X ⌃E opens it in `$EDITOR` |
| ⌘⌫ / ⌥⌫ | delete to line start / previous word (stops at `/ . - =`) |
| ⌘K / ⌘Z | clear screen / undo |

## Quick chat (Mac only, since 2026-11-20)

`ask.zsh`, loaded by `~/.zshrc` right after the layer, makes the command line a chat box too: a
line that reads as a question goes to Claude (`herdr-ask`), and the answer prints below it. A
pink ✦ marks such a line while you type. ⌘↩ or ⌃G asks about any line, `\cmd` runs a line as a
command, `ask` shows the conversation and `ask -n` starts a new one. Turn it off by deleting
that line in `~/.zshrc` (backup in `backups/20261120-013602/`). The servers don't load it:
Vista's login nodes must not run Claude.

## Turn off or roll back

- One server pane without it: `HERDR_SHELL=bash bash` (bash login shell) or
  `HERDR_SHELL=plain zsh` (zsh login shell, horizon).
- Mac: delete the `herdr-shell` lines at the end of `~/.zshrc` (p10k comes back in Herdr too).
- Servers: delete the two `herdr-shell` blocks in `~/.bashrc` (servers set up by
  `install-server`, e.g. the Vista accounts, have only the bottom one); on horizon, the block at
  the end of `~/.zshrc`.
- Backups of every file changed, in `~/.local/share/herdr-warp-setup/backups/` on each machine:
  `20261108-152355/` (Mac, a5k, 2a5k) and `20261108-203422/` (4vita2, 4vita5; on the others the
  previous `bashrc.bash`, and on the Mac also the previous README; on a5k also
  `.bashrc.before-warpify-fix`). `20261119-212517/`: the layer's files before aliases, codex,
  hcme and Vista (Mac and the four servers); on vista, its `.bashrc`. Since then, one
  `<time>/` per `install-server` run (vista2's and vista3's `.bashrc`: 2026-11-19 22:03 and 22:04;
  horizon's `.zshrc`: 22:31).
- Installed: Mac `brew uninstall atuin; brew uninstall --cask font-hack`. Hack is also copied to
  `~/.config/herdr-app/fonts/` (Herdr loads fonts there without a restart; delete to fall back).
  Servers: `~/.local/bin/{starship,atuin}` (TACC: the aarch64 builds) and
  `~/.local/share/herdr-shell/zsh` (plugins), plus atuin's history in `~/.atuin/`;
  on 4vita2 also `~/.local/opt/zsh-5.8.1` and the `~/.local/bin/zsh` link.
- `palette.sh` prints the 16 colors and text styles, for checking that a pane renders like the others.

## The prompt's look (2026-11-29)

The text colors and icons of Warp's prompt chips on its Dracula theme, measured from a Warp
screenshot and converted from Display P3 (macOS screenshots are P3; saturated colors shift,
grays don't):

- Path `#c1f0f7` and branch `#a4f9b6` (cyan and green mixed 50/50 with the foreground); counts
  and labels `#a6a7a8`; `+`/`-` the theme's green and red; all bold.
- Pieces two spaces apart (one would run into the changes piece's own spaces), without Warp's
  chip backgrounds. Pills were tried and dropped the same day: Herdr draws their Powerline ends
  (U+E0B4/U+E0B6) as half circles a full cell deep, with no radius setting, which left too much
  room at the ends and between chips.
- Icons come from Herdr's bundled Symbols Nerd Font, so Hack needs no Nerd Font: folder U+F413,
  branch U+E725, file U+F4A5 (the machine name has none).
- Not in Herdr 0.1.18: a blinking cursor, click-to-move on the command line, a bar cursor shorter
  than the row (it grows with Terminal line height); an unfocused pane's cursor is a hollow box.
  Rows are all one height, so a gap before the command could only be a whole blank line: none
  it is (the user, 2026-11-29), with the underline cursor.
- The changes piece runs `git status --porcelain` and `git diff` each prompt in a repo (about
  30 ms in herdr-config); TACC turns them off (above).
- Backups of the earlier prompts, on the Mac: `~/.local/share/herdr-warp-setup/backups/`
  (`20261129-135250-chips/` the square chips, `20261129-144450-plain/` the pills).

## In git: herdr-config (since 2026-11-29)

This folder is `herdr-shell/` in herdr-config (`~/PyProjects/herdr`, github.com/zhuconv/herdr-config),
listed in its `paths.sh`. Edit it here, in `~/.config/herdr-shell`: `./save.sh` in herdr-config copies
it into the repo and pushes, and `./install.sh` on another Mac puts it in `~/.config/herdr-shell`.
It then runs `install-mac` (run it alone to redo it), which adds these lines at the end of
`~/.zshrc`, atuin's config, and what that Mac lacks of starship, atuin (the builds `install-server`
pins, in `~/.local/bin`) and the zsh plugins (from the machine `install-server` takes them from).
If that Mac's `~/.zshrc` loads p10k or another prompt, skip it when `HC_TERMINAL_ID` is set, as the
top of this Mac's `~/.zshrc` does:

```zsh
# >>> herdr-shell: Warp-style layer, Herdr panes only (see ~/.config/herdr-shell) >>>
if [[ -n "$HC_TERMINAL_ID" && -r ~/.config/herdr-shell/zshrc.zsh ]]; then source ~/.config/herdr-shell/zshrc.zsh; fi
if [[ -n "$HC_TERMINAL_ID" && -r ~/.config/herdr-shell/ask.zsh ]]; then source ~/.config/herdr-shell/ask.zsh; fi
# <<< herdr-shell <<<
```

Servers still get the layer from the Mac with `install-server` (above).
