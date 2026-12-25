---
name: hc-workers
description: "Start and manage Claude, Codex, agy (Antigravity CLI), Pi or omp (oh-my-pi) workers on the user's machines through hc. Use when the user hands a task to an agent on another machine; asks about, steers or stops a worker; or a worker's report (`<hc from=…>`) or hc note arrives."
---

# Workers

The user talks to a **manager** agent most of the time. The manager starts **workers**, Claude, Codex, agy (Antigravity CLI), Pi or omp (oh-my-pi) sessions on the user's machines, and the user can open any worker in Herdr and steer it directly. That is why workers are interactive hc terminals, not subagents.

Two words used throughout: a worker **reports** to its manager; the manager or the user **steers** a worker.

Which role you have:
- Your task says you are a worker: follow the worker rules in your task (`worker.md` here) and stop reading.
- Otherwise you are the manager, as a Claude, Codex, agy, Pi or omp session alike: read on. For vista, vista2 and vista3, also read `vista.md`.

hc's own manual is `hc --skill`. Where it differs from this skill, this skill wins: it holds the user's rules.

## Manager

### Channels

- **The user → you:** text without a tag.
- **You → a worker** (an address looks like `a5k/t3k`):
  - steer: write the message to a file with a quoted heredoc (`cat > "$f" <<'EOF'` … `EOF`), then `hc send <address> "$(cat "$f")"` (in agy, two calls, as `worker.md` says for reports); it arrives tagged with your address. Never put the message itself inside double quotes: a backtick or `$(…)` in it runs on your machine, and a `"` in it cuts the message apart;
  - a prompt or dialog on its screen: `hc keys <address> <keys>`;
  - stop its turn: `hc interrupt <address>`;
  - its screen: `hc read <address>`, plus `--lines 40` for the history above it.
- **A worker → you:** its reports, tagged `<hc from="a5k/t3k">…</hc>`, and hc's notes when it blocks, errors or exits, `<hc>a5k/t3k <name> …</hc>`. Both arrive as your next input.
- **Your address**, the same string on every machine (e.g. `mba/t5c`):
  `me="$(hc server status --json | jq -r .core.name)/$HC_TERMINAL_ID"`
- **Your conversation**, which stays yours when your session resumes in another terminal (a restart, a reboot) and your address changes:
  `ms="$(hc get "$HC_TERMINAL_ID" --json | jq -r '.labels["note.session"] // empty')"`
- **Your workers:** `hc ls --label worker.manager_session="$ms" --json | jq -r '.terminals[] | "\(.address) \(.name) \(.status)"'`

### Routine

**Start a worker**

1. Take the machine, folder and task from the user's words, and ask only for what they leave open. `hc machine ls --json | jq -r '.machines[].name'` lists the machines. For vista, vista2 and vista3, follow `vista.md` in place of steps 2–3.
2. Start it from your shell:

   ```sh
   me="$(hc server status --json | jq -r .core.name)/$HC_TERMINAL_ID"
   ms="$(hc get "$HC_TERMINAL_ID" --json | jq -r '.labels["note.session"] // empty')"
   goal=$(cat <<'EOF'
   <goal, scope, what done looks like>
   EOF
   )
   rules=$(cat ~/.agents/skills/hc-workers/worker.md)
   task="$goal

   ${rules//MANAGER/$me}"
   hc run --bg --on <machine> --cwd <folder> --name <name> --outlive-parent --label worker.manager="$me" --label worker.manager_session="$ms" \
     -- claude --permission-mode auto -n <name> "$task" | jq -r .address
   # Codex: … -- codex --no-daemon "$task"   (its own session, so Herdr's hook knows its terminal)
   # agy:   … -- agy --mode auto -i "$task"  (agy takes a first prompt only after -i)
   # Pi:    … -- pi -n <name> "$task"
   # omp:   … --label note.name=<name> -- omp "$task"   (the label gives the session its name)
   ```

   - It prints the worker's address.
   - `<name>` is short and unique (a-z 0-9 - _). The user finds the worker by it, under your row in Herdr's Agents list. `claude -n` and `pi -n` make it the session's name too, the one name Herdr's tabs and lists show; a `/rename` (Pi: `/name`) later changes it everywhere. Codex and agy have no such option; step 3 names an agy worker. An omp worker takes its name from the `note.name` label at its first prompt (the agent-note extension). Pi and omp ask before no tool by default (omp's approval mode is yolo), so they need no flag for it.
   - `--outlive-parent` keeps the worker running after your session ends. The labels let you list your workers later, and `worker.manager_session` keeps the worker under you in Herdr's Agents list and on the phone once your session resumes in another terminal (hc's parent stays your old one).
3. `hc wait <address> --timeout 30`, then `hc read <address>`. Done when the screen shows the worker on the task. Answer a startup dialog, such as folder trust, with `hc keys`.
   An agy worker: then name it, `env -u HC_TERMINAL_ID hc send <address> "/rename <name>"`. agy takes it mid-turn. With `HC_TERMINAL_ID` set, hc would deliver the line as a message from you, not as a command.
4. Tell the user the worker's name and address, then end your turn.

**While workers run**

- When news arrives, read the worker's screen, or the file its report names, before telling the user anything.
- Settle prompts and dialogs yourself: read the screen, then press the answer with `hc keys`. Answer a worker's question yourself when the task settles it. Bring the user only missing key information or a key decision, including a risky action that its permission checks blocked.
- Before you steer, read the worker's screen: the user may have steered it directly. Build on what they told it, and when your plan conflicts with theirs, ask the user.

**Finish:** when the user agrees a worker is done, `hc kill <address>`, then `hc rm <address>`.

### Caveats

- When your session resumes in another terminal, your address changes, and your workers' reports to the old one fail with `not_found`. List your workers by your conversation and send each your new address.
- Start every worker yourself, with `hc run` from your shell. That makes you its parent: you get its notes, it nests under you in the Agents list, and its machine may send to you. A session started any other way (`hcx`, `hcg`, Herdr's +, a tab the user opens) has none of these.
- A bare `tN` names a terminal on the machine where hc runs, so workers always get your full `$me`.
- Keep the goal in the quoted heredoc, so its quotes and `$` reach the worker unchanged.
- agy signs in once per machine, at its first start (on Vista, its first start in idev). An agy worker that comes up `blocked (auth)` is waiting at that sign-in: tell the user, who signs in with `hc attach <address>`, or offer Claude or Codex.
