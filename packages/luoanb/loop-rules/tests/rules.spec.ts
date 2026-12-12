/**
 * The `loop-rules` rule model: operator semantics, the "all conditions hold"
 * rule, authored-order output, load-time validation, and the injection bound.
 * These are pure functions, so every case is expressed without a Session.
 */

import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAX_INJECTION_CHARS,
  MIN_INJECTION_CHARS,
  TRUNCATION_NOTICE,
  matches,
  renderInjection,
  resolveConfig,
  selectRules,
} from '../src/rules.ts'
import type { ResolvedRule, RuleCondition, RuleValues } from '../src/rules.ts'

const VALUES: RuleValues = { turn: 2, step: 3, toolCalls: 20 }

function rule(id: string, when: RuleCondition[], text = id): ResolvedRule {
  const resolved = resolveConfig({ rules: [{ id, when, text }] })
  const [first] = resolved.rules
  if (first === undefined) throw new Error('rule was not resolved')
  return first
}

describe('config resolution', () => {
  it('defaults to no rules and the default bound', () => {
    expect(resolveConfig({})).toEqual({ rules: [], maxInjectionChars: DEFAULT_MAX_INJECTION_CHARS })
  })

  it('normalizes authored order and operator operands', () => {
    const resolved = resolveConfig({
      rules: [
        { id: 'a', when: [{ field: 'step', op: 'eq', value: 1 }], text: 'A' },
        { id: 'b', when: [{ field: 'toolCalls', op: 'every', divisor: 5 }], text: 'B' },
      ],
      maxInjectionChars: 1000,
    })
    expect(resolved.rules.map(item => item.id)).toEqual(['a', 'b'])
    expect(resolved.rules[1]?.when).toEqual([
      { field: 'toolCalls', op: 'every', divisor: 5, remainder: 0 },
    ])
    expect(resolved.maxInjectionChars).toBe(1000)
  })

  it('rejects a missing, blank, or duplicate id', () => {
    expect(() => resolveConfig({ rules: [{ id: '  ', when: [{ field: 'step', op: 'eq', value: 1 }], text: 'x' }] }))
      .toThrow(/needs a non-empty id/)
    expect(() => resolveConfig({
      rules: [
        { id: 'same', when: [{ field: 'step', op: 'eq', value: 1 }], text: 'x' },
        { id: ' same ', when: [{ field: 'step', op: 'eq', value: 2 }], text: 'y' },
      ],
    })).toThrow(/declared twice/)
  })

  it('rejects empty text and an empty condition list', () => {
    expect(() => resolveConfig({ rules: [{ id: 'a', when: [{ field: 'step', op: 'eq', value: 1 }], text: ' ' }] }))
      .toThrow(/has empty text/)
    expect(() => resolveConfig({ rules: [{ id: 'a', when: [], text: 'x' }] }))
      .toThrow(/needs at least one condition/)
  })

  it('rejects a condition field the rule model no longer exposes', () => {
    expect(() => resolveConfig({
      rules: [{
        id: 'a',
        when: [{
          // @ts-expect-error -- legacy settings can still carry the removed field.
          field: 'toolResults', op: 'gte', value: 1,
        }],
        text: 'x',
      }],
    })).toThrow(/unknown field "toolResults"/)
  })

  it('rejects a comparison without an integer target', () => {
    expect(() => resolveConfig({ rules: [{ id: 'a', when: [{ field: 'step', op: 'eq' }], text: 'x' }] }))
      .toThrow(/value must be a safe integer/)
    expect(() => resolveConfig({ rules: [{ id: 'a', when: [{ field: 'step', op: 'eq', value: 1.5 }], text: 'x' }] }))
      .toThrow(/value must be a safe integer/)
  })

  it('rejects a periodic condition with an unusable divisor or remainder', () => {
    expect(() => resolveConfig({ rules: [{ id: 'a', when: [{ field: 'step', op: 'every' }], text: 'x' }] }))
      .toThrow(/divisor must be a safe integer/)
    expect(() => resolveConfig({ rules: [{ id: 'a', when: [{ field: 'step', op: 'every', divisor: 0 }], text: 'x' }] }))
      .toThrow(/divisor must be positive/)
    expect(() => resolveConfig({ rules: [{ id: 'a', when: [{ field: 'step', op: 'every', divisor: 3, remainder: 3 }], text: 'x' }] }))
      .toThrow(/remainder must be in/)
    expect(() => resolveConfig({ rules: [{ id: 'a', when: [{ field: 'step', op: 'every', divisor: 3, remainder: -1 }], text: 'x' }] }))
      .toThrow(/remainder must be in/)
  })

  it('rejects an injection bound that cannot carry the truncation notice', () => {
    expect(() => resolveConfig({ maxInjectionChars: MIN_INJECTION_CHARS - 1 }))
      .toThrow(/maxInjectionChars must be a safe integer/)
  })
})

describe('condition evaluation', () => {
  it('compares against the named field', () => {
    expect(matches({ field: 'step', op: 'eq', value: 3 }, VALUES)).toBe(true)
    expect(matches({ field: 'step', op: 'neq', value: 3 }, VALUES)).toBe(false)
    expect(matches({ field: 'step', op: 'gt', value: 2 }, VALUES)).toBe(true)
    expect(matches({ field: 'step', op: 'gte', value: 4 }, VALUES)).toBe(false)
    expect(matches({ field: 'step', op: 'lt', value: 4 }, VALUES)).toBe(true)
    expect(matches({ field: 'step', op: 'lte', value: 2 }, VALUES)).toBe(false)
  })

  it('fires on the periodic remainder only', () => {
    expect(matches({ field: 'toolCalls', op: 'every', divisor: 10, remainder: 0 }, VALUES)).toBe(true)
    expect(matches({ field: 'toolCalls', op: 'every', divisor: 7, remainder: 0 }, VALUES)).toBe(false)
    expect(matches({ field: 'toolCalls', op: 'every', divisor: 10, remainder: 1 }, VALUES)).toBe(false)
  })
})

describe('rule selection and rendering', () => {
  const first = rule('first', [{ field: 'step', op: 'eq', value: 3 }], 'FIRST')
  const second = rule('second', [{ field: 'toolCalls', op: 'gte', value: 20 }], 'SECOND')
  const never = rule('never', [{ field: 'step', op: 'eq', value: 9 }], 'NEVER')

  it('requires every condition and keeps authored order', () => {
    expect(selectRules([first, never, second], VALUES).map(item => item.id)).toEqual(['first', 'second'])
    const both = rule('both', [
      { field: 'step', op: 'gte', value: 3 },
      { field: 'turn', op: 'eq', value: 9 },
    ])
    expect(selectRules([both], VALUES)).toEqual([])
  })

  it('joins fragments in order and leaves a fitting result untouched', () => {
    expect(renderInjection([first, second], 1000)).toBe('FIRST\n\nSECOND')
  })

  it('truncates over-long text and always keeps the notice', () => {
    const long = 'x'.repeat(200)
    const rendered = renderInjection([rule('long', [{ field: 'step', op: 'eq', value: 3 }], long)], 80)
    expect(rendered.length).toBeLessThanOrEqual(80)
    expect(rendered.endsWith(TRUNCATION_NOTICE)).toBe(true)
  })
})
