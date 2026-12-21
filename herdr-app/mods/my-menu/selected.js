// my-menu: the text selected in a pane that shows Claude Code, for the pane menu's Explain items.
//
// Claude Code takes the mouse, so a drag there makes Claude's own selection, which Herdr can't see.
// Claude copies it as the button comes up, on another machine through the terminal, so either way
// it's on this computer's clipboard. That text is what's selected, as long as the pane's screen
// shows it (onScreen): anything copied elsewhere since is neither offered nor shown. A selection of
// Herdr's own (⇧-drag, or a Claude that leaves the mouse alone) is read from the rows it covers
// (selectionText). Pure; main.js reads the clipboard and the rows (terminalRows).

// More isn't a passage to explain, and Linux takes no longer argument than 128 KB.
const MOST = 30000;

// Only letters and digits count: a copy joins the lines the screen wrapped (with a space or without),
// and leaves out padding.
const letters = (s) => s.replace(/[^\p{L}\p{N}]+/gu, "");
const line = (row) => row.cells.map((c) => c.text || " ").join("");

// How much of the start or the end of a selection longer than the screen has to show.
const PART = 80;

// Whether these rows (the pane's screen) show this text: all of it, or one end of a long one, made by
// dragging past the edge.
export function onScreen(text, rows) {
  const want = letters(text.length > MOST ? "" : text), screen = letters(rows.map(line).join(" "));
  if (want.length < 2) return false;
  return screen.includes(want) || (want.length > PART && (screen.includes(want.slice(0, PART)) || screen.includes(want.slice(-PART))));
}

// The text of a selection of Herdr's own ({ start, end }, its first and last cell in either order)
// from the rows it covers: a wrapped row runs on into the next.
export function selectionText({ start, end }, rows) {
  const [a, b] = start.row < end.row || (start.row === end.row && start.col <= end.col) ? [start, end] : [end, start];
  const text = rows.map((row, i) => {
    const from = i === 0 ? a.col : 0, to = i === rows.length - 1 ? b.col : Infinity;
    let col = 0, out = "";
    for (const c of row.cells) {
      const width = c.wide ? 2 : 1;
      if (col + width > from && col <= to) out += c.text || " ";
      col += width;
    }
    return row.wrapped ? out : out.trimEnd() + "\n";
  }).join("").trim();
  return text.length > MOST ? "" : text;
}
