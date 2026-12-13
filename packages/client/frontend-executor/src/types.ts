/**
 * Host and page vocabulary for the frontend-executor channel: the render
 * program, one request, its outcome, and the forwarded waterfall that carries
 * them. Both faces import this file so neither can drift from the other.
 * @module @deepseek-ai/dsh-client-frontend-executor/types
 */

import type { Agent } from '@deepseek-ai/dsh-agent/types'
import type { Scoped } from '@deepseek-ai/dsh-scope'
import type { RenderErrorCode } from './constants.ts'

/** Theme a mermaid diagram renders with. */
export type MermaidTheme = 'default' | 'dark' | 'forest' | 'neutral'

/** One mermaid diagram submitted by the model. */
export interface MermaidProgram {
  /** Discriminant of the sole program kind this capability understands. */
  kind: 'mermaid'
  /** Diagram source text, without a surrounding code fence. */
  source: string
  /** Theme to render with; absent selects mermaid's `default`. */
  theme?: MermaidTheme
}

/** Render program vocabulary; new program kinds append members. */
export type RenderProgram = MermaidProgram

/** One Host request answered by a connected page. */
export interface RenderRequest {
  /**
   * Live Agent carried on the Host call and projected to the owning page's
   * Client Context in transit; the page never reads it.
   */
  agent?: Agent
  /**
   * Cancellation lifetime. The forwarding layer strips the Host signal and
   * injects the page-side one, so neither face serializes it.
   */
  signal?: AbortSignal
  /** Identity of this single request, minted by the Host. */
  requestId: string
  /** Program to render. */
  program: RenderProgram
  /** Output pixel multiplier applied to the rendered viewport. */
  scale: number
  /** Optional `#RRGGBB` background composited under the diagram. */
  background?: string
}

/** Successful rasterization returned to the Host. */
export interface RenderedOutcome {
  /** Discriminant of a page that produced an image. */
  kind: 'rendered'
  /** PNG bytes, base64-encoded. */
  png: string
  /** Pixel width of the encoded image. */
  width: number
  /** Pixel height of the encoded image. */
  height: number
}

/** Failure returned to the Host, or produced by it when no page answers. */
export interface FailedOutcome {
  /** Discriminant of a page that refused or could not render. */
  kind: 'failed'
  /** Stable failure code from the closed vocabulary. */
  code: RenderErrorCode
  /** Readable reason naming the offending input and the next step. */
  message: string
}

/** Closed result vocabulary for one render request. */
export type RenderOutcome = RenderedOutcome | FailedOutcome

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * Ask the Agent's owning page to render one program. Dispatch is
     * Scope-filtered: only the Agent's scoped listeners receive it, and a page
     * that does not answer returns `undefined` so the Host reports the missing
     * frontend instead of hanging.
     * @param request - render request carrying its Agent, program and limits.
     * @param next - delegates to the next listener; the terminal fallback
     *   resolves `undefined`.
     * @returns the page outcome, or `undefined` when no page handled it.
     * @mode waterfall
     */
    'frontend-executor/request'(
      this: Scoped<Agent>,
      request: RenderRequest,
      next: () => Promise<RenderOutcome | undefined>,
    ): Promise<RenderOutcome | undefined>
  }
}
