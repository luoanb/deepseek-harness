/**
 * The `loop-rules` listener: it appends exactly one source-attributed message
 * when rules match, leaves every other decision shape untouched, and reads
 * tool-call totals from the session's `loopCounts` projection.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry, { agentEvents, type Agent } from '@deepseek-ai/dsh-agent'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import type { Session, SessionId, UserMessage } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import LoopCountsPlugin from '@deepseek-ai/dsh-loop-counts'
import * as LoopRulesPlugin from '@deepseek-ai/dsh-loop-rules'
import type { LoopRulesConfigInput } from '@deepseek-ai/dsh-loop-rules'
import {
  MemorySessionDataService,
  createUnpublishedSession,
  unsupportedInbox,
  unsupportedModel,
} from '@deepseek-ai/dsh-agent-loop-testkit'

const MODEL = { provider: 'mock', model: 'mock' } as const

interface Harness {
  ctx: Context
  session: Session
  agent: Agent
}

async function harness(config: LoopRulesConfigInput): Promise<Harness> {
  const ctx = new Context()
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(LoopCountsPlugin)
  await ctx.plugin(LoopRulesPlugin, config)
  const session = await createUnpublishedSession(ctx, { id: brandString<SessionId>('rules') })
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
  return { ctx, session, agent }
}

function proposal(text = 'request proposal'): UserMessage {
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
}

async function fire(
  { ctx, agent }: Harness,
  options: {
    turn?: number
    step?: number
    messages?: UserMessage[]
    signal?: AbortSignal
    decide?: 'enter' | 'reject'
  } = {},
) {
  const messages = options.messages ?? [proposal()]
  const step = options.step ?? 2
  return agentEvents(ctx, agent).waterfall(
    'agent/pre-step',
    {
      modelSelection: MODEL,
      messages,
      turn: options.turn ?? 1,
      step,
      signal: options.signal ?? new AbortController().signal,
    },
    () => Promise.resolve(options.decide === 'reject'
      ? { kind: 'reject' as const }
      : { kind: 'enter' as const, messages }),
  )
}

function injected(messages: readonly UserMessage[]): UserMessage | undefined {
  return messages.find(message => message.source.kind === 'loop-rules')
}

describe('loopRules pre-step listener', () => {
  it('appends one source-attributed message when a rule matches', async () => {
    const h = await harness({ rules: [{ id: 'plan', when: [{ field: 'step', op: 'eq', value: 2 }], text: 'PLAN' }] })
    const decision = await fire(h)
    expect(decision.kind).toBe('enter')
    const message = injected(decision.kind === 'enter' ? decision.messages : [])
    expect(message?.content).toEqual([{ type: 'text', text: 'PLAN' }])
    expect(message?.source).toMatchObject({
      kind: 'loop-rules',
      form: 'snapshot',
      sections: [{ name: 'plan', text: 'PLAN' }],
    })
  })

  it('leaves the claimed batch untouched when nothing matches', async () => {
    const h = await harness({ rules: [{ id: 'never', when: [{ field: 'step', op: 'eq', value: 9 }], text: 'X' }] })
    const messages = [proposal()]
    const decision = await fire(h, { messages })
    expect(decision).toEqual({ kind: 'enter', messages })
  })

  it('does not inject after a downstream reject', async () => {
    const h = await harness({ rules: [{ id: 'always', when: [{ field: 'step', op: 'gte', value: 1 }], text: 'X' }] })
    expect(await fire(h, { decide: 'reject' })).toEqual({ kind: 'reject' })
  })

  it('does not inject into an already aborted step', async () => {
    const h = await harness({ rules: [{ id: 'always', when: [{ field: 'step', op: 'gte', value: 1 }], text: 'X' }] })
    const controller = new AbortController()
    controller.abort()
    const decision = await fire(h, { signal: controller.signal })
    expect(decision.kind).toBe('enter')
    expect(decision.kind === 'enter' ? injected(decision.messages) : undefined).toBeUndefined()
  })

  it('does not turn an empty first step into a request', async () => {
    const h = await harness({ rules: [{ id: 'first', when: [{ field: 'step', op: 'eq', value: 1 }], text: 'X' }] })
    const decision = await fire(h, { step: 1, messages: [] })
    expect(decision).toEqual({ kind: 'enter', messages: [] })
  })

  it('joins every matching rule in configuration order', async () => {
    const h = await harness({
      rules: [
        { id: 'one', when: [{ field: 'step', op: 'eq', value: 2 }], text: 'ONE' },
        { id: 'two', when: [{ field: 'turn', op: 'eq', value: 1 }], text: 'TWO' },
      ],
    })
    const decision = await fire(h)
    const message = injected(decision.kind === 'enter' ? decision.messages : [])
    expect(message?.content).toEqual([{ type: 'text', text: 'ONE\n\nTWO' }])
    expect(message?.source).toMatchObject({ sections: [{ name: 'one' }, { name: 'two' }] })
  })

  it('reads tool-call totals from the session counts', async () => {
    const h = await harness({ rules: [{ id: 'calls', when: [{ field: 'toolCalls', op: 'eq', value: 2 }], text: 'TWO CALLS' }] })
    for (const id of ['call-1', 'call-2']) {
      h.session.append('tool/call', {
        turn: 1,
        step: 1,
        callId: brandString<ToolCallId>(id),
        name: 'read',
        arguments: '{}',
      })
    }
    const decision = await fire(h, { step: 2 })
    expect(injected(decision.kind === 'enter' ? decision.messages : [])?.content)
      .toEqual([{ type: 'text', text: 'TWO CALLS' }])
  })
})
