/**
 * Plugin entry and `ctx.loopCounts` service: per-Session counts of the loop
 * granularity ladder's structural rungs, folded from the committed Session log
 * and readable synchronously at any loop boundary.
 *
 * The service is the whole public surface. A consumer reads `agent.session`
 * from an `agent/*` payload or `exec.agent?.session` from a `tools/*` payload
 * and asks for that Session's counts; nothing is pushed into an event payload
 * and nothing reaches the model.
 *
 * @module @deepseek-ai/dsh-loop-counts
 */

import type { Context } from '@deepseek-ai/cordis'
import { Service } from '@deepseek-ai/cordis'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { Session } from '@deepseek-ai/dsh-session'
import { loopCountsProjectionDefinition, loopCountsView } from './projection.ts'
import type { LoopCounts, LoopCountsState } from './projection.ts'

export type { LoopCounts } from './projection.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    loopCounts: LoopCountsService
  }
}

/** Read-only per-Session ladder counts, served from the projection registry. */
export class LoopCountsService extends Service {
  /** The projection registry owns the fold; without it the plugin stays pending. */
  static inject = ['sessionProjections']

  private projectionHandle!: ProjectionHandle<LoopCountsState>

  /** Register the service under `loopCounts`; counts publish once initialization completes. */
  constructor(ctx: Context) {
    super(ctx, 'loopCounts')
  }

  protected async [Service.init](): Promise<void> {
    this.projectionHandle = await this.ctx.sessionProjections.register(loopCountsProjectionDefinition)
  }

  /**
   * Read one Session's ladder counts.
   * @param session - Session whose committed events are folded.
   * @returns the five counts as of the latest committed event.
   */
  stateOf(session: Session): LoopCounts {
    return loopCountsView(this.projectionHandle.stateOf(session))
  }

  /**
   * Bind a synchronous reader for one Session.
   * @param session - Session whose committed events each call folds.
   * @returns a reader reflecting the committed events at the call.
   */
  readerFor(session: Session): () => LoopCounts {
    const read = this.projectionHandle.readerFor(session)
    return () => loopCountsView(read())
  }
}

export default LoopCountsService
