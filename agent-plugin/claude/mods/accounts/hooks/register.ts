// accounts: which Claude account a session runs as, for its artifact links
// and for switching accounts.
//
// - Each artifact link a session publishes gets the account's tag:
//   https://claude.ai/artifact/<id>#acct=<alias>. The Zen mod in
//   zen-config-monorepo (multi-cc-switcher) opens a tagged link in that
//   account's container, signed in as the account that published it. The
//   tagged link shows as a line under the call, and the model is told to give
//   that one.
// - /auth <alias> runs this session as that account, its subagents included,
//   leaving the machine and its other sessions as they are; /auth off puts it
//   back on the machine's login, and /auth alone lists the accounts. Its model
//   requests carry the token of the login cswap (claude-swap) keeps for the
//   account (see "/auth: one session" below). That needs a build of Claude Code
//   whose model requests pass a mod's http.fetch hook, and from about 2.1.347
//   none does. There /auth reopens the session instead: in its hc terminal,
//   ./reopen closes it and runs `cswap run`, which opens the conversation again
//   signed in as that account. What Claude Code asks there (folder trust,
//   copying the conversation to that account) is left to the person.
// - /auth-all <alias> switches this machine's Claude login to that account with
//   cswap, and every session on it follows. A login cswap hasn't saved yet is
//   saved first: a switch would otherwise write over it. For an account with no
//   working login saved, /auth-all gives the steps to sign in, and /auth-all to
//   it afterwards saves the new login (`cswap add` updates an account's slot in
//   place). Signing in writes over the machine's login without keeping a copy,
//   so /auth-all updates cswap's copy of it first.
//
// The account table is ~/.config/claude-accounts/accounts.json, the file the
// Zen mod reads: {"accounts": [{"alias": "gt", "email": "...", "org": "..."}]}.
// A login is oauthAccount in a Claude config file. A session's own is in
// $CLAUDE_CONFIG_DIR/.claude.json when `cswap run` started it, else in
// ~/.claude.json, the machine's login, which is the one /auth-all switches: it
// runs cswap with CLAUDE_CONFIG_DIR unset, even from a `cswap run` session.
//
// One file on purpose: the servers run older builds of Claude Code than this
// Mac, and every one of them loads a single-file module.
import type { Args, EngineInterface, Next, Register } from 'claude-code'

export type Entry = { alias: string; email: string | null; org: string | null }
export type Live = { email: string; org: string | null }
type Saved = {
  number: number
  email?: string
  organizationUuid?: string | null
  alias?: string | null
  usageStatus?: string | null
}

const TABLE = '.config/claude-accounts/accounts.json'
const ALIAS = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$/
const ARTIFACT = /^https:\/\/claude\.ai\/(?:code\/)?artifacts?\/[A-Za-z0-9-]+/

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** The link with `acct=<alias>` in its fragment, any earlier tag replaced. */
export function tag(url: string, alias: string): string {
  const at = url.indexOf('#')
  const base = at < 0 ? url : url.slice(0, at)
  const rest = at < 0 ? [] : url.slice(at + 1).split('&').filter(part => part && !part.startsWith('acct='))
  return `${base}#${[...rest, `acct=${encodeURIComponent(alias)}`].join('&')}`
}

/** The table's accounts, emails and organizations lowercased. */
export function entries(raw: unknown): Entry[] {
  const list = Array.isArray(raw) ? raw : (raw as { accounts?: unknown } | null)?.accounts
  if (!Array.isArray(list)) return []
  const out: Entry[] = []
  for (const item of list as Record<string, unknown>[]) {
    const alias = typeof item?.alias === 'string' ? item.alias.trim() : ''
    if (!ALIAS.test(alias)) continue
    const email = typeof item.email === 'string' && item.email.includes('@') ? item.email.trim().toLowerCase() : null
    const org = typeof item.org === 'string' && item.org.trim() ? item.org.trim().toLowerCase() : null
    out.push({ alias, email, org })
  }
  return out
}

/** The alias of the table entry for this login: same email, and the same
 *  organization where the table names one. */
export function aliasOf(table: Entry[], live: Live): string | null {
  const mine = table.filter(a => a.email === live.email)
  const hit = mine.find(a => a.org && a.org === live.org) ?? mine.find(a => !a.org || !live.org) ?? null
  return hit?.alias ?? null
}

async function home($: EngineInterface): Promise<string> {
  return (await $.env.get('HOME')) ?? ''
}

/** The config folder this session was started with (`cswap run` sets one). */
async function ownConfigDir($: EngineInterface): Promise<string | null> {
  return (await $.env.get('CLAUDE_CONFIG_DIR')) || null
}

async function readJson($: EngineInterface, path: string): Promise<unknown> {
  try {
    return JSON.parse(await $.fs.read(path))
  } catch {
    return null
  }
}

async function table($: EngineInterface): Promise<Entry[]> {
  return entries(await readJson($, `${await home($)}/${TABLE}`))
}

/** The login kept for a Claude config folder (null: the default one), found
 *  as Claude Code and cswap find it: <folder>/.config.json when there (an old
 *  layout), else .claude.json, which for the default folder is ~/.claude.json. */
async function loginIn($: EngineInterface, dir: string | null): Promise<Live | null> {
  const base = await home($)
  const config = ((await readJson($, `${dir ?? `${base}/.claude`}/.config.json`)) ??
    (await readJson($, `${dir ?? base}/.claude.json`))) as {
    oauthAccount?: { emailAddress?: unknown; organizationUuid?: unknown }
  } | null
  const account = config?.oauthAccount
  if (typeof account?.emailAddress !== 'string') return null
  return {
    email: account.emailAddress.toLowerCase(),
    org: typeof account.organizationUuid === 'string' ? account.organizationUuid.toLowerCase() : null,
  }
}

/** The account this session runs as: it publishes the session's artifacts. */
async function sessionAccount($: EngineInterface): Promise<Live | null> {
  return loginIn($, await ownConfigDir($))
}

/** The machine's login, the one /auth switches. */
async function machineAccount($: EngineInterface): Promise<Live | null> {
  return loginIn($, null)
}

const same = (a: Live | null, b: Live | null) => !!a && !!b && a.email === b.email && (!a.org || !b.org || a.org === b.org)

// --- /auth-all: the machine ----------------------------------------------------

/** Runs cswap on the machine's login: with the variables `cswap run` sets for
 *  a session unset, which cswap would otherwise follow to that session's own. */
export const UNSET = ['env', '-u', 'CLAUDE_CONFIG_DIR', '-u', 'CLAUDE_SECURESTORAGE_CONFIG_DIR'] as const

async function cswap($: EngineInterface, args: string[]) {
  let failure = ''
  for (const bin of ['cswap', `${await home($)}/.local/bin/cswap`]) {
    try {
      const r = await $.process.run([...UNSET, bin, ...args], { timeoutMs: 60_000 })
      // env exits 127 when it can't find the program.
      if (r.exitCode !== 127) return r
      failure = r.stderr.trim()
    } catch (err) {
      failure = message(err)
    }
  }
  throw new Error(`cswap isn't installed here (uv tool install claude-swap)${failure ? `: ${failure}` : ''}`)
}

async function savedAccounts($: EngineInterface): Promise<Saved[]> {
  const r = await cswap($, ['list', '--json'])
  if (r.exitCode !== 0) throw new Error(`cswap list failed: ${(r.stderr || r.stdout).trim().slice(0, 300)}`)
  const json = r.stdout.slice(r.stdout.indexOf('{'), r.stdout.lastIndexOf('}') + 1)
  const accounts = (JSON.parse(json) as { accounts?: Saved[] }).accounts
  return Array.isArray(accounts) ? accounts : []
}

function savedFor(saved: Saved[], email: string, org: string | null): Saved | null {
  return (
    saved.find(
      s =>
        s.email?.toLowerCase() === email &&
        (!org || !s.organizationUuid || s.organizationUuid.toLowerCase() === org),
    ) ?? null
  )
}

const expired = (s: Saved | null) => s?.usageStatus === 'relogin_required'

export function listing(accounts: Entry[], saved: Saved[], live: Live | null, blind = false): string {
  const current = live && aliasOf(accounts, live)
  const lines = [`Claude accounts on this machine${current ? ` (now ${current})` : live ? ` (now ${live.email})` : ''}:`]
  const width = Math.max(4, ...accounts.map(a => a.alias.length))
  let unsigned = 0
  for (const a of accounts) {
    const s = a.email ? savedFor(saved, a.email, a.org) : null
    const isLive = !!live && a.alias === current
    const state = isLive
      ? s
        ? 'current'
        : 'current, not saved in cswap yet'
      : !a.email
        ? 'no email in the account table'
        : !s
          ? 'not signed in on this machine'
          : expired(s)
            ? 'login expired'
            : 'ready'
    if (state === 'not signed in on this machine' || state === 'login expired') unsigned++
    lines.push(`  ${a.alias.padEnd(width)}  ${(a.email ?? '').padEnd(28)}  ${state}`)
  }
  const extra = saved.filter(s => !accounts.some(a => a.email && s.email?.toLowerCase() === a.email))
  for (const s of extra) {
    lines.push(`  ${(s.alias ?? `#${s.number}`).padEnd(width)}  ${(s.email ?? '').padEnd(28)}  saved in cswap, not in the account table`)
  }
  if (unsigned) {
    lines.push('To sign in to each account not signed in here or expired, one after another, run ~/.claude/mods/accounts/signin in a terminal on this machine.')
  }
  lines.push(
    blind
      ? "/auth <alias> reopens this conversation signed in as that account (this build of Claude Code can't switch a running session in place); /auth-all <alias> switches the whole machine."
      : '/auth <alias> switches this session to that account; /auth-all <alias> switches the whole machine.',
  )
  return lines.join('\n')
}

function signInSteps(alias: string, email: string | null, why: string): string {
  if (!email) {
    return `${alias} has no email in ~/${TABLE}: add it there, sign in with \`claude auth login --email <email>\` in a terminal here, then run /auth-all ${alias} again.`
  }
  return [
    `${alias}'s login ${why}. To sign it in, run this in a terminal on this machine (it switches the machine to ${alias}):`,
    `  claude auth login --email ${email}`,
    `Its sign-in page opens in ${alias}'s container in Zen: click Authorize (on a server, paste the code it shows into that terminal).`,
    `Then run /auth-all ${alias} again to save the new login in cswap.`,
  ].join('\n')
}

/** For a session with a login of its own: that /auth leaves it as it is. */
async function ownLoginNote($: EngineInterface, accounts: Entry[], machine: Live | null): Promise<string | null> {
  if (!(await ownConfigDir($))) return null
  const own = await sessionAccount($)
  if (!own || same(own, machine)) return null
  const name = aliasOf(accounts, own) ?? own.email
  return `This session has a login of its own (CLAUDE_CONFIG_DIR, as \`cswap run\` sets), so it stays on ${name}.`
}

/** /auth or /auth-all alone: the accounts, and what this session runs as. */
async function listAccounts($: EngineInterface, st: SessionState | undefined): Promise<Said> {
  if (st) await catchUp($, st)
  const accounts = await table($)
  const live = await machineAccount($)
  const saved = await savedAccounts($)
  const note = await ownLoginNote($, accounts, live)
  return { text: [listing(accounts, saved, live, !!st?.blind), ...(note ? [note] : []), ...sessionNote(st)].join('\n') }
}

/** /auth-all <wanted>; `st`: this session's /auth, for what the answers say about it. */
export async function authAll($: EngineInterface, wanted: string, st?: SessionState): Promise<Said> {
  if (!wanted) return listAccounts($, st)
  const accounts = await table($)
  const live = await machineAccount($)
  let saved = await savedAccounts($)

  const lower = wanted.toLowerCase()
  const entry = accounts.find(a => a.alias.toLowerCase() === lower) ?? null
  if (!entry && !saved.some(s => s.alias?.toLowerCase() === lower)) {
    const known = accounts.map(a => a.alias).join(', ') || `none: write ~/${TABLE}`
    return { text: `/auth-all: no account "${wanted}". Accounts: ${known}.` }
  }
  const lines: string[] = []
  const current = live ? (aliasOf(accounts, live) ?? live.email) : null
  /** `cswap add`: saves the machine's login, or updates cswap's copy of it. Null when it worked. */
  const saveLive = async () => {
    const add = await cswap($, ['add'])
    saved = await savedAccounts($)
    return add.exitCode === 0 ? null : (add.stderr || add.stdout).trim().slice(0, 300) || `exit ${add.exitCode}`
  }

  // A switch writes over a login cswap doesn't have: save it first.
  const liveWasSaved = !!live && !!savedFor(saved, live.email, live.org)
  if (live && !liveWasSaved) {
    const failed = await saveLive()
    if (failed !== null || !savedFor(saved, live.email, live.org)) {
      return { text: `Not switching: the current login (${live.email}) isn't saved in cswap, and \`cswap add\` failed${failed ? `: ${failed}` : ''}.` }
    }
    lines.push(`Saved the current login (${current}) in cswap first, so you can switch back.`)
  }

  const target = entry?.email
    ? savedFor(saved, entry.email, entry.org)
    : (saved.find(s => s.alias?.toLowerCase() === lower) ?? null)
  const email = entry?.email ?? target?.email?.toLowerCase() ?? null
  const name = entry?.alias ?? wanted

  if (email && same(live, { email, org: entry?.org ?? null })) {
    // The step after a sign-in: it puts the new login in cswap, over the expired copy there.
    if (!liveWasSaved) return { text: [...lines, `Already on ${name} (${email}).`].join('\n') }
    const failed = await saveLive()
    return {
      text: [
        ...lines,
        failed === null
          ? `Already on ${name} (${email}). Saved this login in cswap, so you can switch back to it.`
          : `Already on ${name} (${email}), but \`cswap add\` couldn't save this login: ${failed}`,
      ].join('\n'),
    }
  }
  if (!target || expired(target)) {
    // Signing in writes over the machine's login and, unlike a switch, keeps no copy of it. cswap's
    // copy can be older than the login (an expired one, before the last sign-in): update it first.
    if (liveWasSaved) {
      const failed = await saveLive()
      if (failed !== null) {
        lines.push(`Couldn't save the current login (${current}) in cswap first (\`cswap add\`: ${failed}). Signing in to ${name} replaces it.`)
      }
    }
    const why = target ? 'saved on this machine has expired' : "isn't saved on this machine yet"
    return { text: [...lines, signInSteps(name, email, why)].join('\n') }
  }

  const sw = await cswap($, ['switch', String(target.number)])
  if (sw.exitCode !== 0) {
    return { text: [...lines, `cswap switch failed: ${(sw.stderr || sw.stdout).trim().slice(0, 500)}`].join('\n') }
  }
  lines.push(
    `Switched this machine to ${name} (${target.email}). New sessions start on it, and running ones move at their next request; a newer Claude Code first stops each session that began on another account and asks: choose "Copy to ${target.email} … and continue", and the copy runs as ${name}.`,
  )
  const note = await ownLoginNote($, accounts, await machineAccount($))
  if (note) lines.push(note)
  lines.push(...sessionNote(st))
  // The machine moved: the session's own login is read again at its next request.
  if (st) st.ownSeen = null
  return { text: lines.join('\n'), context: [`The person switched this machine's Claude account to "${name}" with /auth-all.`] }
}

// --- /auth: one session --------------------------------------------------------
//
// /auth <alias> runs this session as another account, for when moving the whole
// machine (/auth-all) would move every other session with it. An http.fetch hook
// puts that account's token on each model request the engine sends to
// Anthropic's API, its subagents' included. The token is that of the login cswap
// keeps for the account, the one `cswap switch` would put on the machine; ./token
// reads it through cswap's own code and refreshes it near its expiry through
// cswap's gate. A refresh token works once, so a login has one keeper: cswap for
// its saved copy, Claude Code for the machine's own. So while the session's own
// login is that account (the machine switched to it), the requests keep their
// own token. The choice is kept per session id ($.store): a resume or a respawn
// keeps it, /auth off ends it. A request never waits on a token that can't be
// had: it goes with the session's own login, and the session says so.
//
// A build of Claude Code whose model requests don't pass a mod's http.fetch hook
// can't do this at all, and from about 2.1.347 none does: cc-plugin-sec-default
// keeps the engine's model requests from user-tier mods. It skips their
// classic.Stop hooks too, and tells the model each time, so this mod has none:
// every build it runs on has turn events. The end of a main-loop turn whose
// start this module saw, that made model requests (it has usage) the hook never
// saw, marks the build blind: for this process, and by its version in $.store
// and in ~/.cache/claude-accounts/blind/<version>, which sessions with a config
// folder of their own read too (`cswap run` ones, a reopened copy), so /auth in
// any later session on that version knows at once. A turn that ended on an API
// error proves less (nothing may have been sent): it marks this process only.
// Either drops a choice made before, and the session says so.
//
// What does work for one session on a blind build: /exit, then `cswap run <slot>
// --share-history -- --resume <id>` reopens the conversation in cswap's profile
// for that account, signed in as it, with its history shared with ~/.claude so
// --resume finds it. Where Claude Code binds the session to the account it
// began on, it asks there whether to copy the conversation to this account: the
// copy, a new session id, runs as it, and the original stays with its own.
// Where it doesn't (seen reopening a copy back on the account it came from),
// the session itself resumes, without its earlier thinking. That profile keeps
// its own list of trusted folders, so it may ask that first. In an hc
// terminal, /auth has ./reopen close the session and type that command, and
// leaves Claude Code's questions to the person (the user's choice: answering
// them by script proved hard to get right); it refuses while a turn or an agent
// is at work, and ./reopen while a background command runs, which closing would
// end. Anywhere else /auth gives the steps.

/** The account /auth runs a session as. */
export type Chosen = { alias: string; email: string; org: string | null }
/** What ./token answers. */
type Answer = { token?: string; expiresAt?: number; active?: boolean; error?: string; dead?: boolean }
/** What a command answers. */
type Said = { text: string; context?: string[] }

/** Model requests to Anthropic's own API: the only ones given another token. */
export const MODEL_URL = /^https:\/\/api\.anthropic\.com\/v1\/messages(?:[/?#]|$)/
// A token is used until this close to its expiry: inside cswap's own margin (5
// minutes), so asking for it then refreshes it.
const MARGIN = 4 * 60_000
// How long the session's own login, read from its config file, stands.
const OWN_TTL = 10_000
// After a token couldn't be had, the session's own login carries its requests this long.
const RETRY = 60_000
// Signs the machine in to an account and saves the login in cswap, keeping the current one.
const SIGNIN = '~/.claude/mods/accounts/signin'

const chosenKey = (id: string) => `session:${id}`

/** The mod's folder, where its scripts are. */
async function modRoot($: EngineInterface): Promise<string> {
  let root = ''
  try {
    root = $.plugin.root
  } catch {
    // An older build: where install.sh puts the mod.
  }
  return root || `${await home($)}/.claude/mods/accounts`
}

/** Asks ./token for the account's token; `refresh` after the API refused the last one. */
async function askToken($: EngineInterface, c: Chosen, refresh: boolean): Promise<Answer> {
  const root = await modRoot($)
  const argv = [...UNSET, 'python3', `${root}/token`, c.email, ...(c.org ? [c.org] : []), ...(refresh ? ['--refresh'] : [])]
  const r = await $.process.run(argv, { timeoutMs: 30_000 })
  try {
    return JSON.parse(r.stdout.trim().split('\n').pop() ?? '') as Answer
  } catch {
    return { error: (r.stderr.trim().split('\n').pop() || `./token ended with ${r.exitCode}`).slice(0, 300) }
  }
}

/** /auth in one session: the account it runs as and the token on hand. */
export type SessionState = {
  chosen: Chosen | null
  token: { alias: string; value: string; expiresAt: number } | null
  /** The API refused the token on hand, so the next one asked for is a refreshed one. */
  refused: boolean
  asking: Promise<string | null> | null
  failedAt: number
  ownSeen: { at: number; login: Live | null } | null
  /** A model request of the engine has passed the http.fetch hook in this process. */
  seen: boolean
  /** This build's model requests skip the hook, so /auth can't switch a running session. */
  blind: boolean
  /** The main-loop turns whose start this module heard: only those are judged. */
  started: Set<string>
}

export const newSessionState = (): SessionState => ({
  chosen: null,
  token: null,
  refused: false,
  asking: null,
  failedAt: 0,
  ownSeen: null,
  seen: false,
  blind: false,
  started: new Set(),
})

/** What the accounts' answers add while the session runs on its own. */
function sessionNote(st: SessionState | undefined): string[] {
  const c = st?.chosen
  return c ? [`This session runs as ${c.alias} on its own (/auth), whatever the machine is on; /auth off makes it follow the machine.`] : []
}

async function ownLogin($: EngineInterface, st: SessionState): Promise<Live | null> {
  if (!st.ownSeen || Date.now() - st.ownSeen.at > OWN_TTL) st.ownSeen = { at: Date.now(), login: await sessionAccount($) }
  return st.ownSeen.login
}

function show($: EngineInterface, st: SessionState) {
  $.ui.status(st.chosen ? `Account: ${st.chosen.alias}, this session only (/auth off)` : undefined)
}

async function choose($: EngineInterface, st: SessionState, next: Chosen | null) {
  st.chosen = next
  st.token = null
  st.refused = false
  st.failedAt = 0
  const key = chosenKey(await $.session.id())
  if (next) await $.store.set(key, next)
  else await $.store.delete(key)
  show($, st)
}

function keep(st: SessionState, c: Chosen, token: string, expiresAt: number | undefined): string {
  st.token = { alias: c.alias, value: token, expiresAt: typeof expiresAt === 'number' ? expiresAt : Date.now() + 60 * 60_000 }
  return token
}

async function fetchToken($: EngineInterface, st: SessionState, c: Chosen): Promise<string | null> {
  const a = await askToken($, c, st.refused)
  st.refused = false
  if (st.chosen !== c || a.active) return null
  if (a.token) return keep(st, c, a.token, a.expiresAt)
  const why = a.error ?? 'no answer'
  if (a.dead) {
    await choose($, st, null)
    $.ui.toast(`This session is back on its own login: ${c.alias}'s token can't be had here (${why}). To sign ${c.alias} in again, run ${SIGNIN} ${c.alias} in a terminal on this machine.`)
  } else {
    st.failedAt = Date.now()
    $.ui.toast(`For a minute this session runs on its own login: ${c.alias}'s token couldn't be had (${why}).`)
  }
  return null
}

/** The token this session's model requests carry; null: their own. */
async function tokenNow($: EngineInterface, st: SessionState): Promise<string | null> {
  const c = st.chosen
  if (!c || Date.now() - st.failedAt < RETRY) return null
  if (same(await ownLogin($, st), { email: c.email, org: c.org })) return null
  const t = st.token
  if (t?.alias === c.alias && !st.refused && t.expiresAt - Date.now() > MARGIN) return t.value
  if (!st.asking) st.asking = fetchToken($, st, c).finally(() => (st.asking = null))
  return st.asking
}

// --- A build whose model requests skip the hook ---------------------------------

/** This build of Claude Code, as `claude --version` prints it; null where a build can't say. */
async function buildVersion($: EngineInterface): Promise<string | null> {
  try {
    return (await $.session.version()).version || null
  } catch {
    return null
  }
}

export const blindKey = (version: string) => `blind:${version}`
/** The file under $HOME that marks a build blind for every session on this
 *  machine: $.store is kept per config folder, and a `cswap run` session,
 *  a reopened copy included, has a folder and a store of its own. */
export const blindFile = (version: string) => `.cache/claude-accounts/blind/${version.replace(/[^\w.+-]/g, '_')}`

/** Marks the build in the machine's file. */
async function markFile($: EngineInterface, version: string) {
  try {
    await $.fs.write(`${await home($)}/${blindFile(version)}`, `Claude Code ${version}: its model requests skip a mod's http.fetch hook (the accounts mod found it).\n`)
  } catch {
    // Each session with another config folder finds out again.
  }
}

/** Whether this build is known to skip the hook: marked in the machine's file,
 *  or in this config folder's $.store, which a mark from before the file was
 *  kept in alone (it goes to the file now). */
async function knownBlind($: EngineInterface, version: string): Promise<boolean> {
  try {
    await $.fs.read(`${await home($)}/${blindFile(version)}`)
    return true
  } catch {
    // Not marked there.
  }
  if ((await $.store.get(blindKey(version))) !== true) return false
  await markFile($, version)
  return true
}

/** A word for a POSIX shell, quoted when it needs to be. */
const quoted = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`)

/** The folder this session was started in: where its reopened copy starts too.
 *  The session's own cwd moves with its shell; PWD is where it was launched. */
async function launchDir($: EngineInterface): Promise<string> {
  const pwd = await $.env.get('PWD')
  if (pwd) return pwd
  try {
    return await $.session.cwd()
  } catch {
    return ''
  }
}

/** The hc terminal this session runs in, where /auth can reopen it by itself; else why not. */
async function paneOf($: EngineInterface): Promise<{ term: string } | { why: string }> {
  // A background session's HC_TERMINAL_ID is the daemon's, not a terminal of its own.
  if (await $.env.get('CLAUDE_JOB_DIR')) return { why: 'a background session has no terminal of its own' }
  const term = await $.env.get('HC_TERMINAL_ID')
  return term ? { term } : { why: "this session doesn't run in an hc terminal" }
}

/** The agents of this session at work now, which closing it would end. */
async function busyAgents($: EngineInterface): Promise<string[]> {
  try {
    const list = await $.agent.list()
    return list.filter(a => a.status === 'pending' || a.status === 'running' || a.status === 'waiting').map(a => a.description || a.type)
  } catch {
    return []
  }
}

/** Starts ./reopen, which checks, answers one JSON line and carries on by
 *  itself. Null when it started; else why not. */
async function startHelper($: EngineInterface, args: string[]): Promise<string | null> {
  const r = await $.process.run([...UNSET, 'python3', `${await modRoot($)}/reopen`, ...args], { timeoutMs: 30_000 })
  try {
    const a = JSON.parse(r.stdout.trim().split('\n').pop() ?? '') as { ok?: boolean; error?: string }
    if (a.ok) return null
    if (a.error) return a.error
  } catch {
    // Said below.
  }
  return (r.stderr.trim().split('\n').pop() || `./reopen ended with ${r.exitCode}`).slice(0, 300)
}

/** What does work for one session on a blind build, by hand: reopening the
 *  conversation in cswap's profile for the account, signed in as it. */
export async function reopenSteps($: EngineInterface, alias: string, email: string, org: string | null): Promise<string[]> {
  let slot = email
  try {
    const s = savedFor(await savedAccounts($), email, org)
    if (s) slot = String(s.number)
  } catch {
    // cswap takes the email as well.
  }
  let id = ''
  try {
    id = await $.session.id()
  } catch {
    // An older build: the person picks the session.
  }
  const cwd = await launchDir($)
  return [
    `To run this conversation alone as ${alias}: /exit, then run this in a terminal on this machine:`,
    `  ${cwd ? `cd ${quoted(cwd)} && ` : ''}cswap run ${quoted(slot)} --share-history -- --resume${id ? ` ${id}` : ''}`,
    `It opens signed in as ${alias}: trust the folder if asked. If it says the session belongs to another account, choose "Copy to ${email} … and continue", then Continue: the copy runs as ${alias}, and the original stays as it was. /auth-all ${alias} switches the whole machine instead.`,
  ]
}

/** The name of this session's own login, for what the answers say. */
async function ownName($: EngineInterface): Promise<string> {
  const own = await sessionAccount($)
  if (!own) return 'its own login'
  let accounts: Entry[] = []
  try {
    accounts = await table($)
  } catch {
    // The email says it.
  }
  return aliasOf(accounts, own) ?? own.email
}

/** This session's model requests go to a gateway or a cloud provider, not to api.anthropic.com. */
async function elsewhere($: EngineInterface): Promise<boolean> {
  const set = (v: string | undefined) => !!v && v !== '0' && v.toLowerCase() !== 'false'
  // Each name spelled out: the engine lists the variables a module reads.
  if (set(await $.env.get('CLAUDE_CODE_USE_BEDROCK'))) return true
  if (set(await $.env.get('CLAUDE_CODE_USE_VERTEX'))) return true
  if (set(await $.env.get('CLAUDE_CODE_USE_FOUNDRY'))) return true
  const base = await $.env.get('ANTHROPIC_BASE_URL')
  return !!base && !/^https:\/\/api\.anthropic\.com\/?$/.test(base)
}

/** Marks this build blind: for this process, and with `keep` for its version,
 *  in $.store and in the machine's file. */
async function markBlind($: EngineInterface, st: SessionState, keep: boolean) {
  st.blind = true
  if (!keep) return
  const version = await buildVersion($)
  if (!version) return
  try {
    await $.store.set(blindKey(version), true)
  } catch {
    // The file says it.
  }
  await markFile($, version)
}

/** Takes up a mark another session made since this one started. */
async function catchUp($: EngineInterface, st: SessionState) {
  if (st.blind) return
  const version = await buildVersion($)
  try {
    if (version && (await knownBlind($, version))) st.blind = true
  } catch {
    // This session judges for itself.
  }
}

/** Drops a choice this build can't carry out, and says what does work. */
async function dropChoice($: EngineInterface, st: SessionState) {
  const c = st.chosen
  if (!c) return
  await choose($, st, null)
  const own = await sessionAccount($)
  // A transcript line shows no line breaks, and the engine heads it with the mod's name: one line each.
  if (same(own, { email: c.email, org: c.org })) {
    $.ui.log(`This session runs as ${c.alias}, but this build of Claude Code can't keep it there when the machine switches (its model requests no longer pass a mod's hooks), so /auth ${c.alias} is off: the session follows the machine's login again.`)
    return
  }
  const name = await ownName($)
  const steps =
    'term' in (await paneOf($))
      ? [`/auth ${c.alias} again reopens this conversation as ${c.alias}: it closes, and this terminal opens it again signed in as ${c.alias}.`]
      : await reopenSteps($, c.alias, c.email, c.org)
  for (const line of [`/auth ${c.alias} didn't take: this build of Claude Code no longer lets a mod change its model requests, so this session kept running as ${name}. /auth ${c.alias} is off now.`, ...steps]) {
    $.ui.log(line.trim())
  }
  $.ui.toast(`/auth ${c.alias} didn't take: this session runs as ${name}. The lines in the transcript say how to run it as ${c.alias}.`, { timeoutMs: 15_000 })
}

/** At session start: the account kept for this session id, if any, and whether
 *  this build is known to skip the hook. */
export async function sessionStart($: EngineInterface, st: SessionState) {
  const kept = (await $.store.get(chosenKey(await $.session.id()))) as Partial<Chosen> | undefined
  st.chosen =
    typeof kept?.alias === 'string' && typeof kept.email === 'string'
      ? { alias: kept.alias, email: kept.email, org: typeof kept.org === 'string' ? kept.org : null }
      : null
  await catchUp($, st)
  if (st.blind && st.chosen) await dropChoice($, st)
  show($, st)
}

/** turn.start: the main-loop turns this module hears from their start, the only ones it judges. */
export function turnStart(st: SessionState, e: { turnId?: string; agentId?: string }) {
  if (!e.agentId && e.turnId) st.started.add(e.turnId)
}

/** turn.complete: a main-loop turn heard from its start, whose model requests
 *  never passed the hook, shows this build skips it. One that made requests (its
 *  usage) marks the build for later sessions; one that ended on an API error,
 *  which may have sent nothing, marks this process alone. Either drops a choice. */
export async function turnEnd($: EngineInterface, st: SessionState, e: { turnId?: string; agentId?: string; reason?: string; usage?: unknown }) {
  if (e.agentId || !e.turnId || !st.started.delete(e.turnId) || st.seen) return
  // Requests that go elsewhere than Anthropic's own API never meet MODEL_URL: they prove nothing.
  if (await elsewhere($)) return
  if (e.usage) await markBlind($, st, true)
  else if (e.reason === 'error' && st.chosen) await markBlind($, st, false)
  else return
  await dropChoice($, st)
}

/** /auth <wanted>: an alias, then any message to send once it has switched in place. */
export async function authSession($: EngineInterface, st: SessionState, wanted: string): Promise<Said> {
  if (!wanted) return listAccounts($, st)
  await catchUp($, st)
  const words = wanted.match(/^(\S+)\s*([\s\S]*)$/)
  const alias = words?.[1] ?? wanted
  const then = (words?.[2] ?? '').trim()
  const accounts = await table($)
  const own = await sessionAccount($)
  st.ownSeen = { at: Date.now(), login: own }
  const ownName = own ? (aliasOf(accounts, own) ?? own.email) : 'no login'
  const base = (await ownConfigDir($)) ? 'its own login' : "the machine's login"
  if (/^(off|-)$/i.test(alias)) {
    if (!st.chosen) return { text: `This session already runs on ${base} (${ownName}).` }
    const was = st.chosen.alias
    await choose($, st, null)
    return {
      text: `This session is back on ${base} (${ownName}); it ran as ${was}.`,
      context: [`The person put this session back on ${base}, the Claude account "${ownName}", with /auth off. It ran as "${was}".`],
    }
  }

  const lower = alias.toLowerCase()
  const entry = accounts.find(a => a.alias.toLowerCase() === lower) ?? null
  const saved = await savedAccounts($)
  const slot = entry?.email ? savedFor(saved, entry.email, entry.org) : (saved.find(s => s.alias?.toLowerCase() === lower) ?? null)
  if (!entry && !slot) {
    const known = accounts.map(a => a.alias).join(', ') || `none: write ~/${TABLE}`
    return { text: `/auth: no account "${alias}". Accounts: ${known}.` }
  }
  const name = entry?.alias ?? alias
  const email = (entry?.email ?? slot?.email ?? '').toLowerCase()
  if (!email || !slot) {
    return { text: `${name} isn't signed in on this machine yet. To sign it in, run ${SIGNIN} ${name} in a terminal on this machine, then /auth ${name} again.` }
  }
  if (expired(slot)) {
    return { text: `${name}'s login saved on this machine has expired. To sign it in again, run ${SIGNIN} ${name} in a terminal on this machine, then /auth ${name} again.` }
  }

  const c: Chosen = { alias: name, email, org: entry?.org ?? slot.organizationUuid?.toLowerCase() ?? null }
  const isOwn = same(own, { email: c.email, org: c.org })
  if (st.blind) {
    // This build's model requests skip the hook: the session runs as another
    // account only reopened signed in as it. Nothing is kept.
    if (isOwn) return { text: `This session already runs as ${name} (${email}).` }
    const version = await buildVersion($)
    const cant = `/auth ${name} can't switch a running session in this build of Claude Code${version ? ` (${version})` : ''}: its model requests no longer pass a mod's hooks.`
    const pane = await paneOf($)
    let why = 'why' in pane ? pane.why : ''
    if ('term' in pane) {
      if (st.started.size) return { text: `This session is in the middle of a turn: /auth ${name} again once it ends (Esc stops it).` }
      const agents = await busyAgents($)
      if (agents.length) {
        return {
          text: `${agents.length === 1 ? 'An agent is' : `${agents.length} agents are`} still at work in this session (${agents.slice(0, 3).join('; ')}), and reopening it as ${name} would end ${agents.length === 1 ? 'it' : 'them'}: /auth ${name} again once they're done, or stop them first.`,
        }
      }
      const args = ['--terminal', pane.term, '--session', await $.session.id(), '--config-dir', (await ownConfigDir($)) ?? `${await home($)}/.claude`]
      const failed = await startHelper($, [...args, '--slot', String(slot.number)])
      if (failed === null) {
        // No context for the model: the session closes, and a note left last would come back answered by a placeholder.
        return {
          text: [
            `Reopening this session as ${name}: in a moment it closes, and this terminal opens it again signed in as ${name} (${email}).`,
            `Claude Code asks there first, and the answers are yours: trust the folder if asked; if it says the session belongs to another account, choose "Copy to ${email} … and continue", then Continue. The copy gets a new session id, and the original stays with ${ownName}.`,
            `The conversation, files Claude read included, then goes to that account, whose organization's admins may be able to read it.${then ? ` Send your message once it's back: ${then}` : ''}`,
            `If it doesn't open, ~/.cache/claude-accounts/reopen.log says why.`,
          ].join('\n'),
        }
      }
      why = `it can't reopen this session by itself: ${failed}`
    }
    return {
      text: [cant, `${why[0]?.toUpperCase() ?? ''}${why.slice(1)}, so by hand:`, ...(await reopenSteps($, name, email, c.org))].join('\n'),
      context: [`The person asked to switch this session's Claude account to "${name}" with /auth, which this build of Claude Code can't do in place; the session stays on "${ownName}".`],
    }
  }
  // Asked now, so a token that can't be had is said here, not at the next request.
  const first = isOwn ? null : await askToken($, c, false)
  if (first && !first.token && !first.active) return { text: `Not switching: ${name}'s token couldn't be had (${first.error ?? 'no answer'}).` }
  await choose($, st, c)
  if (first?.token) keep(st, c, first.token, first.expiresAt)
  const machine = await machineAccount($)
  const machineName = machine ? (aliasOf(accounts, machine) ?? machine.email) : 'no login'
  const lines = [
    isOwn
      ? `This session stays on ${name} (${email}) from now on, even when the machine switches. /auth off makes it follow ${base} again.`
      : `This session now runs as ${name} (${email}); the machine and its other sessions stay on ${machineName}. /auth off puts it back.`,
  ]
  if (then) {
    // The message goes in as the person's own next one, once this command's answer is shown.
    const pane = await paneOf($)
    const failed =
      'term' in pane
        ? await startHelper($, ['--send-only', '--terminal', pane.term, '--session', await $.session.id(), '--config-dir', (await ownConfigDir($)) ?? `${await home($)}/.claude`, '--then', then])
        : pane.why
    lines.push(failed === null ? `Then it gets your message: ${then}` : `Your message wasn't sent (${failed}): send it yourself.`)
  }
  return {
    text: lines.join('\n'),
    context: [`The person switched this session's Claude account to "${name}" with /auth. The machine and its other sessions stay on "${machineName}".`],
  }
}

/** The http.fetch hook: each model request the engine sends, once per send, with
 *  /auth on carries that account's token in place of the session's own. */
export async function sessionFetch($: EngineInterface, st: SessionState, e: Args<'http.fetch'>, next: Next<'http.fetch'>) {
  const isModel = next.origin.plugin === 'engine' && MODEL_URL.test(e.url)
  if (isModel) st.seen = true
  if (!st.chosen || !isModel) return next(e)
  const headers = e.init?.headers ?? {}
  // A login's request: one with an API key is left as it is.
  const key = Object.keys(headers).find(k => k.toLowerCase() === 'authorization')
  if (!key) return next(e)
  let bearer: string | null = null
  try {
    bearer = await tokenNow($, st)
  } catch {
    bearer = null
  }
  if (!bearer) return next(e)
  const r = await next({ ...e, init: { ...e.init, headers: { ...headers, [key]: `Bearer ${bearer}` } } })
  if ('value' in r && r.value?.status === 401 && st.token?.value === bearer) st.refused = true
  return r
}

// --- Hooks -------------------------------------------------------------------

export const register: Register = on => {
  const mine = newSessionState()

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'auth',
      description: "Switch this session's Claude account (off: back to the machine's; a message after the alias is sent once it switches in place); alone, list the accounts",
      argumentHint: '[alias [message]|off]',
    })
    await $.command.register({
      name: 'auth-all',
      description: "Switch this machine's Claude account, and every session on it, with cswap",
      argumentHint: '[alias]',
    })
    try {
      await sessionStart($, mine)
    } catch {
      // An older build without $.session.id or $.store: no account kept.
    }
    return next(e)
  })

  on('command.run', { command: 'auth' }, async ($, e) => {
    try {
      return await authSession($, mine, e.args.trim())
    } catch (err) {
      return { text: `/auth: ${message(err)}` }
    }
  })

  on('command.run', { command: 'auth-all' }, async ($, e) => {
    try {
      return await authAll($, e.args.trim(), mine)
    } catch (err) {
      return { text: `/auth-all: ${message(err)}` }
    }
  })

  // Each model request the engine sends, once per send: with /auth on, it
  // carries that account's token in place of the session's own.
  on('http.fetch', ($, e, next) => sessionFetch($, mine, e, next))

  // Whether this build's model requests pass the hook at all: judged at the end
  // of each main-loop turn. A build too old for these events skips them.
  try {
    on('turn.start', ($, e, next) => {
      turnStart(mine, e)
      return next(e)
    })
    on('turn.complete', async ($, e, next) => {
      try {
        await turnEnd($, mine, e)
      } catch {
        // Judged again at the next turn's end.
      }
      return next(e)
    })
  } catch {
    // An older build: /auth works as it always did there.
  }

  // Missing table entries are said once per session, not at every publish.
  let toldMissing = false

  on('tool.call', { tool: 'Artifact' }, async ($, e, next) => {
    const r = await next(e)
    try {
      const input = e as { action?: string; asset?: boolean }
      if (r.deny !== undefined || r.isError || input.asset || (input.action && input.action !== 'publish')) return r
      const url = (r.result as { url?: unknown } | undefined)?.url
      if (typeof url !== 'string' || !ARTIFACT.test(url)) return r
      const live = await sessionAccount($)
      const alias = live ? aliasOf(await table($), live) : null
      if (!alias) {
        if (!toldMissing) {
          toldMissing = true
          $.ui.log(
            live
              ? `accounts: ${live.email} isn't in ~/${TABLE}, so artifact links stay untagged.`
              : "accounts: this session's account is unknown, so artifact links stay untagged.",
          )
        }
        return r
      }
      const link = tag(url, alias)
      $.ui.log(`Artifact link for ${alias}: ${link}`)
      return {
        ...r,
        context: [
          ...(r.context ?? []),
          `This artifact was published from the Claude account "${alias}". When you give the person its link, give ${link}: the tag opens it in that account in their browser.`,
        ],
      }
    } catch {
      return r
    }
  })
}
