/**
 * The `loopCounts` projection unit: a pure fold of turn, step, and tool-call
 * boundaries into the structural rungs of one Session's loop granularity
 * ladder. Host-side only — the definition declares no `wire` view, so the
 * counts never enter a client snapshot, a list summary, or a wire contract.
 *
 * `turn/start` and `step/start` are the counted boundary events because the
 * loop appends exactly one of each per opened turn and entered step, so a turn
 * that never entered a step still counts as an attempt while contributing no
 * productive turn. `lastProductiveTurn` is the only internal cursor: it makes
 * the first entered step of a turn the single productive-turn increment, so a
 * later step of the same turn folds to a new state without advancing
 * `productiveTurns`.
 *
 * `toolCalls` counts recorded `tool/call` events, including the synthetic call
 * the loop writes for a model call that cancellation prevented from
 * dispatching. `toolResults` counts recorded `tool/result` events, including
 * the synthetic results a failed step writes for unanswered calls, so it can
 * exceed `toolCalls`; the two fields measure recorded events, not dispatched
 * executions. `toolCallsInTurn` is the same `tool/call` count scoped to the
 * open turn: `turn/start` resets it, so a policy can budget the current turn
 * without subtracting cumulative values.
 *
 * @module @deepseek-ai/dsh-loop-counts/projection
 */

import { z } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'

/** Cumulative ladder counts over the whole committed log. */
export interface LoopCounts {
  /** Turns opened by `turn/start`, including turns that never entered a step. */
  readonly turnStarts: number
  /** Turns that entered at least one step. */
  readonly productiveTurns: number
  /** Steps entered by `step/start`. */
  readonly steps: number
  /** Recorded `tool/call` events. */
  readonly toolCalls: number
  /** Recorded `tool/result` events. */
  readonly toolResults: number
  /** Recorded `tool/call` events since the latest `turn/start`. */
  readonly toolCallsInTurn: number
}

/**
 * Fold state: the published counts plus the cursor deciding which turn is
 * already counted as productive. The state is plain JSON per the unit contract
 * (persisted-cache precondition).
 */
export interface LoopCountsState extends LoopCounts {
  /** Turn of the last productive step; null before the first. */
  lastProductiveTurn: number | null
}

/**
 * The fold state's shape, validated on persisted-cache rows after their `ver`
 * gate — the unit's input boundary.
 */
const loopCountsStateSchema = z.object({
  turnStarts: z.number().int().nonnegative(),
  productiveTurns: z.number().int().nonnegative(),
  steps: z.number().int().nonnegative(),
  toolCalls: z.number().int().nonnegative(),
  toolResults: z.number().int().nonnegative(),
  toolCallsInTurn: z.number().int().nonnegative(),
  lastProductiveTurn: z.number().int().nonnegative().nullable(),
}).strict()

/**
 * Read the published counts, dropping the internal productive-turn cursor.
 * @param state - current fold state.
 * @returns the five counts as a fresh plain object.
 */
export function loopCountsView(state: LoopCountsState): LoopCounts {
  return {
    turnStarts: state.turnStarts,
    productiveTurns: state.productiveTurns,
    steps: state.steps,
    toolCalls: state.toolCalls,
    toolResults: state.toolResults,
    toolCallsInTurn: state.toolCallsInTurn,
  }
}

/** The `loopCounts` unit registered on `ctx.sessionProjections` (exported for the unit spec). */
export const loopCountsProjectionDefinition = {
  key: 'loopCounts',
  stateVersion: 2,
  stateSchema: loopCountsStateSchema,
  init: () => ({
    turnStarts: 0,
    productiveTurns: 0,
    steps: 0,
    toolCalls: 0,
    toolResults: 0,
    toolCallsInTurn: 0,
    lastProductiveTurn: null,
  }),
  apply: (state, event) => {
    // Every uninteresting event returns the same reference (Object.is gates the change feed).
    switch (event.type) {
      case 'turn/start':
        return { ...state, turnStarts: state.turnStarts + 1, toolCallsInTurn: 0 }
      case 'step/start':
        return {
          ...state,
          steps: state.steps + 1,
          productiveTurns: state.lastProductiveTurn === event.data.turn
            ? state.productiveTurns
            : state.productiveTurns + 1,
          lastProductiveTurn: event.data.turn,
        }
      case 'tool/call':
        return { ...state, toolCalls: state.toolCalls + 1, toolCallsInTurn: state.toolCallsInTurn + 1 }
      case 'tool/result':
        return { ...state, toolResults: state.toolResults + 1 }
      default:
        return state
    }
  },
} satisfies ProjectionDefinition<'loopCounts', LoopCountsState>
