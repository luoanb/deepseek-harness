/** Draft parsing, validation and serialization for the loop-rules page. */

import { describe, expect, it } from 'vitest'
import { firstError, parseRules, ruleIssues, serializeRules, summarizeRule, type RuleDraft } from '../src/client/drafts.ts'

/** One valid draft. */
function draft(over: Partial<RuleDraft> = {}): RuleDraft {
  return {
    id: 'turn-check',
    enabled: true,
    when: [{ field: 'step', op: 'eq', value: '2', divisor: '', remainder: '' }],
    text: 'check in',
    ...over,
  }
}

describe('parseRules', () => {
  it('reads the authored shape and defaults a missing condition', () => {
    const rules = parseRules({
      rules: [
        { id: 'a', enabled: false, when: [{ field: 'turn', op: 'gte', value: 3 }], text: 'x' },
        { id: 'b', text: 'y' },
        { id: 'c', when: [], text: 'z' },
      ],
    })
    expect(rules).toHaveLength(3)
    expect(rules[0]).toEqual({ id: 'a', enabled: false, when: [{ field: 'turn', op: 'gte', value: '3', divisor: '', remainder: '' }], text: 'x' })
    expect(rules[1]?.enabled).toBe(true)
    expect(rules[1]?.when).toHaveLength(1)
    expect(rules[2]?.when).toHaveLength(1)
  })

  it('treats a missing table as empty', () => {
    expect(parseRules({})).toEqual([])
    expect(parseRules(null)).toEqual([])
    expect(parseRules('nope')).toEqual([])
  })
})

describe('ruleIssues', () => {
  it('accepts a valid table', () => {
    expect(ruleIssues([draft()])).toEqual([null])
  })

  it('locates each rule failure', () => {
    const when = draft().when
    expect(ruleIssues([draft({ id: ' ' })])).toEqual(['id'])
    expect(ruleIssues([draft(), draft()])).toEqual([null, 'duplicate'])
    expect(ruleIssues([draft({ text: '   ' })])).toEqual(['text'])
    expect(ruleIssues([draft({ when: [] })])).toEqual(['condition'])
    expect(ruleIssues([draft({ when: [{ ...when[0] as typeof when[0], value: '' }] })])).toEqual(['value'])
    expect(ruleIssues([draft({ when: [{ field: 'step', op: 'every', value: '', divisor: '0', remainder: '' }] })])).toEqual(['divisor'])
    expect(ruleIssues([draft({ when: [{ field: 'step', op: 'every', value: '', divisor: '3', remainder: '3' }] })])).toEqual(['remainder'])
  })

  it('skips later failures once a rule is already invalid', () => {
    const rules = [draft({ id: 'dup' }), draft({ id: 'dup', text: '' })]
    expect(ruleIssues(rules)).toEqual([null, 'duplicate'])
    expect(firstError(rules)?.code).toBe('duplicate')
  })
})

describe('serializeRules and summaries', () => {
  it('writes the Host shape, trimming ids and parsing operands', () => {
    const rules = [
      draft({ id: ' a ', when: [{ field: 'step', op: 'every', value: '', divisor: '3', remainder: '' }] }),
      draft({ id: 'b', enabled: false, when: [{ field: 'toolCalls', op: 'gte', value: '10', divisor: '', remainder: '' }] }),
    ]
    expect(serializeRules(rules)).toEqual([
      { id: 'a', enabled: true, when: [{ field: 'step', op: 'every', divisor: 3, remainder: 0 }], text: 'check in' },
      { id: 'b', enabled: false, when: [{ field: 'toolCalls', op: 'gte', value: 10 }], text: 'check in' },
    ])
  })

  it('summarizes a rule as its conditions', () => {
    expect(summarizeRule(draft())).toBe('step eq 2')
    expect(summarizeRule(draft({ when: [
      { field: 'step', op: 'every', value: '', divisor: '3', remainder: '1' },
      { field: 'turn', op: 'gte', value: '2', divisor: '', remainder: '' },
    ] }))).toBe('step every 3+1 · turn gte 2')
  })
})
