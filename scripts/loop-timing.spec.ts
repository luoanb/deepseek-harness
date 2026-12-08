import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TIMEOUT_MS,
  isLoopId,
  parseBuildPhases,
  parseLoopArguments,
  parseVerifyPhases,
  readyUrlOf,
} from './loop-timing.ts'

describe('parseLoopArguments', () => {
  it('reads the loop and defaults', () => {
    const parsed = parseLoopArguments(['build'])
    expect(parsed.loop).toBe('build')
    expect(parsed.timeoutMs).toBe(DEFAULT_TIMEOUT_MS)
    expect(parsed.jsonPath).toBeUndefined()
    expect(parsed.forwarded).toEqual([])
  })

  it('accepts every loop id', () => {
    for (const loop of ['dev', 'verify', 'build', 'product'] as const) {
      expect(parseLoopArguments([loop]).loop).toBe(loop)
    }
  })

  it('keeps non-loop arguments out of the loop position', () => {
    const parsed = parseLoopArguments(['verify', '--base', 'HEAD~2', '--plan'])
    expect(parsed.loop).toBe('verify')
    expect(parsed.forwarded).toEqual(['--base', 'HEAD~2', '--plan'])
  })

  it('reads the report path and budget', () => {
    const parsed = parseLoopArguments(['dev', '--json', 'report.json', '--timeout', '5000'])
    expect(parsed.jsonPath?.endsWith('report.json')).toBe(true)
    expect(parsed.timeoutMs).toBe(5_000)
  })

  it('rejects a missing or invalid loop', () => {
    expect(() => parseLoopArguments([])).toThrow('expected one of')
    expect(() => parseLoopArguments(['--json', 'x.json'])).toThrow('expected one of')
  })

  it('rejects a bad budget instead of defaulting', () => {
    expect(() => parseLoopArguments(['build', '--timeout'])).toThrow('--timeout needs a value')
    expect(() => parseLoopArguments(['build', '--timeout', '0'])).toThrow('positive integer')
    expect(() => parseLoopArguments(['build', '--json'])).toThrow('--json needs a value')
  })
})

describe('isLoopId', () => {
  it('accepts supported ids only', () => {
    expect(isLoopId('product')).toBe(true)
    expect(isLoopId('deploy')).toBe(false)
  })
})

describe('parseBuildPhases', () => {
  it('reads gate labels and their seconds', () => {
    const output = [
      'run-gates: start native addon',
      'run-gates: PASS native addon (0.94s)',
      'run-gates: PASS host compiler (67.74s)',
      'run-gates: 8 passed, 0 failed, 0 skipped in 162.64s.',
    ].join('\n')
    expect(parseBuildPhases(output)).toEqual([
      { phase: 'native addon', ms: 940 },
      { phase: 'host compiler', ms: 67_740 },
    ])
  })

  it('ignores unrelated output', () => {
    expect(parseBuildPhases('build: recorded 429 client artifact(s)\n')).toEqual([])
  })
})

describe('parseVerifyPhases', () => {
  it('reads step labels and their seconds', () => {
    const output = [
      'verify:changed: typecheck ...',
      'verify:changed: typecheck passed in 15.9s',
      'verify:changed: tests failed in 1.6s',
    ].join('\n')
    expect(parseVerifyPhases(output)).toEqual([
      { phase: 'typecheck', ms: 15_900 },
      { phase: 'tests', ms: 1_600 },
    ])
  })
})

describe('readyUrlOf', () => {
  it('extracts the advertised URL', () => {
    expect(readyUrlOf('dsh web: http://127.0.0.1:3080/?token=abc')).toBe('http://127.0.0.1:3080/?token=abc')
  })

  it('ignores other lines', () => {
    expect(readyUrlOf('dev-web: watching 113 packages')).toBeUndefined()
  })
})
