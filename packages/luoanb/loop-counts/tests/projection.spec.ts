/**
 * The `loopCounts` unit: mounting the plugin beside the projection registry
 * folds turn, step, and tool boundaries into the per-Session ladder counts
 * served through `ctx.loopCounts`. Pinned here are the counting rules the
 * README states — an empty turn counts as an attempt but not a productive
 * turn, several steps of one turn count once as productive, and synthetic tool
 * results can exceed recorded calls — plus reference stability for unrelated
 * events, the checkpoint-and-suffix replay, and the service's removal on unload.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createToolResultMessage, createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionSeq, type Session, type SessionEvent, type SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import LoopCountsPlugin from '@deepseek-ai/dsh-loop-counts'
import { loopCountsProjectionDefinition } from '@deepseek-ai/dsh-loop-counts/src/projection.ts'
import type { LoopCounts } from '@deepseek-ai/dsh-loop-counts'
import { createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'

const ZERO: LoopCounts = {
  turnStarts: 0, productiveTurns: 0, steps: 0, toolCalls: 0, toolResults: 0, toolCallsInTurn: 0,
}

async function harness(withPlugin: boolean): Promise<{ ctx: Context; session: Session }> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  if (withPlugin) await ctx.plugin(LoopCountsPlugin)
  return { ctx, session: await createLiveSession(ctx, { id: brandString<SessionId>('counted') }) }
}

/** Append one answered tool call inside the open step. */
function appendToolCall(session: Session, turn: number, step: number, callId: string): void {
  const id = brandString<ToolCallId>(callId)
  session.append('tool/call', { turn, step, callId: id, name: 'read', arguments: '{}' })
  session.append('tool/result', {
    turn,
    step,
    message: createToolResultMessage({ callId: id, content: [], isError: false }),
  }, { surfaceOp: 'append' })
}

describe('loopCounts projection unit (registry drive)', () => {
  it('serves zero counts on an empty log', async () => {
    const { ctx, session } = await harness(true)
    expect(ctx.loopCounts.stateOf(session)).toEqual(ZERO)
  })

  it('counts every ladder rung across turns and steps', async () => {
    const { ctx, session } = await harness(true)
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    appendToolCall(session, 1, 1, 'call-1')
    session.append('step/end', { turn: 1, step: 1 })
    session.append('step/start', { turn: 1, step: 2 })
    session.append('step/end', { turn: 1, step: 2 })
    session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    session.append('turn/start', { turn: 2 })
    session.append('step/start', { turn: 2, step: 1 })
    session.append('turn/end', { turn: 2, reason: { kind: 'completed' } })

    expect(ctx.loopCounts.stateOf(session)).toEqual({
      turnStarts: 2,
      // Two steps in turn 1 count once; the productive-turn cursor advances
      // only on the first entered step of each turn.
      productiveTurns: 2,
      steps: 3,
      toolCalls: 1,
      toolResults: 1,
      // The only tool call happened in turn 1; turn 2 restarted the in-turn count.
      toolCallsInTurn: 0,
    })
  })

  it('restarts the in-turn tool count at every turn boundary', async () => {
    const { ctx, session } = await harness(true)
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    appendToolCall(session, 1, 1, 'call-1')
    appendToolCall(session, 1, 1, 'call-2')
    session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    session.append('turn/start', { turn: 2 })
    session.append('step/start', { turn: 2, step: 1 })
    expect(ctx.loopCounts.stateOf(session)).toEqual({
      ...ZERO, turnStarts: 2, productiveTurns: 2, steps: 2, toolCalls: 2, toolResults: 2, toolCallsInTurn: 0,
    })
    appendToolCall(session, 2, 1, 'call-3')
    expect(ctx.loopCounts.stateOf(session)).toEqual({
      ...ZERO, turnStarts: 2, productiveTurns: 2, steps: 2, toolCalls: 3, toolResults: 3, toolCallsInTurn: 1,
    })
  })

  it('counts a turn that never enters a step as an attempt but not a productive turn', async () => {
    const { ctx, session } = await harness(true)
    session.append('turn/start', { turn: 1 })
    session.append('turn/end', { turn: 1, reason: { kind: 'blocked' } })
    expect(ctx.loopCounts.stateOf(session)).toEqual({ ...ZERO, turnStarts: 1 })
  })

  it('counts a synthetic result that has no recorded call', async () => {
    // A failed step writes recovery results for unanswered calls, so results
    // can exceed calls; the two fields measure recorded events, not dispatches.
    const { ctx, session } = await harness(true)
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({
        callId: brandString<ToolCallId>('never-started'),
        content: [],
        isError: true,
      }),
    }, { surfaceOp: 'append' })
    expect(ctx.loopCounts.stateOf(session)).toEqual({
      ...ZERO, turnStarts: 1, productiveTurns: 1, steps: 1, toolResults: 1,
    })
  })

  it('binds a reader that reflects events committed after it was created', async () => {
    const { ctx, session } = await harness(true)
    const read = ctx.loopCounts.readerFor(session)
    expect(read()).toEqual(ZERO)
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    expect(read()).toEqual({ ...ZERO, turnStarts: 1, productiveTurns: 1, steps: 1 })
  })

  it('keeps the same fold state for an event outside the counted boundaries', async () => {
    const state = loopCountsProjectionDefinition.init()
    const unrelated: SessionEvent<'user/message'> = {
      type: 'user/message',
      seq: SessionSeq(0),
      time: 0,
      surfaceOp: 'append',
      data: createUserMessage({ content: [], source: { kind: 'user' } }),
    }
    expect(loopCountsProjectionDefinition.apply(state, unrelated)).toBe(state)
  })

  it('restores the same counts from a checkpoint and the remaining suffix', async () => {
    const { ctx, session } = await harness(true)
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    appendToolCall(session, 1, 1, 'call-1')
    const cut = session.seq
    const rows = structuredClone(ctx.sessionProjections.checkpoint(session))
    session.append('step/start', { turn: 1, step: 2 })
    session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })

    const suffix = session.snapshotEvents(cut)
    const restored = ctx.sessionProjections.restore(
      rows, suffix, cut, session.header, session.inheritedEventCount,
    )
    expect(restored.checkpoint.loopCounts?.ver).toBe(loopCountsProjectionDefinition.stateVersion)
    expect(restored.checkpoint.loopCounts?.val).toEqual({
      turnStarts: 1, productiveTurns: 1, steps: 2, toolCalls: 1, toolResults: 1, toolCallsInTurn: 1, lastProductiveTurn: 1,
    })
  })

  it('removes the service on unload and refolds the whole log when remounted', async () => {
    const { ctx, session } = await harness(false)
    expect(ctx.get('loopCounts')).toBeUndefined()
    const fiber = await ctx.plugin(LoopCountsPlugin)
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    expect(ctx.loopCounts.stateOf(session)).toEqual({ ...ZERO, turnStarts: 1, productiveTurns: 1, steps: 1 })

    await fiber.dispose()
    expect(ctx.get('loopCounts')).toBeUndefined()

    await ctx.plugin(LoopCountsPlugin)
    expect(ctx.loopCounts.stateOf(session)).toEqual({ ...ZERO, turnStarts: 1, productiveTurns: 1, steps: 1 })
  })
})

describe('loopCounts state contract', () => {
  it('initializes to a schema-valid empty state', () => {
    const state = loopCountsProjectionDefinition.init()
    expect(loopCountsProjectionDefinition.stateSchema.parse(state)).toEqual(state)
  })
})
