// Artifact links tagged with the account that published them, /auth running
// one session as another account, and /auth-all switching the machine's
// account through cswap without losing a login.
import type { EngineInterface, Next, On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import { aliasOf, authAll, authSession, blindFile, blindKey, entries, newSessionState, reopenSteps, sessionFetch, sessionStart, tag, turnEnd, turnStart, UNSET } from '../hooks/register'

/** /auth-all as typed at the prompt. */
const typedAll = (args: string) =>
  ({ command: 'auth-all', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } }) as const

const HOME = '/home/me'
const UT_ORG = 'aaaaaaaa-0000-4000-8000-000000000001'
const TABLE = JSON.stringify({
  accounts: [
    { alias: 'ut', email: 'UT@example.com', org: UT_ORG },
    { alias: 'gt', email: 'gt@example.com' },
    { alias: 'jian', email: 'jian@example.com' },
    { alias: 'sr' },
  ],
})

/** A slot cswap keeps; creds names the login it holds ('dead' for one past its refresh). */
type Saved = { number: number; email: string; organizationUuid?: string; alias?: string; usageStatus?: string; creds?: string }
const login = (email: string, org?: string) => JSON.stringify({ oauthAccount: { emailAddress: email, organizationUuid: org } })

/** A machine: its files, its login and a session's own, what cswap has saved,
 *  and what the mod ran and logged. */
class Machine {
  files: Record<string, string> = { [`${HOME}/.config/claude-accounts/accounts.json`]: TABLE }
  saved: Saved[] = []
  /** cswap commands run, without the env prefix */
  runs: string[][] = []
  /** whole argument lists, as started */
  started: string[][] = []
  logs: string[] = []
  /** the session's CLAUDE_CONFIG_DIR, as `cswap run` sets it */
  configDir: string | undefined = undefined
  /** where cswap is: on PATH, only in ~/.local/bin, or nowhere */
  cswapAt: 'path' | 'local' | 'none' = 'path'
  /** the login token the machine holds: one name per sign-in */
  liveCreds = 'login-0'
  private signIns = 0
  /** the access token of the login cswap keeps for each email; a refresh gives the next one */
  kept: Record<string, string> = {}
  /** what ./token says instead, by email */
  tokenFails: Record<string, { error: string; dead?: boolean }> = {}
  /** ./token runs: what followed the script */
  asked: string[][] = []
  /** model requests as they left: where to, and the Authorization they carried */
  sent: { url: string; auth: string | undefined }[] = []
  /** what the API answers with */
  apiStatus = 200
  /** the mod's own store */
  store: Record<string, unknown> = {}
  statusLine: string | undefined = undefined
  toasts: string[] = []
  /** other variables the session has */
  env: Record<string, string> = {}
  /** the build of Claude Code, and the folder the session runs in */
  version = '2.1.353'
  cwd = '/home/me/proj'
  /** ./reopen runs: what followed the script, and what it answers */
  helper: string[][] = []
  helperAnswer: unknown = { ok: true }
  /** the session's agents, as $.agent.list() gives them */
  agents: { id: string; description: string; type: string; status: string }[] = []

  constructor(email: string | null, org?: string) {
    if (email) this.files[`${HOME}/.claude.json`] = login(email, org)
  }

  /** `claude auth login`: a new login replaces the machine's, and nothing keeps the old one. */
  signIn(email: string, org?: string) {
    this.files[`${HOME}/.claude.json`] = login(email, org)
    this.liveCreds = `login-${++this.signIns}`
  }

  /** Starts this session with a login of its own, as `cswap run` does. */
  ownLogin(email: string, org?: string) {
    this.configDir = `${HOME}/.claude-swap-backup/sessions/x`
    this.files[`${this.configDir}/.claude.json`] = login(email, org)
  }

  /** The machine's login. */
  live(): { email: string; org?: string } | null {
    const raw = this.files[`${HOME}/.claude.json`]
    const a = raw ? JSON.parse(raw).oauthAccount : null
    return a ? { email: a.emailAddress, org: a.organizationUuid } : null
  }

  /** ./token, as it answers: the machine's own account is Claude Code's to hold. */
  token(args: readonly string[]) {
    const email = args[0] ?? ''
    const live = this.live()
    if (live && live.email.toLowerCase() === email) return { active: true }
    const fail = this.tokenFails[email]
    if (fail) return fail
    if (!this.kept[email]) return { error: 'cswap has no login saved for it here', dead: true }
    if (args.includes('--refresh')) this.kept[email] = this.kept[email].replace(/\d+$/, (n: string) => String(Number(n) + 1))
    return { token: this.kept[email], expiresAt: Date.now() + 8 * 3600_000 }
  }

  /** A program the mod starts, as `env` runs it: the one after the unset variables, or 127. */
  run(argv: string[]) {
    const done = (exitCode: number, stdout: string, stderr = '') => ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })
    this.started.push(argv)
    const [bin, ...args] = argv.slice(UNSET.length)
    if (argv[0] === 'env' && bin === 'python3' && args[0]?.endsWith('/token')) {
      this.asked.push(args.slice(1))
      return done(0, `${JSON.stringify(this.token(args.slice(1)))}\n`)
    }
    if (argv[0] === 'env' && bin === 'python3' && args[0] === `${HOME}/.claude/mods/accounts/reopen`) {
      this.helper.push(args.slice(1))
      return done(0, `${JSON.stringify(this.helperAnswer)}\n`)
    }
    const found = (bin === 'cswap' && this.cswapAt === 'path') || (bin === `${HOME}/.local/bin/cswap` && this.cswapAt === 'local')
    if (argv[0] !== 'env' || !found) return done(127, '', `env: ${bin}: No such file or directory`)
    this.runs.push(args)
    return this.cswap(args)
  }

  /** The mod's $ on this machine, for calling its /auth functions directly: a
   *  test can't send a model request as the engine does. */
  fake(): EngineInterface {
    const self = this
    return {
      env: { get: async (name: string) => (name === 'HOME' ? HOME : name === 'CLAUDE_CONFIG_DIR' ? self.configDir : self.env[name]) },
      fs: {
        read: async (path: string) => {
          const text = self.files[path]
          if (text === undefined) throw new Error(`${path}: no such file`)
          return text
        },
        write: async (path: string, data: unknown) => {
          self.files[path] = typeof data === 'string' ? data : ''
        },
      },
      process: { run: async (argv: readonly string[]) => self.run([...argv]) },
      store: {
        get: async (key: string) => self.store[key],
        set: async (key: string, value: unknown) => {
          self.store[key] = JSON.parse(JSON.stringify(value))
        },
        delete: async (key: string) => {
          delete self.store[key]
        },
      },
      session: { id: async () => 'session-1', version: async () => ({ version: self.version }), cwd: async () => self.cwd },
      agent: { list: async () => self.agents },
      ui: {
        status: (text: string | undefined) => {
          self.statusLine = text
        },
        toast: (text: string) => {
          self.toasts.push(text)
        },
        log: (text: string) => {
          self.logs.push(text)
        },
      },
      plugin: { name: 'accounts', root: `${HOME}/.claude/mods/accounts` },
    } as unknown as EngineInterface
  }

  /** Where the hook sends a request on: the API, as this machine's answers it. */
  network(): Next<'http.fetch'> {
    const next = async (e: { url: string; init?: { headers?: Record<string, string> } }) => {
      const headers = e.init?.headers ?? {}
      this.sent.push({ url: e.url, auth: headers.authorization ?? headers.Authorization })
      return { value: { status: this.apiStatus, ok: this.apiStatus < 300, headers: {}, text: '' } }
    }
    return Object.assign(next, { origin: { plugin: 'engine', tier: 'core' } }) as unknown as Next<'http.fetch'>
  }

  cswap(args: readonly string[]) {
    const done = (exitCode: number, stdout: string, stderr = '') => ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })
    const ok = (stdout = '') => done(0, stdout)
    const live = this.live()
    const isLive = (s: Saved) => !!live && s.email.toLowerCase() === live.email.toLowerCase() && (s.organizationUuid ?? null) === (live.org ?? null)
    if (args[0] === 'list') {
      // As cswap does: the live account's state comes from the machine's own login, the others' from their slots.
      const accounts = this.saved.map(s => {
        const shown: Saved = { ...s }
        delete shown.creds
        return isLive(s) ? { ...shown, active: true, usageStatus: this.liveCreds === 'dead' ? 'relogin_required' : 'ok' } : shown
      })
      return ok(JSON.stringify({ schemaVersion: 1, accounts }))
    }
    if (args[0] === 'add') {
      // As cswap does: an account it has gets its slot updated in place; a new one gets a slot.
      if (!live) return done(1, '', 'no live login')
      const slot = this.saved.find(isLive)
      if (slot) {
        slot.creds = this.liveCreds
        delete slot.usageStatus
        return ok(`Updated credentials for Account ${slot.number}`)
      }
      const number = Math.max(0, ...this.saved.map(s => s.number)) + 1
      this.saved.push({ number, email: live.email, organizationUuid: live.org, creds: this.liveCreds })
      return ok('added')
    }
    if (args[0] === 'switch') {
      const s = this.saved.find(x => String(x.number) === args[1])
      if (!s) return done(1, '', 'no such account')
      // As cswap does: the login it leaves goes into that account's slot first, when it has one.
      const leaving = this.saved.find(isLive)
      if (leaving) {
        leaving.creds = this.liveCreds
        delete leaving.usageStatus
      }
      this.files[`${HOME}/.claude.json`] = login(s.email, s.organizationUuid)
      this.liveCreds = s.creds ?? `slot-${s.number}`
      return ok(`switched to ${s.email}`)
    }
    return done(2, '', 'unknown')
  }

  /** The engine beneath the mod, for this machine. */
  engine(on: On, artifactUrl = 'https://claude.ai/artifact/AbC123') {
    on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : e.name === 'CLAUDE_CONFIG_DIR' ? this.configDir : undefined }))
    on('fs.read', (_, e) => {
      const text = this.files[e.path]
      return text !== undefined ? { value: text } : { deny: `${e.path}: no such file` }
    })
    on('fs.write', (_, e) => {
      this.files[e.path] = e.text
      return { value: undefined }
    })
    on('process.run', (_, e) => ({ value: this.run([...e.argv]) }))
    on('ui.log', (_, e) => {
      this.logs.push(e.text)
      return { value: undefined }
    })
    on('tool.call', { tool: 'Artifact' }, () => ({ result: { url: artifactUrl, version: '1' } }) as never)
  }
}

const changes = (m: Machine) => m.runs.filter(r => r[0] !== 'list')
const contextOf = (r: unknown) => (r as { context?: string[] }).context ?? []

test('tag puts the alias in the fragment and keeps the rest', () => {
  expect(tag('https://claude.ai/artifact/x', 'gt')).toBe('https://claude.ai/artifact/x#acct=gt')
  expect(tag('https://claude.ai/artifact/x#top', 'gt')).toBe('https://claude.ai/artifact/x#top&acct=gt')
  expect(tag('https://claude.ai/artifact/x#acct=ut', 'gt')).toBe('https://claude.ai/artifact/x#acct=gt')
})

test('the table is read leniently and matched by email, then organization', () => {
  const table = entries(JSON.parse(TABLE))
  expect(table.map(a => a.alias)).toEqual(['ut', 'gt', 'jian', 'sr'])
  expect(entries({ accounts: [{ alias: 'bad alias' }, { email: 'x@y' }] })).toEqual([])
  expect(aliasOf(table, { email: 'ut@example.com', org: UT_ORG })).toBe('ut')
  expect(aliasOf(table, { email: 'ut@example.com', org: 'another-org' })).toBe(null)
  expect(aliasOf(table, { email: 'gt@example.com', org: 'any' })).toBe('gt')
  expect(aliasOf(table, { email: 'nobody@example.com', org: null })).toBe(null)
})

test('a published artifact gets its account tag, for the model and the person', async ($, on) => {
  const m = new Machine('gt@example.com')
  m.engine(on)
  const r = await $.tool.call({ tool: 'Artifact', file_path: '/tmp/page.html' } as never)
  expect(contextOf(r).some(c => c.includes('https://claude.ai/artifact/AbC123#acct=gt'))).toBe(true)
  expect(m.logs).toEqual(['Artifact link for gt: https://claude.ai/artifact/AbC123#acct=gt'])
})

test("a cswap run session's artifacts get its own account's tag", async ($, on) => {
  const m = new Machine('gt@example.com')
  m.ownLogin('ut@example.com', UT_ORG)
  m.engine(on)
  const r = await $.tool.call({ tool: 'Artifact', file_path: '/tmp/page.html' } as never)
  expect(contextOf(r).some(c => c.includes('#acct=ut'))).toBe(true)
})

test('an account missing from the table leaves links untagged and says so once', async ($, on) => {
  const m = new Machine('stranger@example.com')
  m.engine(on)
  const first = await $.tool.call({ tool: 'Artifact', file_path: '/tmp/a.html' } as never)
  await $.tool.call({ tool: 'Artifact', file_path: '/tmp/b.html' } as never)
  expect(contextOf(first)).toEqual([])
  expect(m.logs.length).toBe(1)
  expect(m.logs[0]).toContain("stranger@example.com isn't in")
})

test('reading or listing artifacts adds nothing', async ($, on) => {
  const m = new Machine('gt@example.com')
  m.engine(on)
  const r = await $.tool.call({ tool: 'Artifact', action: 'read', url: 'https://claude.ai/artifact/AbC123' } as never)
  expect(contextOf(r)).toEqual([])
  expect(m.logs).toEqual([])
})

test('/auth-all alone lists the accounts and their state', async ($, on) => {
  const m = new Machine('jian@example.com')
  m.saved = [
    { number: 1, email: 'ut@example.com', organizationUuid: UT_ORG, usageStatus: 'relogin_required' },
    { number: 2, email: 'gt@example.com' },
  ]
  m.engine(on)
  const { text } = await $.command.run(typedAll(''))
  expect(text).toContain('(now jian)')
  expect(text).toMatch(/ut\s+ut@example\.com\s+login expired/)
  expect(text).toMatch(/gt\s+gt@example\.com\s+ready/)
  expect(text).toMatch(/jian\s+jian@example\.com\s+current, not saved in cswap yet/)
  expect(text).toMatch(/sr\s+no email in the account table/)
  expect(text).toContain('run ~/.claude/mods/accounts/signin in a terminal')
  expect(m.runs).toEqual([['list', '--json']])
})

test('/auth-all saves an unsaved login before switching away from it', async ($, on) => {
  const m = new Machine('jian@example.com')
  m.saved = [{ number: 1, email: 'gt@example.com' }]
  m.engine(on)
  const { text } = await $.command.run(typedAll('gt'))
  expect(text).toContain('Saved the current login (jian)')
  expect(text).toContain('Switched this machine to gt')
  expect(changes(m)).toEqual([['add'], ['switch', '1']])
  expect(m.live()?.email).toBe('gt@example.com')
  expect(m.saved.some(s => s.email === 'jian@example.com')).toBe(true)
})

test('/auth-all runs cswap with the session variables unset', async ($, on) => {
  const m = new Machine('gt@example.com')
  m.saved = [{ number: 1, email: 'gt@example.com' }]
  m.engine(on)
  await $.command.run(typedAll(''))
  expect(m.started[0]).toEqual(['env', '-u', 'CLAUDE_CONFIG_DIR', '-u', 'CLAUDE_SECURESTORAGE_CONFIG_DIR', 'cswap', 'list', '--json'])
})

test('/auth-all from a cswap run session switches the machine and says the session stays', async ($, on) => {
  const m = new Machine('gt@example.com')
  m.ownLogin('ut@example.com', UT_ORG)
  m.saved = [
    { number: 1, email: 'gt@example.com' },
    { number: 2, email: 'ut@example.com', organizationUuid: UT_ORG },
    { number: 3, email: 'jian@example.com' },
  ]
  m.engine(on)
  const listed = (await $.command.run(typedAll(''))).text
  expect(listed).toContain('(now gt)')
  expect(listed).toContain('so it stays on ut')
  expect(listed).not.toContain('signin')
  const { text } = await $.command.run(typedAll('jian'))
  expect(text).toContain('Switched this machine to jian')
  expect(text).toContain('so it stays on ut')
  expect(changes(m)).toEqual([['switch', '3']])
  expect(m.live()?.email).toBe('jian@example.com')
})

test('/auth-all finds cswap in ~/.local/bin, and says how to install it when it is nowhere', async ($, on) => {
  const m = new Machine('gt@example.com')
  m.saved = [{ number: 1, email: 'gt@example.com' }, { number: 2, email: 'jian@example.com' }]
  m.cswapAt = 'local'
  m.engine(on)
  expect((await $.command.run(typedAll('jian'))).text).toContain('Switched this machine to jian')
  m.cswapAt = 'none'
  expect((await $.command.run(typedAll('gt'))).text).toContain("cswap isn't installed here (uv tool install claude-swap)")
})

test('/auth-all to an expired or missing login says how to sign in', async ($, on) => {
  const m = new Machine('gt@example.com')
  m.saved = [
    { number: 1, email: 'gt@example.com' },
    { number: 2, email: 'ut@example.com', organizationUuid: UT_ORG, usageStatus: 'relogin_required' },
  ]
  m.engine(on)
  const expiredText = (await $.command.run(typedAll('ut'))).text
  expect(expiredText).toContain('has expired')
  expect(expiredText).toContain('claude auth login --email ut@example.com')
  const missing = (await $.command.run(typedAll('jian'))).text
  expect(missing).toContain("isn't saved on this machine yet")
  // Each time, the current login is saved again first: the sign-in writes over it.
  expect(changes(m)).toEqual([['add'], ['add']])
})

test('/auth-all keeps each new sign-in, so signing in to the next account cannot lose it', async ($, on) => {
  // ut and gt were saved long ago and have expired; the machine is on jian, which cswap doesn't have.
  const m = new Machine('jian@example.com')
  m.saved = [
    { number: 1, email: 'ut@example.com', organizationUuid: UT_ORG, usageStatus: 'relogin_required', creds: 'dead' },
    { number: 2, email: 'gt@example.com', usageStatus: 'relogin_required', creds: 'dead' },
  ]
  m.engine(on)
  expect((await $.command.run(typedAll('ut'))).text).toContain('claude auth login --email ut@example.com')
  m.signIn('ut@example.com', UT_ORG)
  const ut = m.liveCreds
  const saved = (await $.command.run(typedAll('ut'))).text
  expect(saved).toContain('Already on ut')
  expect(saved).toContain('Saved this login in cswap')
  expect((await $.command.run(typedAll('gt'))).text).toContain('claude auth login --email gt@example.com')
  m.signIn('gt@example.com')
  await $.command.run(typedAll('gt'))
  expect((await $.command.run(typedAll('ut'))).text).toContain('Switched this machine to ut')
  expect(m.liveCreds).toBe(ut)
  expect((await $.command.run(typedAll('jian'))).text).toContain('Switched this machine to jian')
  expect(m.liveCreds).toBe('login-0')
})

test('/auth-all to the current account saves its login again; to an unknown one changes nothing', async ($, on) => {
  const m = new Machine('gt@example.com')
  m.saved = [{ number: 1, email: 'gt@example.com' }]
  m.engine(on)
  expect((await $.command.run(typedAll('GT'))).text).toContain('Already on gt')
  expect((await $.command.run(typedAll('nobody'))).text).toContain('no account "nobody"')
  expect(changes(m)).toEqual([['add']])
  expect(m.live()?.email).toBe('gt@example.com')
})

// --- /auth: one session ----------------------------------------------------

/** /auth as typed at the prompt. */
const typedAuth = (args: string) =>
  ({ command: 'auth', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } }) as const

const MESSAGES = 'https://api.anthropic.com/v1/messages?beta=true'
/** What a model request carries on the session's own login. */
const OWN = '[redacted]'

/** A session on machine m, driven as its hooks drive the mod: its commands
 *  (/auth, and /auth-all as `all`), its start, its model requests (`send`, with
 *  the credential as the engine shows it), and a turn's start and end (`begin`,
 *  `end`; `turn` runs one whole, its request passing the hook with `sent`). */
function sessionOn(m: Machine) {
  const st = newSessionState()
  const $ = m.fake()
  const send = (url = MESSAGES, headers: Record<string, string> = { authorization: OWN }) =>
    sessionFetch($, st, { url, init: { method: 'POST', headers: { 'anthropic-beta': 'oauth-2025-04-20', ...headers }, body: '{}' } }, m.network())
  const begin = (turnId = 'turn-1', agentId?: string) => turnStart(st, { turnId, agentId })
  const end = (turnId = 'turn-1', { reason = 'answer', usage = true, agentId }: TurnEnd = {}) =>
    turnEnd($, st, { turnId, agentId, reason, usage: usage ? { inputTokens: 10, outputTokens: 2 } : undefined })
  let turns = 0
  return {
    st,
    auth: (args: string) => authSession($, st, args),
    all: (args: string) => authAll($, args, st),
    start: () => sessionStart($, st),
    send,
    begin,
    end,
    turn: async ({ sent = false, ...how }: TurnEnd & { sent?: boolean } = {}) => {
      const id = `turn-${++turns}`
      begin(id, how.agentId)
      if (sent) await send()
      await end(id, how)
    },
  }
}
type TurnEnd = { reason?: string; usage?: boolean; agentId?: string }

/** jian's machine, with gt and jian saved and the tokens cswap keeps for them. */
function jians() {
  const m = new Machine('jian@example.com')
  m.saved = [{ number: 1, email: 'gt@example.com' }, { number: 2, email: 'jian@example.com' }]
  m.kept = { 'gt@example.com': 'gt-1', 'jian@example.com': 'jian-1' }
  return m
}
const auths = (m: Machine) => m.sent.map(x => x.auth)

test("/auth gives this session's model requests that account's token, and leaves the machine", async () => {
  const m = jians()
  const s = sessionOn(m)
  const r = await s.auth('gt')
  expect(r.text).toContain('This session now runs as gt (gt@example.com); the machine')
  expect(r.text).toContain('stay on jian')
  expect(r.context?.[0]).toContain('"gt" with /auth.')
  await s.send()
  await s.send()
  expect(auths(m)).toEqual(['Bearer gt-1', 'Bearer gt-1'])
  // Asked once, at the command; the requests reuse that token.
  expect(m.asked).toEqual([['gt@example.com']])
  expect(m.statusLine).toBe('Account: gt, this session only (/auth off)')
  expect(m.store).toEqual({ 'session:session-1': { alias: 'gt', email: 'gt@example.com', org: null } })
  expect(m.live()?.email).toBe('jian@example.com')
  expect(changes(m)).toEqual([])
})

test('/auth leaves every other request as it is', async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.auth('gt')
  await s.send('https://api.anthropic.com/api/oauth/usage')
  await s.send('https://example.com/v1/messages')
  await s.send(MESSAGES, { 'x-api-key': OWN })
  expect(auths(m)).toEqual([OWN, OWN, undefined])
})

test('a session without /auth sends its requests as they are', async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.start()
  await s.send()
  expect(auths(m)).toEqual([OWN])
  expect(m.asked).toEqual([])
  expect(m.statusLine).toBe(undefined)
})

test("/auth off puts the session back on the machine's login", async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.auth('gt')
  expect((await s.auth('off')).text).toContain("back on the machine's login (jian); it ran as gt")
  await s.send()
  expect(auths(m)).toEqual([OWN])
  expect(m.statusLine).toBe(undefined)
  expect(m.store).toEqual({})
  expect((await s.auth('')).text).toContain('Claude accounts on this machine (now jian)')
  expect((await s.auth('')).text).not.toContain('on its own')
  expect((await s.auth('off')).text).toContain("already runs on the machine's login (jian)")
})

test('a resumed session keeps its account', async () => {
  const m = jians()
  m.store = { 'session:session-1': { alias: 'gt', email: 'gt@example.com', org: null } }
  const s = sessionOn(m)
  await s.start()
  expect(m.statusLine).toBe('Account: gt, this session only (/auth off)')
  await s.send()
  expect(auths(m)).toEqual(['Bearer gt-1'])
  expect((await s.auth('')).text).toContain('This session runs as gt on its own (/auth)')
})

test('while the machine is on that account the requests keep their own login; the session stays on it after', async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.auth('gt')
  // The machine moves to gt, so Claude Code holds that login: the requests keep their own.
  expect((await s.all('gt')).text).toContain('This session runs as gt on its own (/auth)')
  await s.send()
  // And back to jian: the session stays on gt.
  await s.all('jian')
  await s.send()
  expect(auths(m)).toEqual([OWN, 'Bearer gt-1'])
  expect(m.live()?.email).toBe('jian@example.com')
})

test("/auth to the session's own account keeps it there when the machine switches", async () => {
  const m = jians()
  const s = sessionOn(m)
  expect((await s.auth('jian')).text).toContain('This session stays on jian (jian@example.com) from now on')
  expect(m.asked).toEqual([])
  await s.send()
  await s.all('gt')
  await s.send()
  expect(auths(m)).toEqual([OWN, 'Bearer jian-1'])
})

test('a token the API refuses is refreshed once', async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.auth('gt')
  m.apiStatus = 401
  await s.send()
  m.apiStatus = 200
  await s.send()
  await s.send()
  expect(auths(m)).toEqual(['Bearer gt-1', 'Bearer gt-2', 'Bearer gt-2'])
  expect(m.asked).toEqual([['gt@example.com'], ['gt@example.com', '--refresh']])
})

test('requests at once wait on one ask', async () => {
  const m = jians()
  const s = sessionOn(m)
  m.store = { 'session:session-1': { alias: 'gt', email: 'gt@example.com', org: null } }
  await s.start()
  await Promise.all([s.send(), s.send(), s.send()])
  expect(auths(m)).toEqual(['Bearer gt-1', 'Bearer gt-1', 'Bearer gt-1'])
  expect(m.asked.length).toBe(1)
})

test('a login that is gone puts the session back on its own and says so', async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.auth('gt')
  m.apiStatus = 401
  await s.send()
  m.apiStatus = 200
  m.tokenFails['gt@example.com'] = { error: 'its saved login has expired', dead: true }
  await s.send()
  await s.send()
  expect(auths(m)).toEqual(['Bearer gt-1', OWN, OWN])
  expect(m.toasts).toEqual([
    "This session is back on its own login: gt's token can't be had here (its saved login has expired). To sign gt in again, run ~/.claude/mods/accounts/signin gt in a terminal on this machine.",
  ])
  expect(m.statusLine).toBe(undefined)
  expect(m.store).toEqual({})
})

test("a token that can't be had this time keeps the account chosen, and isn't asked for again at once", async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.auth('gt')
  m.apiStatus = 401
  await s.send()
  m.apiStatus = 200
  m.tokenFails['gt@example.com'] = { error: 'consume-busy' }
  await s.send()
  await s.send()
  expect(auths(m)).toEqual(['Bearer gt-1', OWN, OWN])
  expect(m.asked.length).toBe(2)
  expect(m.toasts).toEqual(["For a minute this session runs on its own login: gt's token couldn't be had (consume-busy)."])
  expect(m.statusLine).toBe('Account: gt, this session only (/auth off)')
})

test('/auth to an unknown, unsigned or expired account changes nothing', async () => {
  const m = new Machine('jian@example.com')
  m.saved = [
    { number: 1, email: 'jian@example.com' },
    { number: 2, email: 'ut@example.com', organizationUuid: UT_ORG, usageStatus: 'relogin_required' },
  ]
  const s = sessionOn(m)
  expect((await s.auth('nobody')).text).toContain('no account "nobody". Accounts: ut, gt, jian, sr.')
  expect((await s.auth('gt')).text).toContain("gt isn't signed in on this machine yet. To sign it in, run ~/.claude/mods/accounts/signin gt")
  expect((await s.auth('ut')).text).toContain("ut's login saved on this machine has expired")
  m.saved.push({ number: 3, email: 'gt@example.com' })
  expect((await s.auth('gt')).text).toContain("Not switching: gt's token couldn't be had (cswap has no login saved for it here)")
  await s.send()
  expect(auths(m)).toEqual([OWN])
  expect(m.statusLine).toBe(undefined)
  expect(m.store).toEqual({})
})

test('./token runs from the mod folder with the session variables unset, and /auth-all lists the session on its own', async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.auth('GT')
  expect(m.started.find(a => a.includes('python3'))).toEqual([...UNSET, 'python3', `${HOME}/.claude/mods/accounts/token`, 'gt@example.com'])
  expect((await s.all('')).text).toContain('This session runs as gt on its own (/auth)')
})

test('the registered /auth and /auth-all answer at the prompt', async ($, on) => {
  const m = jians()
  m.engine(on)
  const { text } = (await $.command.run(typedAuth(''))) as { text: string }
  expect(text).toContain('Claude accounts on this machine (now jian)')
  expect(text).toContain('/auth <alias> switches this session to that account; /auth-all <alias> switches the whole machine.')
  expect(((await $.command.run(typedAll(''))) as { text: string }).text).toBe(text)
})

/** What a session says when this build won't run it as gt, and how to reopen it as gt. */
const REOPEN = 'cd /home/me/proj && cswap run 1 --share-history -- --resume session-1'
const BLIND = blindKey('2.1.353')
/** The machine's mark of that build, which every session on it reads. */
const MARK = `${HOME}/${blindFile('2.1.353')}`

test("a turn whose model requests skip the hook marks this build, drops the account, and says how to reopen the session as it", async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.auth('gt')
  expect(m.statusLine).toBe('Account: gt, this session only (/auth off)')
  await s.turn()
  expect(m.statusLine).toBe(undefined)
  expect(m.store).toEqual({ [BLIND]: true })
  expect(m.files[MARK]).toContain('Claude Code 2.1.353')
  // One transcript line each: a transcript line shows no line breaks.
  expect(m.logs.length).toBe(4)
  const said = m.logs
  expect(said[0]).toBe(
    "/auth gt didn't take: this build of Claude Code no longer lets a mod change its model requests, so this session kept running as jian. /auth gt is off now.",
  )
  expect(said[1]).toBe('To run this conversation alone as gt: /exit, then run this in a terminal on this machine:')
  expect(said[2]).toBe(REOPEN)
  expect(said[3]).toBe(
    'It opens signed in as gt: trust the folder if asked. If it says the session belongs to another account, choose "Copy to gt@example.com … and continue", then Continue: the copy runs as gt, and the original stays as it was. /auth-all gt switches the whole machine instead.',
  )
  expect(m.toasts).toEqual(["/auth gt didn't take: this session runs as jian. The lines in the transcript say how to run it as gt."])
  // Judged once: the next turns say nothing more.
  await s.turn()
  expect(m.logs.length).toBe(4)
})

test('on a marked build /auth refuses at once, keeps nothing and asks for no token', async () => {
  const m = jians()
  m.store = { [BLIND]: true }
  const s = sessionOn(m)
  await s.start()
  const r = await s.auth('gt')
  expect(r.text.split('\n').slice(0, 2)).toEqual([
    "/auth gt can't switch a running session in this build of Claude Code (2.1.353): its model requests no longer pass a mod's hooks.",
    "This session doesn't run in an hc terminal, so by hand:",
  ])
  expect(r.text).toContain(REOPEN)
  expect(r.context?.[0]).toContain('which this build of Claude Code can\'t do in place; the session stays on "jian"')
  expect(m.helper).toEqual([])
  expect(m.store).toEqual({ [BLIND]: true })
  expect(m.statusLine).toBe(undefined)
  expect(m.asked).toEqual([])
  expect((await s.auth('jian')).text).toBe('This session already runs as jian (jian@example.com).')
  expect((await s.auth('')).text).toContain("/auth <alias> reopens this conversation signed in as that account (this build of Claude Code can't switch a running session in place)")
})

test("a session started on a marked build drops the account it kept, and says so", async () => {
  const m = jians()
  m.store = { [BLIND]: true, 'session:session-1': { alias: 'gt', email: 'gt@example.com', org: null } }
  const s = sessionOn(m)
  await s.start()
  expect(m.store).toEqual({ [BLIND]: true })
  expect(m.statusLine).toBe(undefined)
  expect(m.logs[0]).toContain("/auth gt didn't take")
  expect(m.logs).toContain(REOPEN)
})

test('another build of Claude Code is judged afresh', async () => {
  const m = jians()
  m.store = { [blindKey('2.1.347')]: true }
  const s = sessionOn(m)
  await s.start()
  expect((await s.auth('gt')).text).toContain('This session now runs as gt')
})

test("a session with a config folder of its own, a reopened copy's, knows the build from the machine's mark", async () => {
  const m = jians()
  // A copy reopened as gt: cswap's profile, whose $.store has never heard of this build.
  m.ownLogin('gt@example.com')
  m.files[MARK] = 'marked by a session on the machine\'s own folder'
  m.env = { HC_TERMINAL_ID: 't7' }
  const s = sessionOn(m)
  await s.start()
  const r = await s.auth('jian')
  expect(r.text.split('\n')[0]).toBe('Reopening this session as jian: in a moment it closes, and this terminal opens it again signed in as jian (jian@example.com).')
  expect(m.helper[0]?.slice(0, 6)).toEqual(['--terminal', 't7', '--session', 'session-1', '--config-dir', `${HOME}/.claude-swap-backup/sessions/x`])
  expect(m.asked).toEqual([])
  expect(m.statusLine).toBe(undefined)
  expect((await s.auth('')).text).toContain('/auth <alias> reopens this conversation signed in as that account')
})

test('a mark made after the session started counts at its next /auth', async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.start()
  m.files[MARK] = 'marked by another session'
  expect((await s.auth('gt')).text).toContain("can't switch a running session")
  expect(m.asked).toEqual([])
  expect(m.store).toEqual({})
})

test("a mark kept in this folder's store alone goes to the machine's file", async () => {
  const m = jians()
  m.store = { [BLIND]: true }
  await sessionOn(m).start()
  expect(m.files[MARK]).toContain('Claude Code 2.1.353')
  // Another build's mark stays its own.
  const n = jians()
  n.store = { [blindKey('2.1.347')]: true }
  await sessionOn(n).start()
  expect(Object.keys(n.files).filter(f => f.includes('/blind/'))).toEqual([])
})

test('a session whose own login is that account follows the machine again, and is told so', async () => {
  const m = jians()
  m.store = { [BLIND]: true, 'session:session-1': { alias: 'jian', email: 'jian@example.com', org: null } }
  const s = sessionOn(m)
  await s.start()
  expect(m.store).toEqual({ [BLIND]: true })
  expect(m.logs).toEqual([
    "This session runs as jian, but this build of Claude Code can't keep it there when the machine switches (its model requests no longer pass a mod's hooks), so /auth jian is off: the session follows the machine's login again.",
  ])
  expect(m.toasts).toEqual([])
})

test('a turn that ended on an API error drops the account but marks this process alone', async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.auth('gt')
  await s.turn({ reason: 'error', usage: false })
  expect(m.store).toEqual({})
  expect(m.files[MARK]).toBe(undefined)
  expect(m.logs[0]).toContain("/auth gt didn't take")
  expect((await s.auth('gt')).text).toContain("can't switch a running session")
  // Another session judges for itself.
  expect((await sessionOn(m).auth('gt')).text).toContain('This session now runs as gt')
})

test('a session without /auth marks the build quietly, so /auth refuses at once', async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.turn()
  expect(m.store).toEqual({ [BLIND]: true })
  expect(m.files[MARK]).toContain('Claude Code 2.1.353')
  expect(m.logs).toEqual([])
  expect(m.toasts).toEqual([])
  expect((await s.auth('gt')).text).toContain("can't switch a running session")
})

test("subagents' turns, a turn heard only at its end, and an interrupted turn prove nothing", async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.auth('gt')
  await s.turn({ agentId: 'agent-1' })
  await s.end('turn-from-before-a-reload')
  await s.turn({ reason: 'aborted', usage: false })
  await s.turn({ reason: 'answer', usage: false })
  expect(m.statusLine).toBe('Account: gt, this session only (/auth off)')
  expect(m.store).toEqual({ 'session:session-1': { alias: 'gt', email: 'gt@example.com', org: null } })
  expect(m.logs).toEqual([])
})

test('requests that go to a gateway or a cloud provider prove nothing', async () => {
  const away: Record<string, string>[] = [{ ANTHROPIC_BASE_URL: 'https://gateway.example.com' }, { CLAUDE_CODE_USE_BEDROCK: '1' }]
  for (const env of away) {
    const m = jians()
    m.env = env
    const s = sessionOn(m)
    await s.auth('gt')
    await s.turn()
    expect(m.store).toEqual({ 'session:session-1': { alias: 'gt', email: 'gt@example.com', org: null } })
    expect(m.logs).toEqual([])
  }
  const m = jians()
  m.env = { ANTHROPIC_BASE_URL: 'https://api.anthropic.com', CLAUDE_CODE_USE_BEDROCK: '0' }
  const s = sessionOn(m)
  await s.turn()
  expect(m.store).toEqual({ [BLIND]: true })
})

test('a turn whose requests passed the hook keeps the account', async () => {
  const m = jians()
  const s = sessionOn(m)
  await s.auth('gt')
  await s.turn({ sent: true })
  await s.turn()
  expect(auths(m)).toEqual(['Bearer gt-1'])
  expect(m.statusLine).toBe('Account: gt, this session only (/auth off)')
  expect(m.store).toEqual({ 'session:session-1': { alias: 'gt', email: 'gt@example.com', org: null } })
  expect(m.toasts).toEqual([])
  expect(m.logs).toEqual([])
})

test('the reopen command names the email where cswap has no slot number to give', async () => {
  const m = jians()
  m.store = { [BLIND]: true }
  m.cswapAt = 'none'
  // /auth itself needs cswap; the steps alone fall back to the email.
  const steps = await reopenSteps(m.fake(), 'gt', 'gt@example.com', null)
  expect(steps[1]).toBe('  cd /home/me/proj && cswap run gt@example.com --share-history -- --resume session-1')
})

// --- Reopening the session as another account, on a marked build -----------------------

/** jian's machine on a marked build, in hc terminal t9. */
function inTerminal() {
  const m = jians()
  m.store = { [BLIND]: true }
  m.env = { HC_TERMINAL_ID: 't9' }
  return m
}
const HELPER = ['--terminal', 't9', '--session', 'session-1', '--config-dir', '/home/me/.claude']

test('in an hc terminal, /auth has ./reopen close the session and open it again as that account, its questions left to the person', async () => {
  const m = inTerminal()
  const s = sessionOn(m)
  await s.start()
  const r = await s.auth('gt')
  expect(m.helper).toEqual([[...HELPER, '--slot', '1']])
  const said = r.text.split('\n')
  expect(said[0]).toBe('Reopening this session as gt: in a moment it closes, and this terminal opens it again signed in as gt (gt@example.com).')
  expect(said[1]).toBe(
    'Claude Code asks there first, and the answers are yours: trust the folder if asked; if it says the session belongs to another account, choose "Copy to gt@example.com … and continue", then Continue. The copy gets a new session id, and the original stays with jian.',
  )
  expect(said[2]).toBe("The conversation, files Claude read included, then goes to that account, whose organization's admins may be able to read it.")
  expect(said[3]).toBe("If it doesn't open, ~/.cache/claude-accounts/reopen.log says why.")
  // No note for the model: the session closes, and a note left last comes back answered by a placeholder.
  expect(r.context).toBe(undefined)
  // Nothing kept, no token asked: the copy has a login of its own.
  expect(m.store).toEqual({ [BLIND]: true })
  expect(m.statusLine).toBe(undefined)
  expect(m.asked).toEqual([])
})

test('a message after the alias is left to the person where the session reopens', async () => {
  const m = inTerminal()
  const s = sessionOn(m)
  await s.start()
  const r = await s.auth('GT  carry on with the plan,\nstep 2')
  expect(m.helper).toEqual([[...HELPER, '--slot', '1']])
  expect(r.text).toContain("Send your message once it's back: carry on with the plan,")
})

test("when ./reopen can't, /auth gives its reason and the steps by hand", async () => {
  const m = inTerminal()
  m.helperAnswer = { error: 'it still runs a command in the background (sleep 90), which reopening would stop: wait for it or stop it, then /auth again' }
  const s = sessionOn(m)
  await s.start()
  const said = (await s.auth('gt')).text.split('\n')
  expect(said[1]).toBe(
    "It can't reopen this session by itself: it still runs a command in the background (sleep 90), which reopening would stop: wait for it or stop it, then /auth again, so by hand:",
  )
  expect(said).toContain(`  ${REOPEN}`)
})

test('/auth waits for the turn and the agents at work, which closing the session would end', async () => {
  const m = inTerminal()
  const s = sessionOn(m)
  await s.start()
  s.begin('turn-9')
  expect((await s.auth('gt')).text).toBe('This session is in the middle of a turn: /auth gt again once it ends (Esc stops it).')
  await s.end('turn-9')
  m.agents = [
    { id: 'a1', description: 'scan the repo', type: 'Explore', status: 'running' },
    { id: 'a2', description: 'idle mate', type: 'teammate', status: 'idle' },
  ]
  expect((await s.auth('gt')).text).toBe(
    "An agent is still at work in this session (scan the repo), and reopening it as gt would end it: /auth gt again once they're done, or stop them first.",
  )
  expect(m.helper).toEqual([])
  m.agents = [{ id: 'a1', description: 'scan the repo', type: 'Explore', status: 'completed' }]
  await s.auth('gt')
  expect(m.helper.length).toBe(1)
})

test('a background session, or one outside hc, gets the steps by hand; they start where it was launched', async () => {
  const m = inTerminal()
  m.env = { HC_TERMINAL_ID: 't9', CLAUDE_JOB_DIR: '/home/me/.claude/jobs/abc', PWD: '/home/me/launched here' }
  const s = sessionOn(m)
  await s.start()
  const said = (await s.auth('gt')).text.split('\n')
  expect(said[1]).toBe('A background session has no terminal of its own, so by hand:')
  expect(said[3]).toBe("  cd '/home/me/launched here' && cswap run 1 --share-history -- --resume session-1")
  expect(m.helper).toEqual([])
})

test('a dropped choice in an hc terminal says /auth again reopens the session', async () => {
  const m = inTerminal()
  m.store = { [BLIND]: true, 'session:session-1': { alias: 'gt', email: 'gt@example.com', org: null } }
  const s = sessionOn(m)
  await s.start()
  expect(m.logs).toEqual([
    "/auth gt didn't take: this build of Claude Code no longer lets a mod change its model requests, so this session kept running as jian. /auth gt is off now.",
    '/auth gt again reopens this conversation as gt: it closes, and this terminal opens it again signed in as gt.',
  ])
  expect(m.helper).toEqual([])
})

test('where /auth switches in place, a message after the alias is sent once the answer shows', async () => {
  const m = jians()
  m.env = { HC_TERMINAL_ID: 't9' }
  const s = sessionOn(m)
  const r = await s.auth('gt go on')
  expect(r.text).toContain('This session now runs as gt (gt@example.com)')
  expect(r.text).toContain('Then it gets your message: go on')
  expect(m.helper).toEqual([['--send-only', ...HELPER, '--then', 'go on']])
  expect(m.statusLine).toBe('Account: gt, this session only (/auth off)')
  m.env = {}
  expect((await sessionOn(m).auth('gt go on')).text).toContain("Your message wasn't sent (this session doesn't run in an hc terminal): send it yourself.")
})
