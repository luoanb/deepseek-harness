import { describe, expect, it } from 'vitest'
import type { DxPhase, DxRecord } from './dx-record.ts'
import { filterRecords, formatSeconds, parseHistory, parseSince, summarize } from './dx-report.ts'

/**
 * Build one record fixture.
 * @param durationMs - total duration.
 * @param phases - recorded stages.
 * @param options - loop, cache state, and record time.
 * @returns the record.
 */
function record(
  durationMs: number,
  phases: readonly DxPhase[] = [],
  options: { loop?: DxRecord['loop']; cache?: string; recordedAt?: string } = {},
): DxRecord {
  return {
    schemaVersion: 1,
    runId: `run-${String(durationMs)}`,
    recordedAt: options.recordedAt ?? '2026-12-10T00:00:00.000Z',
    loop: options.loop ?? 'verify',
    durationMs,
    result: 'success',
    exitCode: 0,
    phases,
    attributes: { 'dsh.cache.state': options.cache ?? 'present' },
    change: { id: 'change-abc', revision: 'abc', dirty: false, files: 0 },
    notes: [],
  }
}

describe('parseHistory', () => {
  it('keeps valid lines and counts malformed ones', () => {
    const text = [
      JSON.stringify(record(1_000)),
      'not json',
      JSON.stringify({ schemaVersion: 1, loop: 'verify' }),
      '',
      JSON.stringify(record(2_000)),
    ].join('\n')
    const parsed = parseHistory(text)
    expect(parsed.records).toHaveLength(2)
    expect(parsed.invalid).toBe(2)
  })
})

describe('parseSince', () => {
  it('accepts the documented units', () => {
    expect(parseSince('30m')).toBe(1_800_000)
    expect(parseSince('24h')).toBe(86_400_000)
    expect(parseSince('7d')).toBe(604_800_000)
    expect(parseSince('2w')).toBe(1_209_600_000)
  })

  it('rejects an unknown unit instead of defaulting', () => {
    expect(() => parseSince('7x')).toThrow('--since expects')
    expect(() => parseSince('')).toThrow('--since expects')
  })
})

describe('filterRecords', () => {
  const now = new Date('2026-12-10T12:00:00.000Z')
  const records = [
    record(1_000, [], { recordedAt: '2026-12-10T06:00:00.000Z' }),
    record(2_000, [], { loop: 'build', recordedAt: '2026-12-09T12:00:00.000Z' }),
    record(3_000, [], { recordedAt: '2026-12-01T00:00:00.000Z' }),
  ]

  it('keeps one loop inside the window', () => {
    expect(filterRecords(records, { loop: 'verify', sinceMs: 86_400_000, now })).toHaveLength(1)
  })

  it('keeps every loop when no filter is given', () => {
    expect(filterRecords(records, { now })).toHaveLength(3)
  })
})

describe('summarize', () => {
  it('aggregates totals and stages per cache state', () => {
    const records = [
      record(1_000, [{ name: 'typecheck', durationMs: 500 }]),
      record(3_000, [{ name: 'typecheck', durationMs: 1_500 }]),
    ]
    const rows = summarize(records)
    const total = rows.find(row => row.phase === 'total')
    const typecheck = rows.find(row => row.phase === 'typecheck')
    expect(total).toMatchObject({ count: 2, meanMs: 2_000, minMs: 1_000, maxMs: 3_000 })
    expect(total?.sdMs).toBeCloseTo(1_414.21, 1)
    expect(typecheck).toMatchObject({ count: 2, meanMs: 1_000 })
  })

  it('groups by cache state', () => {
    const rows = summarize([record(1_000, [], { cache: 'present' }), record(2_000, [], { cache: 'absent' })])
    expect(rows.filter(row => row.phase === 'total').map(row => row.cache).sort()).toEqual(['absent', 'present'])
  })

  it('reports zero deviation for a single run', () => {
    const rows = summarize([record(1_500)])
    expect(rows[0]?.sdMs).toBe(0)
  })
})

describe('formatSeconds', () => {
  it('prints two decimals', () => {
    expect(formatSeconds(2_800)).toBe('2.80s')
    expect(formatSeconds(0)).toBe('0.00s')
  })
})
