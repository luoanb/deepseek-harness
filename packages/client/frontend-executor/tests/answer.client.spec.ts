/** Page answerer mapping from renderer failures to coded outcomes. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/client/mermaid.ts', () => {
  class MermaidRenderError extends Error {
    readonly code = 'mermaid-invalid' as const
  }
  return { MermaidRenderError, renderMermaid: vi.fn() }
})

vi.mock('../src/client/raster.ts', () => {
  class RasterError extends Error {
    readonly code: string
    constructor(message: string, code: string) {
      super(message)
      this.code = code
    }
  }
  return { RasterError, rasterize: vi.fn() }
})

import { MermaidRenderError, renderMermaid } from '../src/client/mermaid.ts'
import { RasterError, rasterize } from '../src/client/raster.ts'
import { answerRequest } from '../src/client/index.ts'

const renderMock = vi.mocked(renderMermaid)
const rasterMock = vi.mocked(rasterize)

const REQUEST = {
  requestId: 'r1',
  program: { kind: 'mermaid' as const, source: 'graph TD; A-->B' },
  scale: 2,
}

describe('answerRequest', () => {
  beforeEach(() => {
    renderMock.mockReset()
    rasterMock.mockReset()
  })

  it('renders and encodes one diagram', async () => {
    renderMock.mockResolvedValue({ svg: '<svg/>', width: 100, height: 50 })
    rasterMock.mockResolvedValue({ bytes: new Uint8Array([1, 2, 3]), width: 200, height: 100 })
    await expect(answerRequest(REQUEST)).resolves.toEqual({
      kind: 'rendered',
      png: 'AQID',
      width: 200,
      height: 100,
    })
    expect(rasterMock).toHaveBeenCalledWith({ svg: '<svg/>', scale: 2 })
  })

  it('refuses an unsupported scale before rendering', async () => {
    await expect(answerRequest({ ...REQUEST, scale: 9 })).resolves.toMatchObject({
      kind: 'failed',
      code: 'program-invalid',
    })
    expect(renderMock).not.toHaveBeenCalled()
  })

  it('reports mermaid rejection as mermaid-invalid', async () => {
    renderMock.mockRejectedValue(new MermaidRenderError('Parse error on line 1'))
    await expect(answerRequest(REQUEST)).resolves.toEqual({
      kind: 'failed',
      code: 'mermaid-invalid',
      message: 'Parse error on line 1',
    })
  })

  it('reports raster rejection with its code', async () => {
    renderMock.mockResolvedValue({ svg: '<svg/>', width: 100, height: 50 })
    rasterMock.mockRejectedValue(new RasterError('too large', 'artifact-too-large'))
    await expect(answerRequest(REQUEST)).resolves.toEqual({
      kind: 'failed',
      code: 'artifact-too-large',
      message: 'too large',
    })
  })

  it('answers an already-interrupted request without rendering', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(answerRequest({ ...REQUEST, signal: controller.signal })).resolves.toMatchObject({
      kind: 'failed',
      code: 'frontend-cancelled',
    })
    expect(renderMock).not.toHaveBeenCalled()
  })
})
