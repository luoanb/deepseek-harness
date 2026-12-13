/**
 * Forwarded waterfall for one page render request. The channel is core-owned:
 * its vocabulary lives here so `remote-events.ts` registers the event without
 * depending on the plugin package that answers it.
 */

import type { Agent } from '@deepseek-ai/dsh-agent/types'
import type { Scoped } from '@deepseek-ai/dsh-scope'

/** Theme a diagram renders with. */
export type FrontendRenderTheme = 'default' | 'dark' | 'forest' | 'neutral'

/** One diagram submitted by the model. */
export interface FrontendRenderProgram {
  /** Discriminant of the sole program kind this capability understands. */
  kind: 'mermaid'
  /** Diagram source text, without a surrounding code fence. */
  source: string
  /** Theme to render with; absent selects the renderer's default. */
  theme?: FrontendRenderTheme
}

/** One request answered by a connected page. */
export interface FrontendRenderRequest {
  /** Live Agent carried on the Host call and projected to the owning page. */
  agent?: Agent
  /** Cancellation lifetime; the forwarding layer replaces it per face. */
  signal?: AbortSignal
  /** Identity of this single request, minted by the Host. */
  requestId: string
  /** Program to render. */
  program: FrontendRenderProgram
  /** Output pixel multiplier applied to the rendered viewport. */
  scale: number
  /** Optional `#RRGGBB` background composited under the diagram. */
  background?: string
}

/** Stable code for every failure this channel reports. */
export type FrontendRenderErrorCode =
  | 'frontend-unavailable'
  | 'frontend-timeout'
  | 'frontend-cancelled'
  | 'program-invalid'
  | 'mermaid-invalid'
  | 'raster-failed'
  | 'artifact-too-large'

/** Successful rasterization returned to the Host. */
export interface FrontendRenderedOutcome {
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
export interface FrontendFailedOutcome {
  /** Discriminant of a page that refused or could not render. */
  kind: 'failed'
  /** Stable failure code from the closed vocabulary. */
  code: FrontendRenderErrorCode
  /** Readable reason naming the offending input and the next step. */
  message: string
}

/** Closed result vocabulary for one render request. */
export type FrontendRenderOutcome = FrontendRenderedOutcome | FrontendFailedOutcome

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
      request: FrontendRenderRequest,
      next: () => Promise<FrontendRenderOutcome | undefined>,
    ): Promise<FrontendRenderOutcome | undefined>
  }
}
