/** Host-side validation behavior that needs no Cordis composition. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { parseArguments, readPngDimensions, saveFigure } from '../src/index.ts'

/**
 * Build a 24-byte PNG header carrying the requested dimensions.
 * @param width - declared width.
 * @param height - declared height.
 * @returns the header bytes.
 */
function pngHeader(width: number, height: number): Uint8Array {
  const data = new Uint8Array(24)
  data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  data.set([0x00, 0x00, 0x00, 0x0d], 8)
  data.set([0x49, 0x48, 0x44, 0x52], 12)
  const view = new DataView(data.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return data
}

describe('readPngDimensions', () => {
  it('reads the declared pixel size', () => {
    expect(readPngDimensions(pngHeader(640, 480))).toEqual({ width: 640, height: 480 })
  })

  it('rejects bytes without the PNG signature', () => {
    const bytes = pngHeader(10, 10)
    bytes[0] = 0
    expect(readPngDimensions(bytes)).toBeUndefined()
  })

  it('rejects a truncated header', () => {
    expect(readPngDimensions(new Uint8Array([0x89, 0x50]))).toBeUndefined()
  })
})

describe('saveFigure', () => {
  it('writes the PNG under .dsh/figures and reports a workspace-relative path', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'dsh-figure-'))
    try {
      const bytes = pngHeader(12, 8)
      const path = await saveFigure(cwd, bytes)
      expect(path.startsWith('.dsh/figures/mermaid-')).toBe(true)
      expect(new Uint8Array(await readFile(join(cwd, path)))).toEqual(bytes)
    } finally {
      await rm(cwd, { recursive: true, force: true })
    }
  })

  it('rejects when the working directory is a file', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-figure-'))
    const file = join(directory, 'workspace')
    try {
      await writeFile(file, 'not a directory')
      await expect(saveFigure(file, pngHeader(2, 2))).rejects.toThrow()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})

describe('parseArguments', () => {
  it('fills the documented defaults', () => {
    expect(parseArguments({ mermaid: 'graph TD; A-->B' })).toEqual({
      source: 'graph TD; A-->B',
      theme: 'default',
      scale: 2,
    })
  })

  it('keeps a requested theme, scale and background', () => {
    expect(parseArguments({ mermaid: 'pie', theme: 'dark', scale: 3, background: '#112233' })).toEqual({
      source: 'pie',
      theme: 'dark',
      scale: 3,
      background: '#112233',
    })
  })

  it.each([
    ['empty source', { mermaid: '   ' }],
    ['unknown theme', { mermaid: 'pie', theme: 'neon' }],
    ['scale below range', { mermaid: 'pie', scale: 0 }],
    ['scale above range', { mermaid: 'pie', scale: 5 }],
    ['fractional scale', { mermaid: 'pie', scale: 1.5 }],
    ['malformed background', { mermaid: 'pie', background: 'red' }],
  ])('rejects %s', (_label, args) => {
    expect(() => parseArguments(args as Parameters<typeof parseArguments>[0])).toThrow(ToolArgsError)
  })
})
