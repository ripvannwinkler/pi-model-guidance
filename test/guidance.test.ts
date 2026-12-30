/**
 * Tests for pi-model-guidance. Two layers:
 *
 *   core  — glob matching, loading and ordering, driven directly.
 *   wire  — the extension factory mounted against a stub `pi`, so the
 *           before_agent_start section and the /model-guidance command are
 *           exercised without a running harness.
 *
 * Run: npm test  (node --experimental-strip-types --test test/*.test.ts)
 */

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { globToRegExp, guidanceDir, guidanceText, loadGuidance, matchesModel } from '../src/guidance.ts'
import modelGuidanceExtension from '../src/index.ts'

function tempDir(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'pi-model-guidance-'))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  return dir
}

const MISTRAL = {
  id: 'bas-mistral-5-nano-mxfp4-mm-gpu0-1',
  name: 'Mistral 5 Nano Preview MXFP4 (Basalt, GPU 0-1)',
  provider: 'basalt',
}

test('glob: * and ? match, other characters are literal', () => {
  assert.equal(globToRegExp('bas-mistral-*').test('bas-mistral-5-nano'), true)
  assert.equal(globToRegExp('bas-mistral-*').test('bas-qwen'), false)
  assert.equal(globToRegExp('a?c').test('abc'), true)
  assert.equal(globToRegExp('a?c').test('ac'), false)
  assert.equal(globToRegExp('qwen3.8-27b').test('qwen3X8-27b'), false)
  assert.equal(globToRegExp('qwen3.8-27b').test('qwen3.8-27b'), true)
  assert.equal(globToRegExp('a+b').test('a+b'), true)
  assert.equal(globToRegExp('a+b').test('aab'), false)
})

test('models: pattern matches the id or the display name, case-insensitively', () => {
  assert.equal(matchesModel('bas-mistral-5-nano-mxfp4-mm-gpu0-1', MISTRAL), true)
  assert.equal(matchesModel('bas-mistral-5-nano-*', MISTRAL), true)
  assert.equal(matchesModel('Mistral 5 Nano Preview*', MISTRAL), true)
  assert.equal(matchesModel('mistral 5 nano preview*', MISTRAL), true)
  assert.equal(matchesModel('bas-qwen*', MISTRAL), false)
})

test('load: missing directory means no guidance and no problems', () => {
  const dir = join(tempDir(), 'does-not-exist')
  assert.deepEqual(loadGuidance(dir, MISTRAL), { matches: [], problems: [] })
  assert.equal(guidanceText(dir, MISTRAL), '')
})

test('load: exact name sorts ahead of patterns; the rest in file-name order', () => {
  const dir = tempDir({
    'bas-mistral-5-nano-*.md': 'GLOB',
    'bas-mistral-5-nano-mxfp4-mm-gpu0-1.md': 'EXACT',
    '*-gpu0-1.md': 'BROAD',
    'bas-qwen*': 'not markdown',
    'other-model.md': 'OTHER',
    '.hidden.md': 'HIDDEN',
  })
  assert.equal(guidanceText(dir, MISTRAL), 'EXACT\n\nBROAD\n\nGLOB')
  const patterns = loadGuidance(dir, MISTRAL).matches.map((match) => match.pattern)
  assert.deepEqual(patterns, [
    'bas-mistral-5-nano-mxfp4-mm-gpu0-1',
    '*-gpu0-1',
    'bas-mistral-5-nano-*',
  ])
  const files = loadGuidance(dir, MISTRAL).matches.map((match) => match.file)
  assert.equal(files[0], join(dir, 'bas-mistral-5-nano-mxfp4-mm-gpu0-1.md'))
})

test('load: empty and whitespace-only files are skipped', () => {
  const dir = tempDir({ 'bas-mistral-*.md': '', 'bas-mistral-5-*.md': '  \n\t\n', 'bas-mistral-5-n*.md': 'TEXT\n' })
  const { matches, problems } = loadGuidance(dir, MISTRAL)
  assert.deepEqual(problems, [])
  assert.equal(matches.length, 1)
  assert.equal(matches[0].text, 'TEXT')
})

test('load: an unreadable match is reported as a problem, not thrown', () => {
  const dir = tempDir()
  mkdirSync(join(dir, 'bas-mistral-*.md'))
  const { matches, problems } = loadGuidance(dir, MISTRAL)
  assert.equal(matches.length, 0)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /cannot read .*bas-mistral-\*\.md/)
})

test('dir: $PI_MODEL_GUIDANCE_DIR wins over the default', () => {
  const previous = process.env.PI_MODEL_GUIDANCE_DIR
  process.env.PI_MODEL_GUIDANCE_DIR = '/tmp/custom-guidance'
  try {
    assert.equal(guidanceDir(), '/tmp/custom-guidance')
  } finally {
    if (previous === undefined) delete process.env.PI_MODEL_GUIDANCE_DIR
    else process.env.PI_MODEL_GUIDANCE_DIR = previous
  }
})

function mount(dir: string) {
  const handlers = new Map<string, Function[]>()
  const commands = new Map<string, (args: string, ctx: any) => unknown>()
  const notifications: { message: string; level: string }[] = []
  const pi = {
    on: (name: string, fn: Function) => {
      if (!handlers.has(name)) handlers.set(name, [])
      handlers.get(name)!.push(fn)
    },
    registerCommand: (name: string, options: any) => {
      commands.set(name, options.handler)
    },
  }
  process.env.PI_MODEL_GUIDANCE_DIR = dir
  modelGuidanceExtension(pi as any)
  const ctx = {
    ui: { notify: (message: string, level: string) => { notifications.push({ message, level }) } },
  }

  const emit = async (name: string, event: any, context: any) => {
    for (const fn of handlers.get(name) ?? []) await fn(event, context)
    return event
  }

  const start = async (model: any) => {
    const event = await emit('before_agent_start', { systemPromptOptions: { sections: {}, model } }, { ...ctx, model })
    return event.systemPromptOptions.sections
  }

  return { notifications, emit, start, command: commands.get('model-guidance')!, ctx }
}

test('wire: sets the section for a matching model and removes it for another', async () => {
  const dir = tempDir({ 'bas-mistral-5-nano-*.md': 'Keep private reasoning short.' })
  const mounted = mount(dir)
  assert.equal((await mounted.start(MISTRAL)).model_guidance, 'Keep private reasoning short.')
  assert.equal((await mounted.start(MISTRAL)).model_guidance, 'Keep private reasoning short.')
  const other = await mounted.start({ id: 'bas-qwen38-27b', name: 'Qwen 3.8 27B', provider: 'basalt' })
  assert.equal('model_guidance' in other, false)
})

test('wire: a run without systemPromptOptions is a no-op', async () => {
  const dir = tempDir({ 'bas-mistral-*.md': 'TEXT' })
  const mounted = mount(dir)
  assert.doesNotThrow(() => mounted.emit('before_agent_start', {}, mounted.ctx))
})

test('wire: /model-guidance reports the applied files; a read problem warns once per session', async () => {
  const dir = tempDir({ 'bas-mistral-5-nano-*.md': 'TEXT' })
  mkdirSync(join(dir, 'bas-mistral-5-nano-mxfp4-mm-gpu0-1.md'))
  const mounted = mount(dir)
  mounted.command('', { ...mounted.ctx, model: MISTRAL })
  const message = mounted.notifications.at(-1)!
  assert.equal(message.level, 'warning')
  assert.match(message.message, /applies: bas-mistral-5-nano-\*\.md \(4 chars\)/)
  assert.match(message.message, /problem: cannot read/)
  assert.match(message.message, /dir:/)

  const before = mounted.notifications.length
  await mounted.start(MISTRAL)
  await mounted.start(MISTRAL)
  const warnings = mounted.notifications.slice(before).filter((notice) => notice.level === 'warning')
  assert.equal(warnings.length, 1)
})
