/**
 * Live rule configuration: a changed snapshot applies on the next model call,
 * and a snapshot that fails validation is rejected without dropping the rules
 * that were already in force.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry, { agentEvents, type Agent } from '@deepseek-ai/dsh-agent'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionId, UserMessage } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import LoopCountsPlugin from '@deepseek-ai/dsh-loop-counts'
import { apply } from '../src/index.ts'
import type { RuleConfig } from '../src/rules.ts'
import {
  MemorySessionDataService,
  createUnpublishedSession,
  unsupportedInbox,
  unsupportedModel,
} from '@deepseek-ai/dsh-agent-loop-testkit'

function rule(id: string, text: string): RuleConfig {
  return { id, when: [{ field: 'step', op: 'gte', value: 1 }], text }
}

interface Harness {
  ctx: Context
  holder: { value: RuleConfig[]; get(): RuleConfig[] }
  fire(): Promise<UserMessage[]>
}

async function harness(initial: RuleConfig[]): Promise<Harness> {
  const ctx = new Context()
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(LoopCountsPlugin)
  const holder = {
    value: initial,
    get(): RuleConfig[] {
      return this.value
    },
  }
  apply(ctx, { rules: holder, maxInjectionChars: 4096 })
  const session = await createUnpublishedSession(ctx, { id: brandString<SessionId>('live') })
  const agent: Agent = {
    id: session.id,
    options: {},
    session,
    model: unsupportedModel(),
    inbox: unsupportedInbox(),
    status: 'running',
    ctx,
    send: () => {},
    followup: () => {},
    steer: () => {},
    inject: () => { throw new Error('loop-rules must append to the open step') },
    cancel: () => {},
    runMaintenance: task => task(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
  return {
    ctx,
    holder,
    async fire() {
      const proposed = createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } })
      const decision = await agentEvents(ctx, agent).waterfall(
        'agent/pre-step',
        { modelSelection: { provider: 'mock', model: 'mock' }, messages: [proposed], turn: 1, step: 2, signal: new AbortController().signal },
        () => Promise.resolve({ kind: 'enter' as const, messages: [proposed] }),
      )
      return decision.kind === 'enter' ? decision.messages : []
    },
  }
}

function injectedText(messages: readonly UserMessage[]): string | undefined {
  const message = messages.find(candidate => candidate.source.kind === 'loop-rules')
  const block = message?.content[0]
  return block?.type === 'text' ? block.text : undefined
}

describe('live rule configuration', () => {
  it('applies a changed snapshot on the next model call', async () => {
    const h = await harness([rule('first', 'FIRST')])
    expect(injectedText(await h.fire())).toBe('FIRST')
    h.holder.value = [rule('second', 'SECOND')]
    expect(injectedText(await h.fire())).toBe('SECOND')
  })

  it('keeps the last valid rules when a live snapshot is rejected', async () => {
    const h = await harness([rule('kept', 'KEPT')])
    expect(injectedText(await h.fire())).toBe('KEPT')
    h.holder.value = [rule('dup', 'A'), rule('dup', 'B')]
    expect(injectedText(await h.fire())).toBe('KEPT')
  })

  it('stops injecting when every rule is disabled', async () => {
    const h = await harness([rule('off', 'OFF')])
    h.holder.value = [{ ...rule('off', 'OFF'), enabled: false }]
    expect(injectedText(await h.fire())).toBeUndefined()
  })
})
