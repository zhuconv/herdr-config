// my-typort's pure part (no Herdr imports, so tests/typort-open.test.mjs runs it in node): the
// scripts ⌘-click runs on the terminal's machine, and the path it gets.
// (Template strings: no dollar-brace in the scripts.)

// Typort's token: ~/.typort/token there (typort-link keeps it equal to Typort Desktop's), else,
// on the Mac itself, Typort Desktop's own config.
const TOKEN = String.raw`
k=$HOME/.typort/token
c="$HOME/Library/Application Support/dev.typort.desktop/config.json"
if [ -r "$k" ]; then
  TYPORT_TOKEN=$(cat "$k"); export TYPORT_TOKEN
elif [ -z "$TYPORT_TOKEN" ] && [ -r "$c" ]; then
  TYPORT_TOKEN=$(sed -n 's/.*"token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$c"); export TYPORT_TOKEN
fi
`;

// Runs in a terminal of its own (hc run): $1 node, $2 typort, $3 the file. typort stays in the
// foreground there until the file's tab closes in Typort, and the terminal goes with it.
export const RUN = String.raw`
PATH=$(dirname "$1"):$PATH
` + TOKEN + String.raw`
exec "$2" open -f "$3"
`;

// Run on the terminal's machine through hc exec: $1 the path as clicked, $2 the terminal's
// folder, $3 RUN. Exits 3 for a folder and 4 for a binary file (a NUL byte in its first 8 KB);
// else checks that typort can reach Typort Desktop and starts RUN with hc run. (hc exec ends
// whatever its command started, so typort's own background agent would die with this script.)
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
node=$(command -v node 2>/dev/null) || { echo "No Node there (typort needs Node 18 or newer)" >&2; exit 1; }
t=$(command -v typort 2>/dev/null) || t=$HOME/.typort/bin/typort
[ -x "$t" ] || { echo "typort isn't installed there (herdr-config's install.sh --remote puts it there)" >&2; exit 1; }
` + TOKEN + String.raw`
"$t" doctor >/dev/null 2>&1 || { echo "Typort Desktop isn't reachable from there: is Typort running? typort-link status on the Mac shows each machine's link." >&2; exit 1; }
h=$(command -v hc 2>/dev/null) || h=$HOME/.local/bin/hc
"$h" run --bg --no-parent --rm --no-notify --cwd "$(dirname "$f")" --label "typort=$f" -- /bin/sh -c "$3" typort "$node" "$t" "$f" >/dev/null || { echo "hc couldn't start typort there" >&2; exit 1; }
`;

// Editors' own links, which agent programs print for files: vscode://file/<path>:<line>:<col>.
const EDITOR = /^(?:vscode|vscode-insiders|vscodium|cursor|windsurf|antigravity):\/\/file(\/[^?#]*)/i;

// The path to open: Herdr's resolved one (a local path it checked), else the clicked text
// without its :line[:column] / #L… / (line,col) suffix, a file: URI's path, or an editor link's.
export function pathOf(link) {
  if (link.path) return link.path;
  let raw = String(link.raw || link.url || "").trim();
  const editor = raw.match(EDITOR);
  if (editor) return decode(editor[1].replace(/(?::\d+){1,2}$/, ""));
  if (link.kind === "url") return null;
  const uri = raw.match(/^file:(?:\/\/[^/]*)?(\/.*)$/i);
  if (uri) return decode(uri[1]);
  if (link.line != null) raw = raw.replace(/(?::\d+(?:[-:]\d+)*|#L\d+(?:-L?\d+)?|\(\d+(?:,\d+)?\))$/, "");
  return raw || null;
}

function decode(path) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

// What a terminal shows (the same as my-pane's fork.js shown): its own program, or, through
// `hc attach <address>` (hcs attaches a shell on another machine in the pane it was typed in), the
// attached terminal's. Then its address and the folder its program runs in (Claude's, say), else
// the folder the agent hook noted, else the terminal's. Without a foreground program to go by, a
// live hcs shell under the terminal (label hcs: its hc child) counts as attached. all: Herdr's
// terminals(). { address, cwd, attached }.
export function shown(address, cwd, all) {
  const fg = all.find((t) => t.address === address)?.foreground?.argv;
  const to = fg ? hcAttached(fg)
    : all.filter((t) => t.parent === address && t.labels?.hcs && t.state === "live").map((t) => t.address).pop() ?? null;
  if (!to) return { address, cwd: cwd ?? null, attached: false };
  const it = all.find((t) => t.address === to);
  return { address: to, cwd: it?.foreground?.cwd || it?.labels?.["note.cwd"] || it?.cwd || null, attached: true };
}

// The address `hc attach` was given in a foreground argv; null for any other program.
export function hcAttached(argv) {
  if (!Array.isArray(argv) || !["hc", "herdr-core"].includes(String(argv[0] ?? "").split("/").pop())) return null;
  const i = argv.indexOf("attach");
  const rest = i < 0 ? [] : argv.slice(i + 1).map(String).filter((a) => a && !a.startsWith("-"));
  return rest.length ? rest[rest.length - 1] : null;
}

// A terminal address's machine ("gpu1/t4" → "gpu1"); null for this computer's ("t4").
export function machineOf(address) {
  const a = String(address ?? "");
  return a.includes("/") ? a.slice(0, a.lastIndexOf("/")) : null;
}

// Where a click's text belongs: { machine, cwd, attached }. A terminal on another machine as Herdr
// gives it; one of this Mac's that attaches another (hcs), the attached one's machine and folder.
export function placeOf(source, all) {
  if (source.machine) return { machine: source.machine, cwd: source.cwd || "", attached: false };
  const at = shown(source.terminal, source.cwd, all);
  return { machine: at.attached ? machineOf(at.address) : null, cwd: at.cwd || "", attached: at.attached };
}
