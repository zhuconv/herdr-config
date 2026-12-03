#!/bin/bash
# Yours' own CLI (artifact-site, the npm package @artifact-site/cli) on another machine, for
# install.sh --remote, which runs this there with this Mac's CLI version. It looks for Node 24 with
# npm (nvm's newest first, then the one on PATH), installs that version of the CLI under that Node
# where it's missing or different, and puts a wrapper in ~/.local/bin that runs it on that Node, as
# on this Mac: a machine's default node can be older, and nvm's bin isn't on every shell's PATH.
# It prints the version installed, or "none" where it finds no Node 24 with npm: agents there
# publish through artifact-md and the MCP's Python relay, which need no Node.
set -u
v=${1:?usage: install-artifact-site-cli.sh <version>}
for b in $(ls -d "$HOME"/.nvm/versions/node/v*/bin 2>/dev/null | sort -V -r) ""; do
  n=$(PATH=${b:+$b:}$PATH command -v node 2>/dev/null) || continue
  [ "$("$n" -p 'parseInt(process.versions.node)' 2>/dev/null || echo 0)" -ge 24 ] || continue
  d=$(dirname "$n")
  [ -x "$d/npm" ] || continue
  # The CLI goes where that npm puts global packages, only where this account may write.
  p=$(PATH="$d:$PATH" "$d/npm" prefix -g 2>/dev/null) && [ -w "$p" ] || continue
  if [ "$(PATH="$d:$PATH" "$n" "$p/bin/artifact-site" --version 2>/dev/null)" != "$v" ]; then
    if ! out=$(PATH="$d:$PATH" "$d/npm" install -g "@artifact-site/cli@$v" 2>&1); then
      printf '%s\n' "$out" | tail -5 >&2
      echo "artifact-site: npm install -g @artifact-site/cli@$v failed (above)." >&2
      exit 1
    fi
  fi
  mkdir -p "$HOME/.local/bin"
  printf '#!/bin/sh\nexec "%s" "%s" "$@"\n' "$n" "$p/bin/artifact-site" >"$HOME/.local/bin/artifact-site"
  chmod +x "$HOME/.local/bin/artifact-site"
  "$HOME/.local/bin/artifact-site" --version
  exit
done
echo none
