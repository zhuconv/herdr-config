#!/bin/bash
# The Antigravity CLI (agy) on a machine that hasn't got it, for install.sh --remote, which runs
# this there. Its official installer (https://antigravity.google/cli/install.sh) takes the latest
# version, checks it against its sha512, and ends with `agy install`, which appends
# `export PATH="$HOME/.local/bin:$PATH"` to the shell's rc files. That line comes back out when it
# is the only change and a login shell finds agy without it: appended last, it would put
# ~/.local/bin ahead of what the rc file set up (nvm's node, for one). Then
# ~/.gemini/antigravity-cli is made, so install.sh wires agy up before its first start, which asks
# to sign in. agy updates itself from then on (`agy update` does it at once).
set -u
[ -x "$HOME/.local/bin/agy" ] && exit 0
stamp=$(date +%Y%m%d-%H%M%S)
rcs=".bashrc .zshrc .profile .bash_profile .zprofile .zshenv"
for f in $rcs; do
  if [ -f "$HOME/$f" ]; then cp -p "$HOME/$f" "$HOME/$f.bak-$stamp-agy"; fi
done
out=$(curl -fsSL https://antigravity.google/cli/install.sh | bash 2>&1)
if [ ! -x "$HOME/.local/bin/agy" ]; then
  printf '%s\n' "$out" | tail -5 >&2
  for f in $rcs; do
    if [ -f "$HOME/$f.bak-$stamp-agy" ]; then mv "$HOME/$f.bak-$stamp-agy" "$HOME/$f"; fi
  done
  echo "agy: its installer failed (above)." >&2
  exit 1
fi
taken=""
for f in $rcs; do
  b="$HOME/$f.bak-$stamp-agy"
  [ -f "$b" ] || continue
  if cmp -s "$b" "$HOME/$f"; then rm -f "$b"; continue; fi
  if diff "$b" "$HOME/$f" | grep '^[<>]' | grep -v -x -e '>' -e '> ' -e '> # Added by Antigravity CLI installer' \
    -e "> export PATH=\"$HOME/.local/bin:\$PATH\"" -e '> export PATH="$HOME/.local/bin:$PATH"' | grep -q .; then
    echo "agy: its installer changed ~/$f beyond adding its PATH line, so that stays (before: ~/$f.bak-$stamp-agy)."
    continue
  fi
  mv "$HOME/$f" "$HOME/$f.agy-$stamp" && mv "$b" "$HOME/$f" && taken="$taken $f"
done
if [ -n "$taken" ]; then
  sh_=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)
  [ -n "$sh_" ] || sh_=$(dscl . -read "/Users/$(id -un)" UserShell 2>/dev/null | awk '{print $2}')
  [ -n "$sh_" ] || sh_=${SHELL:-/bin/sh}
  if "$sh_" -lic 'command -v agy' </dev/null 2>/dev/null | grep -q '/agy$'; then
    for f in $taken; do rm -f "$HOME/$f.agy-$stamp"; done
  else
    for f in $taken; do mv "$HOME/$f.agy-$stamp" "$HOME/$f"; done
    echo "agy: nothing else puts ~/.local/bin on PATH here, so the installer's PATH line stays in:$taken."
  fi
fi
mkdir -p "$HOME/.gemini/antigravity-cli"
v=$(printf '%s\n' "$out" | sed -n 's/.*Latest available version: *//p' | head -1)
echo "agy: ${v:-its latest version} installed; its first start asks to sign in."
