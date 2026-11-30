/**
 * Page-side mermaid renderer: loads the pinned library once, renders one
 * source under `securityLevel: 'strict'`, and returns self-contained SVG plus
 * its viewport size. Rendering is serialized because mermaid identifies its
 * temporary DOM node by caller-supplied id.
 * @module @deepseek-ai/dsh-client-frontend-executor/src/client/mermaid
 */

import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type { MermaidProgram } from '../types.ts'
import { parseSvgSize } from './raster.ts'

/** Failure raised when mermaid cannot parse or render a source. */
export class MermaidRenderError extends Error {
  /** Stable failure code this module reports. */
  readonly code = 'mermaid-invalid' as const

  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'MermaidRenderError'
  }
}

/** Self-contained SVG text and its declared document size. */
export interface MermaidOutput {
  /** SVG document text with no external references. */
  svg: string
  /** Document width declared by the SVG viewport. */
  width: number
  /** Document height declared by the SVG viewport. */
  height: number
}

/** The subset of the mermaid API this module uses. */
interface MermaidApi {
  initialize(config: Record<string, unknown>): void
  render(id: string, text: string): Promise<{ svg: string }>
}

let loaded: Promise<MermaidApi> | undefined
let serial: Promise<unknown> = Promise.resolve()
let theme: string | undefined

/**
 * Load and initialize mermaid once. The module stays a dynamic import so a
 * session that never renders does not download the chunk.
 * @returns the initialized mermaid API.
 */
async function loadMermaid(): Promise<MermaidApi> {
  if (loaded === undefined) {
    loaded = import('mermaid').then((module) => {
      const api = module.default as unknown as MermaidApi
      return api
    })
  }
  return loaded
}

/**
 * Serialize one render behind every earlier render, then release the slot.
 * @param task - the render to run.
 * @returns the task result.
 */
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = serial.then(task, task)
  serial = run.then(() => undefined, () => undefined)
  return run
}

/**
 * Render one mermaid source into self-contained SVG.
 * @param program - the diagram source and requested theme.
 * @returns the rendered SVG and its viewport size.
 * @throws {MermaidRenderError} when mermaid rejects the source or emits no viewport.
 */
export async function renderMermaid(program: MermaidProgram): Promise<MermaidOutput> {
  const source = program.source.trim()
  if (source.length === 0) throw new MermaidRenderError('the diagram source is empty')
  const requestedTheme = program.theme ?? 'default'
  const api = await loadMermaid()
  return enqueue(async () => {
    try {
      if (theme !== requestedTheme) {
        api.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: requestedTheme,
          fontFamily: 'inherit',
          // Top-level only: `flowchart.htmlLabels` keeps emitting foreignObject,
          // whose HTML cannot decode as strict XML and taints the canvas.
          htmlLabels: false,
        })
        theme = requestedTheme
      }
      const id = `dsh-mermaid-${randomUUID()}`
      const { svg } = await api.render(id, source)
      const size = parseSvgSize(svg)
      if (size === undefined) {
        throw new MermaidRenderError('mermaid produced an SVG without a positive viewport')
      }
      return { svg, width: size.width, height: size.height }
    } catch (error: unknown) {
      if (error instanceof MermaidRenderError) throw error
      throw new MermaidRenderError(mermaidMessage(error), { cause: error })
    }
  })
}

/**
 * Reduce one mermaid rejection to a single readable line.
 * @param error - the rejection from mermaid.
 * @returns the first line of its message, or a generic reason.
 */
function mermaidMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  const line = message.split('\n').map(part => part.trim()).find(part => part.length > 0)
  return line === undefined ? 'mermaid could not render the diagram source' : line
}
