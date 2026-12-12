/**
 * Plugin entry for count-driven prompt injection: on every model-call boundary,
 * read the session's loop counts, select the configured rules that match, and
 * append their fragments to the step's input as one source-attributed message.
 *
 * @module @deepseek-ai/dsh-loop-rules
 */

import type { Context } from '@deepseek-ai/cordis'
import type { PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContextFormed } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-loop-counts'
import type { Config, RuleConfig, RuleValues } from './rules.ts'
import { renderInjection, resolveConfig, selectRules } from './rules.ts'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'loop-rules': { kind: 'loop-rules' } & ContextFormed
  }
}

export { Config } from './rules.ts'
export type {
  Config as LoopRulesConfig,
  ConfigInput as LoopRulesConfigInput,
  RuleCondition,
  RuleConfig,
  RuleField,
} from './rules.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'loop-rules'

/** The counts are the whole input; without that service the plugin stays pending. */
export const inject = ['loopCounts']

/**
 * Register the pre-step listener for the lifetime of `ctx`.
 * @param ctx - plugin context; the listener is disposed with it.
 * @param config - authored rules and the injection bound.
 * @throws when the configuration is invalid; caught at plugin load.
 */
/** Read the live rule table, tolerating a plain array when the schema default bypassed the volatile wrapper. */
function liveRules(config: Config): readonly RuleConfig[] {
  return 'get' in config.rules ? config.rules.get() : config.rules
}

export function apply(ctx: Context, config: Config): void {
  /** Last configuration that passed validation; an invalid live edit keeps these rules in force. */
  let resolved = resolveConfig({ rules: liveRules(config), maxInjectionChars: config.maxInjectionChars })
  let snapshot = liveRules(config)
  /** Re-resolve when the live snapshot changes, keeping the last valid table on rejection. */
  const current = (): typeof resolved => {
    const next = liveRules(config)
    if (next === snapshot) return resolved
    snapshot = next
    try {
      resolved = resolveConfig({ rules: next, maxInjectionChars: config.maxInjectionChars })
    } catch (error: unknown) {
      ctx.logger.warn('loop-rules: live rule configuration rejected; the last valid rules stay in force: %o', error)
    }
    return resolved
  }
  ctx.on('agent/pre-step', async (
    { agent, turn, step, signal },
    next,
  ): Promise<PreStepDecision> => {
    const decision = await next()
    if (decision.kind === 'reject' || signal.aborted) return decision
    // An empty first entry owns a no-step turn; a rule must not create a request for it.
    if (step === 1 && decision.messages.length === 0) return decision
    const counts = ctx.loopCounts.stateOf(agent.session)
    const values: RuleValues = { turn, step, toolCalls: counts.toolCalls, toolResults: counts.toolResults }
    const active = current()
    const matched = selectRules(active.rules, values)
    if (matched.length === 0) return decision
    return {
      ...decision,
      messages: [
        ...decision.messages,
        createUserMessage({
          content: [{ type: 'text', text: renderInjection(matched, active.maxInjectionChars) }],
          source: {
            kind: name,
            form: 'snapshot',
            sections: matched.map(rule => ({ name: rule.id, text: rule.text })),
          },
        }),
      ],
    }
  })
}
