/**
 * pi-model-guidance — append model-specific guidance to the pi system prompt.
 *
 * Drop a Markdown file into the guidance directory (`$PI_MODEL_GUIDANCE_DIR`,
 * else `~/.pi/agent/model-guidance`) whose name matches a model's id or display
 * name — exact or as a glob (`bas-mistral-5-nano-*.md`). Before every run the
 * file's text is set as the `model_guidance` section of the system prompt when a
 * file matches the active model, and removed when none does. The directory is
 * read on each run, so adding or editing a file takes effect on the next message
 * — no `/reload`.
 *
 * `/model-guidance` reports the directory, the active model, and which files
 * apply to it.
 *
 * Imports stay on node builtins and local files, so the extension loads under
 * jiti with nothing installed.
 */

import { guidanceDir, loadGuidance } from './guidance.ts'
import type { ModelIdentity } from './guidance.ts'

const SECTION = 'model_guidance'

interface Ui {
  notify: (message: string, level: 'info' | 'warning' | 'error') => void
}

interface ContextLike {
  model?: ModelIdentity
  ui?: Ui
}

interface PromptOptionsLike {
  sections?: Record<string, string>
  model?: ModelIdentity
}

interface BeforeAgentStartLike {
  systemPromptOptions?: PromptOptionsLike
}

interface ModelGuidancePi {
  on: (name: 'before_agent_start', handler: (event: BeforeAgentStartLike, ctx: ContextLike) => unknown) => void
  registerCommand: (
    name: string,
    options: {
      description: string
      handler: (args: string, ctx: ContextLike) => Promise<void> | void
    },
  ) => void
}

export default function modelGuidanceExtension(pi: ModelGuidancePi): void {
  // An unreadable file is warned about once per session, not on every message.
  const warned = new Set<string>()

  pi.on('before_agent_start', (event, ctx) => {
    const sections = event?.systemPromptOptions?.sections
    if (!sections) return
    const model = event.systemPromptOptions?.model ?? ctx?.model
    if (!model) {
      delete sections[SECTION]
      return
    }
    const { matches, problems } = loadGuidance(guidanceDir(), model)
    for (const problem of problems) {
      if (warned.has(problem)) continue
      warned.add(problem)
      ctx?.ui?.notify(`model-guidance: ${problem}`, 'warning')
    }
    if (matches.length > 0) sections[SECTION] = matches.map((match) => match.text).join('\n\n')
    else delete sections[SECTION]
  })

  pi.registerCommand('model-guidance', {
    description: 'Show which model guidance files apply to the active model',
    handler: (_args, ctx) => {
      const dir = guidanceDir()
      const model = ctx?.model
      if (!model) {
        ctx?.ui?.notify('model-guidance: no active model', 'info')
        return
      }
      const { matches, problems } = loadGuidance(dir, model)
      const lines = [
        `model-guidance: ${model.provider ? `${model.provider}/` : ''}${model.id}`,
        `  dir: ${dir}`,
        ...(matches.length > 0
          ? matches.map((match) => `  applies: ${match.pattern}.md (${match.text.length} chars)`)
          : ['  applies: none']),
        ...problems.map((problem) => `  problem: ${problem}`),
      ]
      ctx?.ui?.notify(lines.join('\n'), problems.length > 0 ? 'warning' : 'info')
    },
  })
}
