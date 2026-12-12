/** Trial evaluation and preview rendering, pinned against hand-computed Host semantics. */

import { describe, expect, it } from 'vitest'
import { DEFAULT_MAX_INJECTION_CHARS, DEFAULT_TRIAL, TRUNCATION_NOTICE, preview, verdicts } from '../src/client/preview.ts'
import type { RuleDraft } from '../src/client/drafts.ts'

/** One enabled rule with a single condition. */
function rule(over: Partial<RuleDraft> = {}): RuleDraft {
  return {
    id: 'r',
    enabled: true,
    when: [{ field: 'step', op: 'eq', value: '3', divisor: '', remainder: '' }],
    text: 'fragment',
    ...over,
  }
}

describe('verdicts', () => {
  it('matches a comparison only at the counted value', () => {
    const table = [rule()]
    expect(verdicts(table, { ...DEFAULT_TRIAL, step: 3 })).toEqual(['match'])
    expect(verdicts(table, { ...DEFAULT_TRIAL, step: 2 })).toEqual(['miss'])
  })

  it('keeps a range firing while it holds', () => {
    const table = [rule({ when: [{ field: 'turn', op: 'gte', value: '3', divisor: '', remainder: '' }] })]
    expect(verdicts(table, { ...DEFAULT_TRIAL, turn: 3 })).toEqual(['match'])
    expect(verdicts(table, { ...DEFAULT_TRIAL, turn: 9 })).toEqual(['match'])
    expect(verdicts(table, { ...DEFAULT_TRIAL, turn: 2 })).toEqual(['miss'])
  })

  it('evaluates the periodic operator from divisor and remainder', () => {
    const table = [rule({ when: [{ field: 'toolCalls', op: 'every', value: '', divisor: '3', remainder: '1' }] })]
    expect(verdicts(table, { ...DEFAULT_TRIAL, toolCalls: 4 })).toEqual(['match'])
    expect(verdicts(table, { ...DEFAULT_TRIAL, toolCalls: 3 })).toEqual(['miss'])
  })

  it('reports disabled and incomplete rules without evaluating them', () => {
    expect(verdicts([rule({ enabled: false })], { ...DEFAULT_TRIAL, step: 3 })).toEqual(['disabled'])
    expect(verdicts([rule({ when: [] })], DEFAULT_TRIAL)).toEqual(['incomplete'])
    expect(verdicts([rule({ when: [{ field: 'step', op: 'eq', value: '', divisor: '', remainder: '' }] })], DEFAULT_TRIAL))
      .toEqual(['incomplete'])
    expect(verdicts([rule({ when: [{ field: 'step', op: 'every', value: '', divisor: '0', remainder: '' }] })], DEFAULT_TRIAL))
      .toEqual(['incomplete'])
  })
})

describe('preview', () => {
  it('joins only the matching fragments in authored order', () => {
    const table = [
      rule({ id: 'a', text: 'first' }),
      rule({ id: 'b', text: 'second', when: [{ field: 'step', op: 'gt', value: '10', divisor: '', remainder: '' }] }),
      rule({ id: 'c', text: 'third', when: [{ field: 'turn', op: 'eq', value: '1', divisor: '', remainder: '' }] }),
    ]
    const result = preview(table, { ...DEFAULT_TRIAL, step: 3 }, DEFAULT_MAX_INJECTION_CHARS)
    expect(result.matched).toEqual([0, 2])
    expect(result.text).toBe('first\n\nthird')
    expect(result.truncated).toBe(false)
    expect(result.chars).toBe('first\n\nthird'.length)
  })

  it('renders the Host truncation notice at the bound', () => {
    const table = [rule({ text: 'word '.repeat(20) })]
    const result = preview(table, { ...DEFAULT_TRIAL, step: 3 }, 60)
    expect(result.truncated).toBe(true)
    expect(result.chars).toBeLessThanOrEqual(60)
    expect(result.text.endsWith(`\n${TRUNCATION_NOTICE}`)).toBe(true)
  })

  it('reports an empty rendering when nothing matches', () => {
    const result = preview([rule()], DEFAULT_TRIAL, DEFAULT_MAX_INJECTION_CHARS)
    expect(result).toEqual({ matched: [], text: '', truncated: false, chars: 0 })
  })
})
