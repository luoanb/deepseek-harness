/**
 * Page half of the frontend-executor channel: answers the forwarded
 * `frontend-executor/request` waterfall by rendering mermaid source into a
 * self-contained SVG and rasterizing it to PNG. Every failure becomes a coded
 * outcome; this module never throws into the forwarding channel.
 * @module @deepseek-ai/dsh-client-frontend-executor/src/client
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import { bytesToBase64 } from '@deepseek-ai/dsh-util-crypto'
import { MAX_SCALE, MERMAID_THEMES } from '../constants.ts'
import type { RenderErrorCode } from '../constants.ts'
import type { RenderOutcome, RenderProgram } from '../types.ts'
import { MermaidRenderError, renderMermaid } from './mermaid.ts'
import { RasterError, rasterize } from './raster.ts'

/** Only the forwarded Remote event service is required to answer requests. */
export const inject = ['remote']

/** Request fields this page consumes; the Host-only Agent is already projected away. */
export interface PageRenderRequest {
  signal?: AbortSignal
  requestId: string
  program: RenderProgram
  scale: number
  background?: string
}

/** Build one coded failure outcome. */
function failed(code: RenderErrorCode, message: string): RenderOutcome {
  return { kind: 'failed', code, message }
}

/** Validate the request fields that decide whether this page can serve it. */
function validate(request: PageRenderRequest): RenderErrorCode | undefined {
  const program: { readonly kind: string } = request.program
  if (program.kind !== 'mermaid') return 'program-invalid'
  if (request.program.source.trim().length === 0) return 'program-invalid'
  if (request.program.theme !== undefined && !(MERMAID_THEMES as readonly string[]).includes(request.program.theme)) {
    return 'program-invalid'
  }
  if (!Number.isInteger(request.scale) || request.scale < 1 || request.scale > MAX_SCALE) return 'program-invalid'
  if (request.background !== undefined && !/^#[0-9a-fA-F]{6}$/u.test(request.background)) return 'program-invalid'
  return undefined
}

/**
 * Answer one forwarded render request.
 * @param request - the page-side request with its cancellation lifetime.
 * @returns the rendered image, or a coded failure.
 */
export async function answerRequest(request: PageRenderRequest): Promise<RenderOutcome> {
  const interrupted = (): boolean => request.signal?.aborted === true
  const invalid = validate(request)
  if (invalid !== undefined) return failed(invalid, 'the request names an unsupported program, theme, scale or background')
  if (interrupted()) return failed('frontend-cancelled', 'the turn was interrupted before rendering started')
  try {
    const { svg } = await renderMermaid(request.program)
    if (interrupted()) {
      return failed('frontend-cancelled', 'the turn was interrupted before the image was encoded')
    }
    const output = await rasterize({
      svg,
      scale: request.scale,
      ...request.background === undefined ? {} : { background: request.background },
    })
    return {
      kind: 'rendered',
      png: bytesToBase64(output.bytes),
      width: output.width,
      height: output.height,
    }
  } catch (error: unknown) {
    if (error instanceof MermaidRenderError) return failed('mermaid-invalid', error.message)
    if (error instanceof RasterError) return failed(error.code, error.message)
    return failed('raster-failed', error instanceof Error ? error.message : 'the page could not render the diagram')
  }
}

/**
 * Install the page-side answerer.
 * @param ctx - Client root context providing the forwarded Remote events.
 */
export function apply(ctx: Context): void {
  ctx.remote.$on('frontend-executor/request', async request => answerRequest(request))
}
