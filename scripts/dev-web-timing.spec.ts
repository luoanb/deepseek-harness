import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROBE,
  DEFAULT_ROUNDS,
  DEFAULT_TIMEOUT_MS,
  markerFor,
  parseTimingArguments,
  readyUrlOf,
  rewriteProbe,
  summarize,
  waitForMarker,
} from './dev-web-timing.ts'

const base = resolve('/repo')

describe('parseTimingArguments', () => {
  it('applies defaults and forwards nothing', () => {
    const parsed = parseTimingArguments([], base)
    expect(parsed.rounds).toBe(DEFAULT_ROUNDS)
    expect(parsed.timeoutMs).toBe(DEFAULT_TIMEOUT_MS)
    expect(parsed.jsonPath).toBeUndefined()
    expect(parsed.forwarded).toEqual([])
    expect(parsed.probe.needle).toBe(DEFAULT_PROBE.needle)
  })

  it('reads timed flags and keeps their order out of the forwarded arguments', () => {
    const parsed = parseTimingArguments(
      ['--rounds', '5', '--timeout', '9000', '--json', 'report.json', '--skip-build'],
      base,
    )
    expect(parsed.rounds).toBe(5)
    expect(parsed.timeoutMs).toBe(9_000)
    expect(parsed.jsonPath).toBe(resolve('report.json'))
    expect(parsed.forwarded).toEqual(['--skip-build'])
  })

  it('resolves probe overrides against the repository root', () => {
    const parsed = parseTimingArguments(
      ['--probe-source', 'packages/a/src/b.ts', '--probe-needle', "'x'", '--probe-artifact', 'packages/a/lib/client.js'],
      base,
    )
    expect(parsed.probe).toEqual({
      source: resolve(base, 'packages/a/src/b.ts'),
      needle: "'x'",
      artifact: resolve(base, 'packages/a/lib/client.js'),
    })
  })

  it('rejects a missing or non-positive value instead of guessing', () => {
    expect(() => parseTimingArguments(['--rounds'], base)).toThrow('--rounds needs a value')
    expect(() => parseTimingArguments(['--rounds', '0'], base)).toThrow('positive integer')
    expect(() => parseTimingArguments(['--timeout', '1.5'], base)).toThrow('positive integer')
  })

  it('forwards dev-web flags it does not own', () => {
    const parsed = parseTimingArguments(['--poll=750', '--port', '3081'], base)
    expect(parsed.forwarded).toEqual(['--poll=750', '--port', '3081'])
  })
})

describe('markerFor', () => {
  it('distinguishes rounds and runs', () => {
    expect(markerFor(1, 'aaaaaa')).not.toBe(markerFor(2, 'aaaaaa'))
    expect(markerFor(1, 'aaaaaa')).not.toBe(markerFor(1, 'bbbbbb'))
  })
})

describe('rewriteProbe', () => {
  it('replaces the single literal with a quoted marker', () => {
    const text = "export const en = { 'hero.headline': 'Into the Unknown' }\n"
    expect(rewriteProbe(text, "'Into the Unknown'", 'MARKER')).toBe(
      "export const en = { 'hero.headline': 'MARKER' }\n",
    )
  })

  it('refuses an absent or repeated literal', () => {
    expect(() => rewriteProbe("const a = 'x'\n", "'y'", 'M')).toThrow('occurs 0 times')
    expect(() => rewriteProbe("const a = 'x' + 'x'\n", "'x'", 'M')).toThrow('occurs 2 times')
  })
})

describe('summarize', () => {
  it('reports min, middle value, and max for odd counts', () => {
    expect(summarize([3_000, 1_000, 2_000])).toEqual({ min: 1_000, median: 2_000, max: 3_000 })
  })

  it('averages the two middle values for even counts', () => {
    expect(summarize([4_000, 1_000, 3_000, 2_000])).toEqual({ min: 1_000, median: 2_500, max: 4_000 })
  })

  it('refuses an empty measurement set', () => {
    expect(() => summarize([])).toThrow('at least one measurement')
  })
})

describe('readyUrlOf', () => {
  it('extracts the advertised URL from the readiness line', () => {
    expect(readyUrlOf('dsh web: http://127.0.0.1:4567')).toBe('http://127.0.0.1:4567')
  })

  it('ignores other output', () => {
    expect(readyUrlOf('dev-web: watching 3 packages')).toBeUndefined()
  })
})

describe('default probe', () => {
  it('keeps its literal present exactly once in the edited source', () => {
    const source = readFileSync(DEFAULT_PROBE.source, 'utf8')
    const occurrences = source.split(DEFAULT_PROBE.needle).length - 1
    expect(occurrences, 'update DEFAULT_PROBE.needle in scripts/dev-web-timing.ts').toBe(1)
  })
})

describe('waitForMarker', () => {
  it('times out with the artifact path in the message', async () => {
    const world = mkdtempSync(join(tmpdir(), 'dsh-dev-web-timing-'))
    try {
      const artifact = join(world, 'client.js')
      writeFileSync(artifact, 'export const bundle = 1\n')
      await expect(waitForMarker(artifact, 'MARKER', 50)).rejects.toThrow(
        'did not receive the marker within 50ms',
      )
    } finally {
      rmSync(world, { recursive: true, force: true })
    }
  })
})
