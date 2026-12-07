// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { ImageLightbox } from '../src/client/ImageLightbox.tsx'
import { Menu } from '../src/client/Menu.tsx'
import { fitZoom } from '../src/client/image-zoom.ts'

afterEach(cleanup)

const labels = { dialog: '原图预览', close: '关闭原图预览' }
const zoomLabels = { ...labels, zoomIn: '放大', zoomOut: '缩小', fit: '适应窗口' }
const stage = (view: ReturnType<typeof render>): HTMLElement => view.getByRole('img').parentElement as HTMLElement

function sizeStage(view: ReturnType<typeof render>, width: number, height: number): HTMLElement {
  const node = stage(view)
  Object.defineProperty(node, 'clientWidth', { configurable: true, value: width })
  Object.defineProperty(node, 'clientHeight', { configurable: true, value: height })
  return node
}

function loadImage(view: ReturnType<typeof render>, width: number, height: number): HTMLImageElement {
  const image = view.getByRole('img') as HTMLImageElement
  Object.defineProperty(image, 'naturalWidth', { configurable: true, value: width })
  Object.defineProperty(image, 'naturalHeight', { configurable: true, value: height })
  fireEvent.load(image)
  return image
}

const zoomOf = (image: Element): number => Number.parseFloat((image as HTMLElement).style.getPropertyValue('--lightbox-zoom'))

describe('ImageLightbox', () => {
  // jsdom exposes no pointer-capture implementation; the dialog only needs it not to throw.
  beforeEach(() => {
    Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, writable: true, value: () => {} })
    Object.defineProperty(Element.prototype, 'releasePointerCapture', { configurable: true, writable: true, value: () => {} })
  })
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'setPointerCapture')
    Reflect.deleteProperty(Element.prototype, 'releasePointerCapture')
  })

  it('focuses its close control, closes by button and Escape, and restores focus', () => {
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const onClose = vi.fn()
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={labels} onClose={onClose} />)
    const close = view.getByRole('button', { name: '关闭原图预览' })
    expect(document.activeElement).toBe(close)
    fireEvent.keyDown(window, { key: 'a' })
    expect(onClose).not.toHaveBeenCalled()
    const outerKey = vi.fn()
    document.body.addEventListener('keydown', outerKey)
    try {
      fireEvent.keyDown(close, { key: 'Escape' })
      expect(outerKey).not.toHaveBeenCalled()
    } finally { document.body.removeEventListener('keydown', outerKey) }
    fireEvent.click(close)
    expect(onClose).toHaveBeenCalledTimes(2)
    view.unmount()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('tolerates a focus owner it cannot restore (no active element at mount)', () => {
    // jsdom always reports body as the fallback active element; stub the
    // element-less state a detached focus can leave.
    Object.defineProperty(document, 'activeElement', { configurable: true, get: () => null })
    try {
      const view = render(<ImageLightbox src="blob:original" alt="原图" labels={labels} onClose={vi.fn()} />)
      view.unmount()
    } finally {
      delete (document as { activeElement?: unknown }).activeElement
    }
  })

  it('closes on a mask press but not on a press over the image', () => {
    const onClose = vi.fn()
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={labels} onClose={onClose} />)
    fireEvent.mouseDown(view.getByRole('img'))
    expect(onClose).not.toHaveBeenCalled()
    const mask = document.querySelector('[aria-hidden="true"]') as HTMLElement
    fireEvent.mouseDown(mask)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('fits a loaded image inside the stage and hides the zoom toolbar without labels', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={labels} onClose={vi.fn()} />)
    sizeStage(view, 800, 600)
    const image = loadImage(view, 1600, 1200)
    expect(zoomOf(image)).toBeCloseTo(fitZoom({ width: 800, height: 600 }, { width: 1600, height: 1200 }))
    expect(image.hasAttribute('data-ready')).toBe(true)
    expect(view.queryByRole('toolbar')).toBeNull()
  })

  it('zooms with the toolbar, reports the scale, and returns to fit', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={zoomLabels} onClose={vi.fn()} />)
    sizeStage(view, 800, 600)
    const image = loadImage(view, 1600, 1200)
    const fit = zoomOf(image)
    fireEvent.click(view.getByRole('button', { name: '放大' }))
    expect(zoomOf(image)).toBeCloseTo(fit * 1.4)
    fireEvent.click(view.getByRole('button', { name: '缩小' }))
    expect(zoomOf(image)).toBeCloseTo(fit)
    fireEvent.click(view.getByRole('button', { name: '放大' }))
    fireEvent.click(view.getByRole('button', { name: '适应窗口' }))
    expect(zoomOf(image)).toBeCloseTo(fit)
    expect(view.getByRole('button', { name: '适应窗口' }).textContent).toBe(`${String(Math.round(fit * 100))}%`)
  })

  it('falls back to the dialog label when the fit label is absent', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={{ ...labels, zoomIn: '放大', zoomOut: '缩小' }} onClose={vi.fn()} />)
    expect(view.getByRole('button', { name: '原图预览' })).toBeTruthy()
  })

  it('zooms around the wheel position and ignores empty wheel deltas', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={zoomLabels} onClose={vi.fn()} />)
    const node = sizeStage(view, 800, 600)
    const image = loadImage(view, 1600, 1200)
    const fit = zoomOf(image)
    fireEvent.wheel(node, { deltaY: 0, clientX: 600, clientY: 300 })
    expect(zoomOf(image)).toBeCloseTo(fit)
    fireEvent.wheel(node, { deltaY: -200, clientX: 600, clientY: 300 })
    expect(zoomOf(image)).toBeGreaterThan(fit)
    // Anchored on a point right of center, the image shifts left, then stops at its pan limit.
    expect(Number.parseFloat(image.style.getPropertyValue('--lightbox-x'))).toBeLessThan(0)
  })

  it('stops at the zoom limits instead of leaving a sliver or blowing up', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={zoomLabels} onClose={vi.fn()} />)
    const node = sizeStage(view, 800, 600)
    const image = loadImage(view, 1600, 1200)
    const fit = zoomOf(image)
    for (let step = 0; step < 12; step++) fireEvent.click(view.getByRole('button', { name: '放大' }))
    expect(zoomOf(image)).toBeCloseTo(4)
    for (let step = 0; step < 12; step++) fireEvent.click(view.getByRole('button', { name: '缩小' }))
    expect(zoomOf(image)).toBeCloseTo(fit)
    // Wheel deltas clamp too.
    fireEvent.wheel(node, { deltaY: -4000, clientX: 400, clientY: 300 })
    expect(zoomOf(image)).toBeCloseTo(4)
    fireEvent.wheel(node, { deltaY: 4000, clientX: 400, clientY: 300 })
    expect(zoomOf(image)).toBeCloseTo(fit)
  })

  it('pans a zoomed image with a drag and clamps it at the stage edge', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={zoomLabels} onClose={vi.fn()} />)
    sizeStage(view, 800, 600)
    const image = loadImage(view, 1600, 1200)
    fireEvent.click(view.getByRole('button', { name: '放大' }))
    fireEvent.click(view.getByRole('button', { name: '放大' }))
    fireEvent.pointerDown(image, { pointerId: 1, button: 0, clientX: 400, clientY: 300 })
    fireEvent.pointerMove(image, { pointerId: 1, clientX: 600, clientY: 400 })
    expect(Number.parseFloat(image.style.getPropertyValue('--lightbox-x'))).toBeGreaterThan(0)
    expect(Number.parseFloat(image.style.getPropertyValue('--lightbox-y'))).toBeGreaterThan(0)
    fireEvent.pointerMove(image, { pointerId: 1, clientX: 4000, clientY: 4000 })
    const slackX = (1600 * zoomOf(image) - 800) / 2
    const slackY = (1200 * zoomOf(image) - 600) / 2
    expect(Number.parseFloat(image.style.getPropertyValue('--lightbox-x'))).toBeCloseTo(slackX)
    expect(Number.parseFloat(image.style.getPropertyValue('--lightbox-y'))).toBeCloseTo(slackY)
    fireEvent.pointerUp(image, { pointerId: 1 })
    fireEvent.pointerMove(image, { pointerId: 1, clientX: 0, clientY: 0 })
    expect(Number.parseFloat(image.style.getPropertyValue('--lightbox-x'))).toBeCloseTo(slackX)
  })

  it('ignores a non-primary press and moves from a pointer it did not arm', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={zoomLabels} onClose={vi.fn()} />)
    sizeStage(view, 800, 600)
    const image = loadImage(view, 1600, 1200)
    fireEvent.pointerDown(image, { pointerId: 1, button: 2, clientX: 400, clientY: 300 })
    fireEvent.pointerMove(image, { pointerId: 1, clientX: 700, clientY: 300 })
    expect(Number.parseFloat(image.style.getPropertyValue('--lightbox-x'))).toBeCloseTo(0)
  })

  it('pinches to zoom and leaves the remaining finger to a later drag', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={zoomLabels} onClose={vi.fn()} />)
    sizeStage(view, 800, 600)
    const image = loadImage(view, 1600, 1200)
    const fit = zoomOf(image)
    fireEvent.pointerDown(image, { pointerId: 1, button: 0, clientX: 300, clientY: 300 })
    fireEvent.pointerDown(image, { pointerId: 2, button: 0, clientX: 500, clientY: 300 })
    fireEvent.pointerMove(image, { pointerId: 1, clientX: 300, clientY: 300 })
    fireEvent.pointerMove(image, { pointerId: 2, clientX: 500, clientY: 300 })
    expect(zoomOf(image)).toBeCloseTo(fit)
    fireEvent.pointerMove(image, { pointerId: 2, clientX: 700, clientY: 300 })
    expect(zoomOf(image)).toBeGreaterThan(fit)
    fireEvent.pointerUp(image, { pointerId: 2 })
    // One finger left, no sweep armed: the move is a no-op until the next press.
    fireEvent.pointerMove(image, { pointerId: 1, clientX: 0, clientY: 0 })
    fireEvent.pointerCancel(image, { pointerId: 1 })
    expect(zoomOf(image)).toBeGreaterThan(fit)
  })

  it('toggles between actual size and fit on double click', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={zoomLabels} onClose={vi.fn()} />)
    sizeStage(view, 800, 600)
    const image = loadImage(view, 1600, 1200)
    const fit = zoomOf(image)
    fireEvent.doubleClick(image, { clientX: 400, clientY: 300 })
    expect(zoomOf(image)).toBeCloseTo(2)
    fireEvent.doubleClick(image, { clientX: 400, clientY: 300 })
    expect(zoomOf(image)).toBeCloseTo(fit)
  })

  it('zooms and pans from the keyboard without reopening the dialog', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={zoomLabels} onClose={vi.fn()} />)
    sizeStage(view, 800, 600)
    const image = loadImage(view, 1600, 1200)
    const fit = zoomOf(image)
    fireEvent.keyDown(window, { key: '+' })
    expect(zoomOf(image)).toBeGreaterThan(fit)
    fireEvent.keyDown(window, { key: '=' })
    fireEvent.keyDown(window, { key: '-' })
    fireEvent.keyDown(window, { key: '_' })
    fireEvent.keyDown(window, { key: '0' })
    expect(zoomOf(image)).toBeCloseTo(fit)
    fireEvent.keyDown(window, { key: '+' })
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    fireEvent.keyDown(window, { key: 'ArrowUp' })
    fireEvent.keyDown(window, { key: 'ArrowDown' })
    expect(zoomOf(image)).toBeGreaterThan(fit)
  })

  it('does not fit before intrinsic pixels are known', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={zoomLabels} onClose={vi.fn()} />)
    sizeStage(view, 800, 600)
    expect(zoomOf(view.getByRole('img'))).toBe(1)
  })

  it('keeps Tab inside the dialog by focusing the close control', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={labels} onClose={vi.fn()} />)
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    try {
      fireEvent.keyDown(window, { key: 'Tab' })
      expect(document.activeElement).toBe(view.getByRole('button', { name: '关闭原图预览' }))
    } finally { outside.remove() }
  })

  it('keeps the last two of three fingers on the pinch gesture', () => {
    const view = render(<ImageLightbox src="blob:original" alt="原图" labels={zoomLabels} onClose={vi.fn()} />)
    sizeStage(view, 800, 600)
    const image = loadImage(view, 1600, 1200)
    const fit = zoomOf(image)
    fireEvent.pointerDown(image, { pointerId: 1, button: 0, clientX: 200, clientY: 300 })
    fireEvent.pointerDown(image, { pointerId: 2, button: 0, clientX: 400, clientY: 300 })
    fireEvent.pointerDown(image, { pointerId: 3, button: 0, clientX: 600, clientY: 300 })
    fireEvent.pointerMove(image, { pointerId: 1, clientX: 200, clientY: 300 })
    fireEvent.pointerMove(image, { pointerId: 2, clientX: 500, clientY: 300 })
    fireEvent.pointerMove(image, { pointerId: 3, clientX: 700, clientY: 300 })
    expect(zoomOf(image)).toBeGreaterThan(fit)
  })
})

it('leaves Escape to an open context menu before closing the image', () => {
  const onClose = vi.fn()
  const view = render(<ImageLightbox src="blob:original" alt="Image" labels={labels} onClose={onClose} />)
  const menu = document.createElement('div')
  menu.setAttribute('role', 'menu')
  menu.tabIndex = 0
  document.body.append(menu)
  menu.focus()
  try {
    fireEvent.keyDown(view.getByRole('button'), { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
  } finally { menu.remove() }
  fireEvent.keyDown(view.getByRole('button'), { key: 'Escape' })
  expect(onClose).toHaveBeenCalledOnce()
})

it('leaves Tab and Escape to the search controls in a portaled image menu', () => {
  const onClose = vi.fn()
  function Preview() {
    const [point, setPoint] = useState<{ x: number; y: number }>()
    return <>
      <ImageLightbox src="blob:original" alt="Image" labels={labels} onClose={onClose}
        contextMenuProps={{ tabIndex: 0, onContextMenu: (event) => {
          event.preventDefault()
          setPoint({ x: event.clientX, y: event.clientY })
        } }} />
      <Menu open={point !== undefined} anchor={null} anchorPoint={point} portal contextual
        search={{ label: 'Search actions', clearLabel: 'Clear search', value: '', onChange: () => {} }}
        items={[{ id: 'copy', label: 'Copy image' }]} onClose={() => { setPoint(undefined) }} />
    </>
  }
  const view = render(<Preview />)
  const image = view.getByRole('img')
  image.focus()
  fireEvent.contextMenu(image)
  const search = view.getByRole('searchbox', { name: 'Search actions' })
  const clear = view.getByRole('button', { name: 'Clear search' })
  expect(document.activeElement).toBe(search)
  expect(fireEvent.keyDown(search, { key: 'Tab' })).toBe(true)
  clear.focus()
  fireEvent.keyDown(clear, { key: 'Tab' })
  expect(document.activeElement).toBe(view.getByRole('menuitem', { name: 'Copy image' }))
  clear.focus()
  fireEvent.keyDown(clear, { key: 'Escape' })
  expect(view.queryByRole('searchbox')).toBeNull()
  expect(document.activeElement).toBe(image)
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.keyDown(image, { key: 'Escape' })
  expect(onClose).toHaveBeenCalledOnce()
})
