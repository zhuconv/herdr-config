// A new session's name: asked of the model once per prompt while it has none, for the person's
// first prompts only, and made a noun phrase of two to five English words.
import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import { asName, gist, NAME_MAX as MAX, NAME_WORDS as WORDS } from '../hooks/register'

const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

/** The engine beneath: `turns` prompts so far, the model answering `reply`, no settings hook;
 *  what the model was asked. */
function engine(on: On, turns: number, reply: string | null) {
  const asked: string[] = []
  on('classic.UserPromptSubmit', () => ({}))
  on('session.turns', () => ({ value: turns }))
  on('model.complete', (_, e) => {
    asked.push(String(e.prompt))
    return {
      value:
        reply === null
          ? { isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded', usage }
          : { isAnswered: true, text: reply, usage },
    }
  })
  return asked
}

test('a new session takes the name the model gives its first message', async ($, on) => {
  const asked = engine(on, 0, 'OAuth token retry')
  const r = await $.classic.UserPromptSubmit({
    prompt: '<hc from=gpu1/t4>Fix the OAuth token refresh: it retries forever</hc>',
    source: 'user',
  })
  expect(r.sessionTitle).toBe('OAuth token retry')
  expect(asked).toHaveLength(1)
  expect(asked[0]).toContain('Fix the OAuth token refresh')
  expect(asked[0]).not.toContain('<hc')
})

test('a prompt with no source (older payloads) counts as the person’s', async ($, on) => {
  engine(on, 1, 'Report page CSV export')
  const r = await $.classic.UserPromptSubmit({ prompt: 'Add a CSV export to the report page' })
  expect(r.sessionTitle).toBe('Report page CSV export')
})

test('a session with a name keeps it, and the model is not asked', async ($, on) => {
  const asked = engine(on, 0, 'Something else')
  const r = await $.classic.UserPromptSubmit({ prompt: 'Rewrite the intro', source: 'user', session_title: 'paper' })
  expect(r.sessionTitle).toBeUndefined()
  expect(asked).toHaveLength(0)
})

test('a peer’s message, a wakeup or a -p run names nothing', async ($, on) => {
  const asked = engine(on, 0, 'OAuth token retry')
  for (const source of ['system', 'sdk', 'loop_wakeup'] as const) {
    const r = await $.classic.UserPromptSubmit({ prompt: 'Fix the OAuth token refresh', source })
    expect(r.sessionTitle).toBeUndefined()
  }
  expect(asked).toHaveLength(0)
})

test('three prompts in, a session still unnamed stays so', async ($, on) => {
  const asked = engine(on, 3, 'OAuth token retry')
  const r = await $.classic.UserPromptSubmit({ prompt: 'Now the logout path too', source: 'user' })
  expect(r.sessionTitle).toBeUndefined()
  expect(asked).toHaveLength(0)
})

test('no task yet, a failed call or a bare "ok" names nothing', async ($, on) => {
  const none = engine(on, 0, 'None.')
  expect((await $.classic.UserPromptSubmit({ prompt: 'hello there', source: 'user' })).sessionTitle).toBeUndefined()
  expect(none).toHaveLength(1)
  expect((await $.classic.UserPromptSubmit({ prompt: 'ok', source: 'user' })).sessionTitle).toBeUndefined()
  expect(none).toHaveLength(1)
})

test('a failed call leaves the session unnamed', async ($, on) => {
  engine(on, 0, null)
  const r = await $.classic.UserPromptSubmit({ prompt: 'Fix the OAuth token refresh', source: 'user' })
  expect(r.sessionTitle).toBeUndefined()
})

test('the answer becomes a name of at most WORDS words and MAX characters', () => {
  expect(asName('Name: `CSV Export`')).toBe('CSV Export')
  expect(asName('**GPU OOM in trainer**\nbecause the run dies')).toBe('GPU OOM in trainer')
  expect(asName('"OAuth token retry."')).toBe('OAuth token retry')
  expect(asName('diagram drawing skills')).toBe('Diagram drawing skills')
  expect(asName('CSV\texport')).toBe('CSV export')
  expect(asName('none')).toBeNull()
  expect(asName('None.')).toBeNull()
  expect(asName('Drawing skills and diagram types research')).toBe('Drawing skills and diagram types')
  const long = asName('Distributed training checkpoint resume implementation details') ?? ''
  expect(long.split(' ').length <= WORDS && long.length <= MAX).toBe(true)
  expect(long).toBe('Distributed training checkpoint resume')
  expect(asName('Supercalifragilisticexpialidocious'.repeat(2))?.length).toBe(MAX)
})

test('what is named leaves out reminders and hc’s envelope', () => {
  expect(gist('<system-reminder>x</system-reminder><hc from=a/t1>do it</hc>')).toBe('do it')
})
