/**
 * Fixed bounds and the closed error vocabulary shared by both faces of the
 * frontend-executor channel. Values are deployment-invariant: the scale, edge,
 * byte and timeout limits are acceptance conditions, not plugin config.
 * @module @deepseek-ai/dsh-client-frontend-executor/src/constants
 */

/** Scale used when the model omits one. */
export const DEFAULT_SCALE = 2

/** Largest accepted scale multiplier. */
export const MAX_SCALE = 4

/** Largest accepted output edge, in pixels. */
export const MAX_EDGE_PX = 8192

/** Duration after which one Host request fails instead of waiting. */
export const REQUEST_TIMEOUT_MS = 20_000

/** Themes a render request may select. */
export const MERMAID_THEMES = ['default', 'dark', 'forest', 'neutral'] as const

/** Stable code for every failure this capability reports. */
export const RENDER_ERROR_CODES = [
  'frontend-unavailable',
  'frontend-timeout',
  'frontend-cancelled',
  'program-invalid',
  'mermaid-invalid',
  'raster-failed',
  'artifact-too-large',
] as const

/** Closed failure vocabulary carried by a `failed` outcome. */
export type RenderErrorCode = typeof RENDER_ERROR_CODES[number]

/**
 * Check a string against the closed failure vocabulary.
 * @param value - untrusted code from a page outcome.
 * @returns whether `value` is a declared failure code.
 */
export function isRenderErrorCode(value: string): value is RenderErrorCode {
  return (RENDER_ERROR_CODES as readonly string[]).includes(value)
}
