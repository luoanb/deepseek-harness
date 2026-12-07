// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { IMAGE_ZOOM, clampView, fitZoom, maximumZoom, panBy, zoomAround, type ImageView } from '../src/client/image-zoom.ts'

const stage = { width: 800, height: 600 }
const intrinsic = { width: 1600, height: 1200 }
const fitted: ImageView = { zoom: 0.44675, x: 0, y: 0 }

describe('fitZoom', () => {
  it('fits the longest edge and never upscales', () => {
    expect(fitZoom(stage, intrinsic)).toBeCloseTo((600 - IMAGE_ZOOM.inset * 2) / 1200)
    expect(fitZoom(stage, { width: 200, height: 100 })).toBe(1)
  })

  it('falls back to actual size without usable measurements', () => {
    expect(fitZoom({ width: 0, height: 600 }, intrinsic)).toBe(1)
    expect(fitZoom(stage, { width: 0, height: 1200 })).toBe(1)
  })

  it('never drops below the absolute floor', () => {
    expect(fitZoom({ width: 10, height: 10 }, { width: 100000, height: 100000 })).toBe(IMAGE_ZOOM.minimum)
  })
})

describe('maximumZoom', () => {
  it('allows four times actual size, and more than the fit for a fitted-down image', () => {
    expect(maximumZoom(1)).toBe(4)
    expect(maximumZoom(0.25)).toBe(4)
  })
})

describe('clampView', () => {
  it('clamps zoom and pan to the limits', () => {
    const zoomed = clampView({ zoom: 10, x: 9999, y: -9999 }, 0.4, intrinsic, stage)
    expect(zoomed.zoom).toBe(4)
    expect(zoomed.x).toBe((1600 * 4 - 800) / 2)
    expect(zoomed.y).toBe(-(1200 * 4 - 600) / 2)
    expect(clampView({ zoom: 0.1, x: 0, y: 0 }, 0.4, intrinsic, stage).zoom).toBe(0.4)
  })

  it('centers content smaller than the stage', () => {
    const view = clampView({ zoom: 0.1, x: 40, y: -40 }, 0.1, intrinsic, stage)
    expect(view).toEqual({ zoom: 0.1, x: 0, y: 0 })
  })
})

describe('zoomAround', () => {
  it('keeps the anchored pixel under the same stage point', () => {
    const next = zoomAround(fitted, 0.9, { x: 600, y: 300 }, 0.4, intrinsic, stage)
    expect(next.zoom).toBeCloseTo(0.9)
    const axis = (offset: number, coordinate: number, zoom: number, center: number): number => (coordinate - center - offset) / zoom
    const before = { x: axis(fitted.x, 600, fitted.zoom, 400), y: axis(fitted.y, 300, fitted.zoom, 300) }
    const after = { x: axis(next.x, 600, next.zoom, 400), y: axis(next.y, 300, next.zoom, 300) }
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
  })

  it('clamps a requested scale outside the limits and re-clamps an unchanged view', () => {
    expect(zoomAround(fitted, 100, { x: 400, y: 300 }, 0.4, intrinsic, stage).zoom).toBe(4)
    expect(zoomAround(fitted, 0.01, { x: 400, y: 300 }, 0.4, intrinsic, stage).zoom).toBe(0.4)
    expect(zoomAround(fitted, fitted.zoom, { x: 400, y: 300 }, 0.4, intrinsic, stage)).toEqual(fitted)
  })
})

describe('panBy', () => {
  it('moves within the slack and stops at the edge', () => {
    const zoomed: ImageView = { zoom: 1, x: 0, y: 0 }
    expect(panBy(zoomed, { x: 100, y: -100 }, 0.4, intrinsic, stage)).toEqual({ zoom: 1, x: 100, y: -100 })
    expect(panBy(zoomed, { x: 9999, y: 9999 }, 0.4, intrinsic, stage)).toEqual({
      zoom: 1,
      x: (1600 - 800) / 2,
      y: (1200 - 600) / 2,
    })
  })
})
