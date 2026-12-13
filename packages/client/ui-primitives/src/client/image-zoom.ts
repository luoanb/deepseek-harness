/** Pure view geometry for the original-image lightbox: fitting, zoom anchoring, and pan limits. */

/** A size in CSS pixels. */
export interface ImageSize {
  readonly width: number
  readonly height: number
}

/** Scale and center-relative offset of a previewed image. */
export interface ImageView {
  /** Visual scale relative to the image's intrinsic pixels. */
  readonly zoom: number
  /** Horizontal offset of the image center from the stage center. */
  readonly x: number
  /** Vertical offset of the image center from the stage center. */
  readonly y: number
}

/** Absolute zoom floor, the multiplier over actual size the lightbox allows, and its edge inset. */
export const IMAGE_ZOOM = { minimum: 0.01, maximumFactor: 4, inset: 32 } as const

function clamp(value: number, lower: number, upper: number): number {
  return Math.min(upper, Math.max(lower, value))
}

function limitOffset(offset: number, content: number, viewport: number): number {
  const slack = Math.max(0, content - viewport) / 2
  if (slack === 0) return 0
  return clamp(offset, -slack, slack)
}

/**
 * Compute the scale that fits an image inside the stage without upscaling it.
 * @param stage - viewport size available to the preview.
 * @param intrinsic - image size in intrinsic pixels; zero before the image loads.
 * @returns the fitting scale, never above 1 and never below the absolute floor.
 */
export function fitZoom(stage: ImageSize, intrinsic: ImageSize): number {
  if (stage.width <= 0 || stage.height <= 0 || intrinsic.width <= 0 || intrinsic.height <= 0) return 1
  const width = Math.max(1, stage.width - IMAGE_ZOOM.inset * 2) / intrinsic.width
  const height = Math.max(1, stage.height - IMAGE_ZOOM.inset * 2) / intrinsic.height
  return Math.max(IMAGE_ZOOM.minimum, Math.min(1, width, height))
}

/**
 * Compute the largest scale the lightbox allows for one fitted image.
 * @param fit - scale that fits the image to the stage.
 * @returns the largest scale the lightbox allows, generous enough to inspect a fitted-down large image.
 */
export function maximumZoom(fit: number): number {
  return Math.max(fit, 1) * IMAGE_ZOOM.maximumFactor
}

/**
 * Clamp a view to the zoom and pan limits of the stage.
 * @param view - requested view.
 * @param fit - scale that fits the image to the stage.
 * @param intrinsic - image size in intrinsic pixels.
 * @param stage - viewport size.
 * @returns the view with its scale and offsets inside the limits.
 */
export function clampView(view: ImageView, fit: number, intrinsic: ImageSize, stage: ImageSize): ImageView {
  const zoom = clamp(view.zoom, fit, maximumZoom(fit))
  return {
    zoom,
    x: limitOffset(view.x, intrinsic.width * zoom, stage.width),
    y: limitOffset(view.y, intrinsic.height * zoom, stage.height),
  }
}

/** A stage-relative pointer position. */
export interface StagePoint {
  readonly x: number
  readonly y: number
}

/**
 * Scale around a stage point so the image pixel under it stays put.
 * @param view - current view.
 * @param zoom - requested scale.
 * @param origin - stage-relative anchor.
 * @param fit - scale that fits the image to the stage.
 * @param intrinsic - image size in intrinsic pixels.
 * @param stage - viewport size.
 * @returns the anchored view, clamped to the limits.
 */
export function zoomAround(
  view: ImageView,
  zoom: number,
  origin: StagePoint,
  fit: number,
  intrinsic: ImageSize,
  stage: ImageSize,
): ImageView {
  const target = clamp(zoom, fit, maximumZoom(fit))
  if (target === view.zoom) return clampView(view, fit, intrinsic, stage)
  const ratio = target / view.zoom
  const offsetX = origin.x - stage.width / 2
  const offsetY = origin.y - stage.height / 2
  return clampView({
    zoom: target,
    x: offsetX - (offsetX - view.x) * ratio,
    y: offsetY - (offsetY - view.y) * ratio,
  }, fit, intrinsic, stage)
}

/**
 * Move the image by a stage-relative delta.
 * @param view - current view.
 * @param delta - stage-relative movement.
 * @param fit - scale that fits the image to the stage.
 * @param intrinsic - image size in intrinsic pixels.
 * @param stage - viewport size.
 * @returns the moved view, clamped to the limits.
 */
export function panBy(
  view: ImageView,
  delta: StagePoint,
  fit: number,
  intrinsic: ImageSize,
  stage: ImageSize,
): ImageView {
  return clampView({ zoom: view.zoom, x: view.x + delta.x, y: view.y + delta.y }, fit, intrinsic, stage)
}
