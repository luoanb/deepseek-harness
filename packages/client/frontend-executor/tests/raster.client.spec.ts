/** Media and document-size behavior that runs without a browser. */
import { describe, expect, it } from 'vitest'
import { RasterError, assertSafeSvg, parseSvgSize } from '../src/client/raster.ts'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><g/></svg>'

describe('assertSafeSvg', () => {
  it('accepts a self-contained diagram', () => {
    expect(() => { assertSafeSvg(SVG) }).not.toThrow()
  })

  it('rejects an empty document', () => {
    expect(() => { assertSafeSvg('   ') }).toThrow(RasterError)
  })

  it.each([
    ['script', '<svg><script>alert(1)</script></svg>'],
    ['an event handler', '<svg><rect onclick="go()"/></svg>'],
    ['an external href', '<svg><image href="https://example.com/a.png"/></svg>'],
    ['a stylesheet import', '<svg><style>@import url(x.css);</style></svg>'],
    ['an external url reference', '<svg><style>rect{fill:url(https://example.com/a.svg)}</style></svg>'],
  ])('rejects %s', (_label, svg) => {
    expect(() => { assertSafeSvg(svg) }).toThrow(RasterError)
  })
})

describe('parseSvgSize', () => {
  it('reads a viewBox viewport', () => {
    expect(parseSvgSize('<svg viewBox="0 0 320 180"/>')).toEqual({ width: 320, height: 180 })
  })

  it('derives the viewport size from its origin', () => {
    expect(parseSvgSize('<svg viewBox="-10 -20 140 70"/>')).toEqual({ width: 140, height: 70 })
  })

  it('falls back to width and height attributes', () => {
    expect(parseSvgSize('<svg width="200px" height="100"/>')).toEqual({ width: 200, height: 100 })
  })

  it('rejects a viewport without positive size', () => {
    expect(parseSvgSize('<svg width="0" height="100"/>')).toBeUndefined()
    expect(parseSvgSize('<svg/>')).toBeUndefined()
  })
})
