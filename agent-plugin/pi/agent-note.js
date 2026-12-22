// agent-note for Pi (pi coding agent) and omp (oh-my-pi): Herdr's notes on the hc terminal a session
// runs in, as the agent-note hook leaves them for Claude, Codex and agy. One file for both agents:
// ~/.pi/agent/extensions/agent-note.js and ~/.omp/agent/extensions/agent-note.js link to its copy in
// ~/.local/share/agent-note (herdr-config agent-plugin/pi/add-agent-note.py).
//
// It runs `agent-note pi <event as JSON>` (~/.local/bin/agent-note, pi_note()) when a session starts
// or the agent switches to another, at each prompt, and when a run is over. The hook sets the
// terminal's labels (note.prompt, note.said, note.state, note.session, note.cwd, note.host), which
// Herdr's ⌃Tab cards, Agents list, Fork and ⌘⇧T read. A session nobody named gets a short English
// name from its first message, as a Claude session does: the hook prints it, and this gives it to
// the session (as Pi's /name does; omp's /rename would also ask a model for its card).
// Only in an hc terminal ($HC_TERMINAL_ID) and an interactive session: not omp's subagents, nor a
// -p run. Nothing here holds the agent up: no call is awaited.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const OWN = process.env.HC_TERMINAL_ID;
const AGENT = process.title === "omp" || /(?:^|[\\/])omp(?:\.exe)?$/.test(process.execPath) ? "omp" : "pi";
const LOCAL = join(homedir(), ".local/bin/agent-note");
const NOTE = existsSync(LOCAL) ? LOCAL : "agent-note";
const MAX = 8000; // characters of a prompt or reply handed on (the hook keeps far fewer)

const text = (m) => (typeof m?.content === "string" ? m.content
  : Array.isArray(m?.content) ? m.content.filter((b) => b?.type === "text").map((b) => b.text ?? "").join("\n") : "");
const cut = (s) => String(s ?? "").slice(0, MAX);
const messages = (ctx) => ctx.sessionManager.getBranch().filter((e) => e?.type === "message" && e.message).map((e) => e.message);

export default function agentNote(pi) {
  if (!OWN) return;
  const live = (ctx) => ctx?.hasUI === true && (ctx.mode === undefined || ctx.mode === "tui");
  const sessionOf = (ctx) => {
    try { return ctx.sessionManager.getSessionId() || null; } catch { return null; }
  };
  // Whether someone named the session: every name Pi has; omp's own title doesn't count.
  const named = (ctx) => {
    try {
      return Boolean(pi.getSessionName()) && (AGENT !== "omp" || ctx.sessionManager.getHeader()?.titleSource === "user");
    } catch { return true; }
  };
  // How a prompt or a run's end may name the session (pi_note: named, prompts, first). `adding`: the
  // prompt that isn't in the session yet.
  const naming = (ctx, adding) => {
    if (named(ctx)) return { named: true };
    const users = messages(ctx).filter((m) => m.role === "user");
    return { named: false, prompts: users.length + adding, first: cut(text(users[0])) };
  };
  const note = (ctx, hook, data) => {
    const sid = sessionOf(ctx);
    if (!sid) return;
    const event = { agent: AGENT, hook, session_id: sid, cwd: ctx.cwd ?? ctx.sessionManager.getCwd(), ...data };
    pi.exec(NOTE, ["pi", JSON.stringify(event)], { timeout: 180000 }).then((r) => {
      const name = String(r?.stdout ?? "").trim().split("\n").pop();
      if (r?.code === 0 && name && sessionOf(ctx) === sid && !named(ctx)) return pi.setSessionName(name);
    }).catch(() => {});
  };
  const started = (ctx) => {
    if (!live(ctx)) return;
    const ms = messages(ctx);
    const users = ms.filter((m) => m.role === "user");
    const reply = ms.filter((m) => m.role === "assistant" && text(m).trim()).at(-1);
    note(ctx, "start", users.length ? { source: "resume", prompt: cut(text(users.at(-1))), reply: cut(text(reply)) } : { source: "new" });
  };
  const stopped = (ctx) => {
    if (!live(ctx)) return;
    const last = messages(ctx).filter((m) => m.role === "assistant").at(-1);
    note(ctx, "stop", { reply: cut(text(last) || (last?.errorMessage ? `Error: ${last.errorMessage}` : "")), ...naming(ctx, 0) });
  };

  pi.on("session_start", (event, ctx) => {
    if (event?.reason !== "reload") started(ctx);
  });
  pi.on("before_agent_start", (event, ctx) => {
    if (!live(ctx) || (AGENT === "omp" ? event?.reason !== "prompt" : event?.messageType !== "user")) return;
    note(ctx, "prompt", { prompt: cut(event.prompt), ...naming(ctx, 1) });
  });
  if (AGENT === "omp") {
    // omp: /new, /resume, /fork switch sessions; /branch and a fork in place move within one.
    pi.on("session_switch", (_event, ctx) => started(ctx));
    pi.on("session_branch", (_event, ctx) => started(ctx));
    // A run's last agent_end; one that will go on (willContinue) isn't its end.
    pi.on("agent_end", (event, ctx) => {
      if (!event?.willContinue) stopped(ctx);
    });
  } else {
    pi.on("agent_settled", (_event, ctx) => stopped(ctx));
  }
}
