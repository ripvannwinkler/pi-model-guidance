/**
 * Pure matching logic for pi-model-guidance: which Markdown files apply to a
 * model, and what their combined text is.
 *
 * Files live in the guidance directory — `$PI_MODEL_GUIDANCE_DIR`, else
 * `~/.pi/agent/model-guidance`. Each `*.md` file's base name is a glob pattern
 * tested, case-insensitively, against the model's id and its display name:
 *
 *   bas-mistral-5-nano-mxfp4-mm-gpu0-1.md   that model only
 *   bas-mistral-5-nano-*.md                 every alias with that prefix
 *   basalt-qwen38-27b*.md                   any Qwen 3.8 27B alias
 *
 * Every matching file applies. An exact name sorts ahead of a pattern, and
 * files otherwise apply in file-name order, joined by a blank line.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface ModelIdentity {
  id: string
  name?: string
  provider?: string
}

export interface GuidanceMatch {
  /** Pattern as written, without the `.md` suffix. */
  pattern: string
  /** Resolved path of the file. */
  file: string
  /** File text, trimmed; empty files are not returned. */
  text: string
}

export interface GuidanceResult {
  matches: GuidanceMatch[]
  /** Matched or listed files that could not be read. */
  problems: string[]
}

/** The guidance directory: `$PI_MODEL_GUIDANCE_DIR` or `~/.pi/agent/model-guidance`. */
export function guidanceDir(): string {
  const fromEnv = process.env.PI_MODEL_GUIDANCE_DIR
  return fromEnv && fromEnv.length > 0 ? fromEnv : join(homedir(), '.pi', 'agent', 'model-guidance')
}

/** Compile a file-name pattern to a case-insensitive full-string regexp: `*` is any run, `?` one character. */
export function globToRegExp(pattern: string): RegExp {
  let out = ''
  for (const ch of pattern) {
    if (ch === '*') out += '.*'
    else if (ch === '?') out += '.'
    else out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${out}$`, 'i')
}

/** True when the pattern names the model's id or its display name. */
export function matchesModel(pattern: string, model: ModelIdentity): boolean {
  const re = globToRegExp(pattern)
  if (model.id && re.test(model.id)) return true
  return Boolean(model.name && re.test(model.name))
}

/** True when the pattern has no wildcard — it names exactly one id or display name. */
function isExact(pattern: string): boolean {
  return !pattern.includes('*') && !pattern.includes('?')
}

/**
 * Read the guidance directory and return the files that apply to `model`, in the
 * order they are appended. A missing directory is not an error: it means no guidance.
 */
export function loadGuidance(dir: string, model: ModelIdentity): GuidanceResult {
  let filenames: string[]
  try {
    filenames = readdirSync(dir).filter((name) => name.endsWith('.md') && !name.startsWith('.'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { matches: [], problems: [] }
    return { matches: [], problems: [`cannot read ${dir}: ${String(error)}`] }
  }

  const matched = filenames
    .map((filename) => ({ filename, pattern: filename.slice(0, -'.md'.length) }))
    .filter(({ pattern }) => matchesModel(pattern, model))
    .sort((a, b) => {
      const exact = Number(isExact(a.pattern)) - Number(isExact(b.pattern))
      return exact !== 0 ? -exact : a.filename.localeCompare(b.filename)
    })

  const matches: GuidanceMatch[] = []
  const problems: string[] = []
  for (const { filename, pattern } of matched) {
    const file = join(dir, filename)
    try {
      const text = readFileSync(file, 'utf8').trim()
      if (text.length > 0) matches.push({ pattern, file, text })
    } catch (error) {
      problems.push(`cannot read ${file}: ${String(error)}`)
    }
  }
  return { matches, problems }
}

/** The combined text for a model, or `''` when nothing matches. */
export function guidanceText(dir: string, model: ModelIdentity): string {
  return loadGuidance(dir, model).matches.map((match) => match.text).join('\n\n')
}
