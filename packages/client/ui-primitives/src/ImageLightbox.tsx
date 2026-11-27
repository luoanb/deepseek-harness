import type { CSSProperties, HTMLAttributes } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconCloseOutlineRegular } from './icons/index.tsx'
import { menuPopupSelector } from './useModalLayer.ts'
import { clampView, fitZoom, maximumZoom, panBy, zoomAround, type ImageSize, type ImageView, type StagePoint } from './image-zoom.ts'
import css from './ImageLightbox.module.css'

/** Lightbox strings the owner resolves from its own locale namespace. */
export interface ImageLightboxLabels {
  /** Accessible name of the preview dialog. */
  dialog: string
  /** Accessible label of the close control. */
  close: string
  /** Accessible label of the zoom-in control; omitted, the zoom toolbar is hidden. */
  zoomIn?: string | undefined
  /** Accessible label of the zoom-out control. */
  zoomOut?: string | undefined
  /** Accessible label of the fit-to-window control. */
  fit?: string | undefined
}

/** Multiplier of one toolbar or keyboard zoom step. */
const ZOOM_STEP = 1.4
/** Scale change per wheel pixel; trackpad pinch arrives as ctrl+wheel. */
const WHEEL_RATE = 0.002
/** Keyboard pan distance. */
const PAN_STEP = 48
/** Scale a double click reaches before it returns to fit. */
const DOUBLE_CLICK_ZOOM = 2

const EMPTY_SIZE: ImageSize = { width: 0, height: 0 }

interface Sweep {
  readonly pointerId: number
  readonly from: StagePoint
  readonly view: ImageView
}

/**
 * Document-level original-image preview opened by clicking a thumbnail.
 * Fits the image to the window, then supports wheel or pinch zoom, drag
 * panning, double-click zoom, and keyboard zoom and pan. Closes on Escape,
 * backdrop press, or the close control, and restores focus to the opener on
 * unmount. Rendered through a body portal: an opener inside a transformed or
 * filtered ancestor would otherwise trap the fixed backdrop in that
 * ancestor's box instead of covering the viewport.
 *
 * @param props.src - the original image URL.
 * @param props.alt - the image's alt text.
 * @param props.labels - dialog, close-control, and optional zoom-control strings.
 * @param props.contextMenuProps - optional original-image gesture bindings.
 * @param props.onClose - dismiss callback owned by the opener.
 * @returns the modal preview dialog.
 */
export function ImageLightbox({ src, alt, labels, onClose, contextMenuProps }: {
  src: string
  alt: string
  labels: ImageLightboxLabels
  onClose: () => void
  contextMenuProps?: Pick<HTMLAttributes<HTMLElement>, 'onContextMenu' | 'onKeyDown' | 'tabIndex'> | undefined
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const restoreRef = useRef<HTMLElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const intrinsic = useRef<ImageSize>(EMPTY_SIZE)
  const sweep = useRef<Sweep | null>(null)
  const touches = useRef(new Map<number, StagePoint>())
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)
  const [fit, setFit] = useState(1)
  const [loaded, setLoaded] = useState(false)
  const [view, setView] = useState<ImageView>({ zoom: 1, x: 0, y: 0 })

  const stageSize = (): ImageSize => {
    const node = stageRef.current as HTMLDivElement
    return { width: node.clientWidth, height: node.clientHeight }
  }
  const stagePoint = (clientX: number, clientY: number): StagePoint => {
    const bounds = (stageRef.current as HTMLDivElement).getBoundingClientRect()
    return { x: clientX - bounds.left, y: clientY - bounds.top }
  }
  const zoomBy = useCallback((factor: number): void => {
    const stage = stageSize()
    const origin = { x: stage.width / 2, y: stage.height / 2 }
    setView(current => zoomAround(current, current.zoom * factor, origin, fit, intrinsic.current, stage))
  }, [fit])
  const fitView = useCallback((): void => {
    setView(clampView({ zoom: fit, x: 0, y: 0 }, fit, intrinsic.current, stageSize()))
  }, [fit])
  const panByStep = useCallback((delta: StagePoint): void => {
    setView(current => panBy(current, delta, fit, intrinsic.current, stageSize()))
  }, [fit])

  useEffect(() => {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      // A portaled image menu owns Escape and Tab until it returns focus.
      if (event.defaultPrevented || document.activeElement?.closest(menuPopupSelector)) return
      if (event.key === 'Escape') { event.stopPropagation(); onClose() }
      if (event.key === 'Tab') { event.preventDefault(); closeRef.current?.focus() }
      if (event.key === '+' || event.key === '=') { event.preventDefault(); zoomBy(ZOOM_STEP) }
      if (event.key === '-' || event.key === '_') { event.preventDefault(); zoomBy(1 / ZOOM_STEP) }
      if (event.key === '0') { event.preventDefault(); fitView() }
      if (event.key === 'ArrowLeft') { event.preventDefault(); panByStep({ x: PAN_STEP, y: 0 }) }
      if (event.key === 'ArrowRight') { event.preventDefault(); panByStep({ x: -PAN_STEP, y: 0 }) }
      if (event.key === 'ArrowUp') { event.preventDefault(); panByStep({ x: 0, y: PAN_STEP }) }
      if (event.key === 'ArrowDown') { event.preventDefault(); panByStep({ x: 0, y: -PAN_STEP }) }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      restoreRef.current?.focus()
    }
  }, [fitView, onClose, panByStep, zoomBy])

  useEffect(() => {
    const node = stageRef.current as HTMLDivElement
    const onWheel = (event: WheelEvent): void => {
      if (event.deltaY === 0) return
      event.preventDefault()
      const origin = stagePoint(event.clientX, event.clientY)
      const next = (current: ImageView) => zoomAround(current, current.zoom * Math.exp(-event.deltaY * WHEEL_RATE), origin, fit,
        intrinsic.current, stageSize())
      setView(next)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => { node.removeEventListener('wheel', onWheel) }
  }, [fit])

  const onLoad = (event: React.SyntheticEvent<HTMLImageElement>): void => {
    const image = event.currentTarget
    intrinsic.current = { width: image.naturalWidth, height: image.naturalHeight }
    const nextFit = fitZoom(stageSize(), intrinsic.current)
    setFit(nextFit)
    setLoaded(true)
    setView({ zoom: nextFit, x: 0, y: 0 })
  }
  const onPointerDown = (event: React.PointerEvent<HTMLImageElement>): void => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = stagePoint(event.clientX, event.clientY)
    touches.current.set(event.pointerId, point)
    if (touches.current.size === 1) {
      sweep.current = { pointerId: event.pointerId, from: point, view }
    }
    if (touches.current.size >= 2) {
      sweep.current = null
    }
  }
  const onPointerMove = (event: React.PointerEvent<HTMLImageElement>): void => {
    if (!touches.current.has(event.pointerId)) return
    const point = stagePoint(event.clientX, event.clientY)
    touches.current.set(event.pointerId, point)
    if (touches.current.size >= 2) {
      const [first, second] = Array.from(touches.current.values()) as [StagePoint, StagePoint]
      const distance = Math.hypot(first.x - second.x, first.y - second.y)
      const origin = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }
      const started = pinch.current
      if (started === null) {
        // The first move of a two-finger gesture only records its baseline.
        pinch.current = { distance, zoom: view.zoom }
        return
      }
      setView(current => zoomAround(current, started.zoom * (distance / Math.max(1, started.distance)), origin, fit,
        intrinsic.current, stageSize()))
      return
    }
    const started = sweep.current
    if (started === null) return
    setView(panBy(started.view, { x: point.x - started.from.x, y: point.y - started.from.y }, fit, intrinsic.current, stageSize()))
  }
  const releasePointer = (event: React.PointerEvent<HTMLImageElement>): void => {
    touches.current.delete(event.pointerId)
    if (sweep.current?.pointerId === event.pointerId) sweep.current = null
    pinch.current = null
  }
  const onDoubleClick = (event: React.MouseEvent<HTMLImageElement>): void => {
    event.preventDefault()
    const target = view.zoom >= DOUBLE_CLICK_ZOOM - 0.001 ? fit : Math.min(DOUBLE_CLICK_ZOOM, maximumZoom(fit))
    setView(zoomAround(view, target, stagePoint(event.clientX, event.clientY), fit, intrinsic.current, stageSize()))
  }

  const imageStyle = {
    '--lightbox-zoom': String(view.zoom),
    '--lightbox-x': `${String(view.x)}px`,
    '--lightbox-y': `${String(view.y)}px`,
  } as CSSProperties

  return createPortal(
    <div
      className={css.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={labels.dialog}
    >
      <div ref={stageRef} className={css.stage}>
        <div className={css.mask} aria-hidden="true" onMouseDown={onClose} />
        <img
          className={css.image}
          data-ready={loaded || undefined}
          style={imageStyle}
          src={src}
          alt={alt}
          draggable={false}
          onLoad={onLoad}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={releasePointer}
          onPointerCancel={releasePointer}
          onDoubleClick={onDoubleClick}
          {...contextMenuProps}
        />
        {labels.zoomIn === undefined || labels.zoomOut === undefined ? null : (
          <div className={css.toolbar} role="toolbar" aria-label={labels.dialog}>
            <button type="button" className={css.tool} aria-label={labels.zoomOut} onClick={() => { zoomBy(1 / ZOOM_STEP) }}>−</button>
            <button type="button" className={`${css.tool} ${css.scale}`} aria-label={labels.fit ?? labels.dialog} onClick={fitView}>
              {`${String(Math.round(view.zoom * 100))}%`}
            </button>
            <button type="button" className={css.tool} aria-label={labels.zoomIn} onClick={() => { zoomBy(ZOOM_STEP) }}>+</button>
          </div>
        )}
        <button ref={closeRef} type="button" className={css.close} aria-label={labels.close} onClick={onClose}>
          <IconCloseOutlineRegular size={16} />
        </button>
      </div>
    </div>,
    document.body,
  )
}
