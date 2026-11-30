/**
 * Page-side rasterizer: validates a self-contained SVG, draws it through the
 * browser's own image and canvas pipeline at the requested scale, and returns
 * PNG bytes. The module executes no script from the document and requests no
 * external resource.
 * @module @deepseek-ai/dsh-client-frontend-executor/src/client/raster
 */

import { MAX_EDGE_PX } from '../constants.ts'

/**
 * Parse the SVG viewport a renderer produced.
 * @param svg - rendered SVG text.
 * @returns the declared size, or undefined when no positive viewport exists.
 */
export function parseSvgSize(svg: string): { width: number; height: number } | undefined {
  const viewBox = /viewBox\s*=\s*["']\s*(-?[\d.]+)[\s,]+(-?[\d.]+)[\s,]+(-?[\d.]+)[\s,]+(-?[\d.]+)\s*["']/u.exec(svg)
  if (viewBox !== null) {
    const width = Number(viewBox[3])
    const height = Number(viewBox[4])
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) return { width, height }
  }
  const width = /\swidth\s*=\s*["']([\d.]+)(?:px)?["']/u.exec(svg)
  const height = /\sheight\s*=\s*["']([\d.]+)(?:px)?["']/u.exec(svg)
  if (width === null || height === null) return undefined
  const parsedWidth = Number(width[1])
  const parsedHeight = Number(height[1])
  if (!Number.isFinite(parsedWidth) || !Number.isFinite(parsedHeight) || parsedWidth <= 0 || parsedHeight <= 0) {
    return undefined
  }
  return { width: parsedWidth, height: parsedHeight }
}

/** Failure raised when a document cannot be rasterized. */
export class RasterError extends Error {
  /** Stable failure code this module reports. */
  readonly code: 'program-invalid' | 'raster-failed' | 'artifact-too-large'

  constructor(message: string, code: RasterError['code'], options?: ErrorOptions) {
    super(message, options)
    this.name = 'RasterError'
    this.code = code
  }
}

/** One rasterization task. */
export interface RasterInput {
  /** Self-contained SVG text produced by the mermaid renderer. */
  svg: string
  /** Output pixel multiplier. */
  scale: number
  /** Optional `#RRGGBB` background composited under the diagram. */
  background?: string
}

/** Rasterized image bytes and their pixel size. */
export interface RasterOutput {
  /** PNG bytes. */
  bytes: Uint8Array
  /** Output pixel width. */
  width: number
  /** Output pixel height. */
  height: number
}

/** Browser primitives the rasterizer uses, injectable for tests. */
export interface RasterDeps {
  /** Create an image element to decode the SVG. */
  createImage(): HTMLImageElement
  /** Create a canvas element to draw the decoded image. */
  createCanvas(): HTMLCanvasElement
}

/** Real browser implementations of the rasterizer primitives. */
export const browserRasterDeps: RasterDeps = {
  createImage: () => new Image(),
  createCanvas: () => document.createElement('canvas'),
}

/** Constructs refused before any decode: scripts, event handlers, external URLs. */
const FORBIDDEN_PATTERNS: readonly { pattern: RegExp; reason: string }[] = [
  { pattern: /<script\b/iu, reason: 'the SVG contains a <script> element' },
  { pattern: /\son[a-z]+\s*=/iu, reason: 'the SVG contains an event handler attribute' },
  { pattern: /\s(?:href|src)\s*=\s*["'](?:https?:)?\/\//iu, reason: 'the SVG references an external document' },
  { pattern: /@import\b/iu, reason: 'the SVG stylesheet imports another stylesheet' },
  { pattern: /\burl\(\s*["']?(?:https?:)?\/\//iu, reason: 'the SVG stylesheet references an external resource' },
]

/**
 * Refuse a document that could execute code or fetch anything.
 * @param svg - candidate SVG text.
 * @throws {RasterError} `program-invalid` naming the first refusal.
 */
export function assertSafeSvg(svg: string): void {
  if (svg.trim().length === 0) throw new RasterError('the rendered SVG is empty', 'program-invalid')
  for (const { pattern, reason } of FORBIDDEN_PATTERNS) {
    if (pattern.test(svg)) throw new RasterError(reason, 'program-invalid')
  }
}

/**
 * Decode one SVG data URL through the browser image decoder.
 * @param deps - primitives to use.
 * @param url - object URL of the SVG bytes.
 * @returns the decoded image.
 */
async function decodeImage(deps: RasterDeps, url: string): Promise<HTMLImageElement> {
  const image = deps.createImage()
  const loaded = new Promise<HTMLImageElement>((resolve, reject) => {
    image.addEventListener('load', () => { resolve(image) }, { once: true })
    image.addEventListener('error', () => {
      reject(new RasterError('the browser could not decode the rendered SVG', 'raster-failed'))
    }, { once: true })
  })
  image.src = url
  return await loaded
}

/**
 * Rasterize one SVG at the requested scale.
 * @param input - SVG text, scale and optional background.
 * @param deps - browser primitives; tests pass controlled doubles.
 * @returns PNG bytes and the produced pixel size.
 * @throws {RasterError} on an unsafe or unsized document, a decode failure, or an oversized result.
 */
export async function rasterize(input: RasterInput, deps: RasterDeps = browserRasterDeps): Promise<RasterOutput> {
  assertSafeSvg(input.svg)
  const documentSize = parseSvgSize(input.svg)
  if (documentSize === undefined) {
    throw new RasterError('the rendered SVG declares no positive width and height', 'program-invalid')
  }
  const width = Math.round(documentSize.width * input.scale)
  const height = Math.round(documentSize.height * input.scale)
  if (width < 1 || height < 1) {
    throw new RasterError('the requested scale produces an image smaller than one pixel', 'program-invalid')
  }
  if (width > MAX_EDGE_PX || height > MAX_EDGE_PX) {
    throw new RasterError(
      `the ${String(width)}x${String(height)} px image exceeds the ${String(MAX_EDGE_PX)}px edge limit; reduce the scale`,
      'artifact-too-large',
    )
  }
  const url = URL.createObjectURL(new Blob([input.svg], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const image = await decodeImage(deps, url)
    const canvas = deps.createCanvas()
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (context === null) throw new RasterError('the browser canvas context is unavailable', 'raster-failed')
    if (input.background !== undefined) {
      context.fillStyle = input.background
      context.fillRect(0, 0, width, height)
    }
    context.drawImage(image, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, 'image/png') })
    if (blob === null) throw new RasterError('the browser could not encode the canvas as PNG', 'raster-failed')
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height }
  } finally {
    URL.revokeObjectURL(url)
  }
}
