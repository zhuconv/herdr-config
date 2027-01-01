// my-tabs, my-pane (the same file in both: a mod can't import from another): an agent's screen as
// text, without the words the agent puts in its empty box itself. Claude suggests what you could
// say next ("yes, run it") or gives an example (Try "…"), agy names the mode it was just put in,
// Codex invites you to ask. They go as you type, come back once the box is empty, and are no draft.
// Claude's can be anything, and a narrow pane cuts agy's and Codex's short, so only their style
// tells them from typed words: faint in Claude and Codex, dark gray in agy. hc's text has no
// styles, so this reads the screen as its agent drew it, as the phone hub does (hub/box.js).

// For python3 -c, argv the terminal: its screen, escape sequences and all, the first paint of hc's
// attach stream. It only watches (`observe`: it types nothing, leaves the size alone and marks
// nothing seen). Attaching takes a framed connection (herdr-core's schema/README.md): a channel, a
// kind (0 data, 1 credit, 2 close) and a length, then the bytes. Some 60 ms.
export const PAINT = String.raw`import atexit, json, os, shutil, signal, struct, subprocess, sys
signal.signal(signal.SIGALRM, lambda *_: sys.exit("hc: no paint in time"))
signal.alarm(8)
hc = shutil.which("hc") or os.path.expanduser("~/.local/bin/hc")
p = subprocess.Popen([hc, "connect"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
atexit.register(p.kill)

def put(data):
    p.stdin.write(data)
    p.stdin.flush()

def frame(channel, kind, body):
    put(struct.pack("<IBI", channel, kind, len(body)) + body)

def call(n, method, params):
    return json.dumps({"jsonrpc": "2.0", "id": n, "method": method, "params": params}).encode()

def answer(line):
    r = json.loads(line or b"{}")
    if "result" not in r:
        sys.exit("hc: " + str((r.get("error") or {}).get("message") or "no answer"))
    return r["result"]

put(call(0, "hello", {"framed": True}) + b"\n")
answer(p.stdout.readline())
frame(0, 0, call(1, "terminal.attach", {"terminal": sys.argv[1], "observe": True, "cols": 80, "rows": 24}))
stream, paint, end = None, b"", -1
while end < 0:
    head = p.stdout.read(9)
    if len(head) < 9:
        sys.exit("hc: it hung up")
    channel, kind, size = struct.unpack("<IBI", head)
    body = p.stdout.read(size)
    if channel == 0:
        stream = answer(body)["channel"]
    elif channel == stream and kind == 2:
        sys.exit("hc: the terminal has ended")
    elif channel == stream and kind == 0:
        frame(stream, 1, struct.pack("<I", size))
        paint += body
        end = paint.find(b"\x1b[?9001")  # its end: whether the program wants Windows' key events
sys.stdout.buffer.write(paint[:end])
`;

/** An escape sequence: CSI (its parameters and final byte caught), a string (OSC, DCS…), or a short one. */
const ESCAPE = /\x1b(?:\[([0-?]*)[ -/]*([@-~])|[P\]X^_][^\x07\x1b]*(?:\x07|\x1b\\)|[ -/]*[0-~])/g;

/** The style after these SGR parameters: whether words are faint, and whether they're dark gray. */
function restyle({ faint, gray }, params) {
  const p = params.split(";");
  for (let i = 0; i < p.length; i++) {
    const n = Number(p[i]); // "4:3", a kind of underline, is no number and changes neither
    if (n === 0) faint = gray = false;
    else if (n === 2) faint = true;
    else if (n === 22) faint = false;
    else if (n === 38 || n === 48 || n === 58) {
      if (n === 38) gray = p[i + 1] === "5" && p[i + 2] === "8";
      i += p[i + 1] === "2" ? 4 : 2; // a colour's own numbers: 38;2;r;g;b or 38;5;n
    } else if ((n >= 30 && n <= 39) || (n >= 90 && n <= 97)) gray = n === 90;
  }
  return { faint, gray };
}

/** A paint's lines: their text, and the style of each of its characters (f faint, g dark gray). */
function drawn(paint) {
  let text = "", looks = "", style = { faint: false, gray: false }, from = 0;
  const put = (s) => {
    const t = s.replace(/[\0-\x09\x0b-\x1f]/g, "");
    text += t;
    looks += (style.faint ? "f" : style.gray ? "g" : " ").repeat(t.length);
  };
  for (const m of paint.matchAll(ESCAPE)) {
    put(paint.slice(from, m.index));
    from = m.index + m[0].length;
    if (m[2] === "m" && !/[<=>?]/.test(m[1])) style = restyle(style, m[1]);
  }
  put(paint.slice(from));
  let at = 0;
  return text.split("\n").map((line) => {
    const look = looks.slice(at, at + line.length);
    at += line.length + 1;
    return { line, look };
  });
}

/** The screen this paint shows, without its agent's own words. A box's borders, agy's strip and
 *  list footers under it, and Claude's or agy's mark stay however they are drawn (Claude's is
 *  faint while it works). */
export function typedOnly(paint) {
  const s = String(paint ?? "");
  // A full-screen program's paint starts with the screen it hides.
  return drawn(s.slice(s.lastIndexOf("\x1b[?1049h") + 1)).map(({ line, look }) => {
    if (/^\s*(?:─{4,}.*─\s*$|●\s+\[\d\d:\d\d:\d\d\]|Rewind Conversation\b|Keyboard: .*\bNavigate\b)/.test(line)) return line;
    const mark = line.match(/^\s*[❯>]/)?.[0] ?? "";
    const own = mark.endsWith(">") ? /[fg]/ : /f/; // agy's mark
    return mark + line.slice(mark.length).split("").filter((_, i) => !own.test(look[mark.length + i])).join("");
  }).join("\n");
}
