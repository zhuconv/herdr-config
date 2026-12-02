// my-typort's pure part (no Herdr imports, so tests/typort-open.test.mjs runs it in node): the
// script ⌘-click runs on the terminal's machine, and the path it gets.

// Run on the terminal's machine: $1 the path as clicked, $2 the terminal's folder. Exits 3 for
// a folder and 4 for a binary file (a NUL byte in its first 8 KB), else runs typort.
// (A template string: no dollar-brace in the script.)
export const OPEN = String.raw`
f=$1
[ -n "$2" ] && cd "$2" 2>/dev/null
case $f in "~") f=$HOME ;; "~/"*) f=$HOME/$(printf '%s\n' "$f" | sed 's|^~/||') ;; /*) ;; *) f=$(pwd)/$f ;; esac
[ -d "$f" ] && exit 3
[ -f "$f" ] || { echo "No such file there: $f" >&2; exit 1; }
n=$(head -c 8192 "$f" | tr -dc '\000' | wc -c)
[ $n -gt 0 ] && exit 4
command -v node >/dev/null 2>&1 || for d in "$HOME"/.nvm/versions/node/*/bin "$HOME/.local/bin" /opt/homebrew/bin /usr/local/bin; do
  [ -x "$d/node" ] && PATH=$d:$PATH
done
t=$(command -v typort 2>/dev/null) || t=$HOME/.typort/bin/typort
[ -x "$t" ] || { echo "typort isn't installed there (herdr-config's install.sh --remote puts it there)" >&2; exit 1; }
if [ -r "$HOME/.typort/token" ]; then
  TYPORT_TOKEN=$(cat "$HOME/.typort/token"); export TYPORT_TOKEN
fi
c="$HOME/Library/Application Support/dev.typort.desktop/config.json"
if [ -z "$TYPORT_TOKEN" ] && [ -r "$c" ]; then
  TYPORT_TOKEN=$(sed -n 's/.*"token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$c"); export TYPORT_TOKEN
fi
exec "$t" open "$f"
`;

// The path to open: Herdr's resolved one (a local path it checked), else the clicked text
// without its :line[:column] / #L… / (line,col) suffix, or a file: URI's path.
export function pathOf(link) {
  if (link.path) return link.path;
  let raw = String(link.raw || "").trim();
  const uri = raw.match(/^file:(?:\/\/[^/]*)?(\/.*)$/i);
  if (uri) {
    try {
      return decodeURIComponent(uri[1]);
    } catch {
      return uri[1];
    }
  }
  if (link.line != null) raw = raw.replace(/(?::\d+(?:[-:]\d+)*|#L\d+(?:-L?\d+)?|\(\d+(?:,\d+)?\))$/, "");
  return raw || null;
}
