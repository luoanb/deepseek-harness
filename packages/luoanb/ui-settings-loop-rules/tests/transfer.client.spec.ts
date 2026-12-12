/** The loop-rules exchange document: versioned export, strict parse, and merge modes. */

import { describe, expect, it } from 'vitest'
import type { RuleDraft } from '../src/client/drafts.ts'
import {
  exportDocument, mergeRules, parseDocument, TRANSFER_KIND, TRANSFER_VERSION,
} from '../src/client/transfer.ts'

/** One valid draft. */
function draft(over: Partial<RuleDraft> = {}): RuleDraft {
  return {
    id: 'opening',
    enabled: true,
    when: [{ field: 'turn', op: 'eq', value: '1', divisor: '', remainder: '' }],
    text: 'Restate the goal.',
    ...over,
  }
}

/** One authored rule as an exchange document carries it. */
function authored(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'opening',
    enabled: true,
    when: [{ field: 'turn', op: 'eq', value: 1 }],
    text: 'Restate the goal.',
    ...over,
  }
}

/** Wrap rules in the current envelope. */
function envelope(rules: unknown[], version = TRANSFER_VERSION): string {
  return JSON.stringify({ kind: TRANSFER_KIND, version, rules })
}

describe('exportDocument', () => {
  it('writes the kind, the current version, and numeric operands', () => {
    const parsed = JSON.parse(exportDocument([draft()])) as { kind: string; version: number; rules: unknown[] }
    expect(parsed).toEqual({
      kind: TRANSFER_KIND,
      version: TRANSFER_VERSION,
      rules: [authored()],
    })
  })

  it('serializes the periodic form with its divisor and remainder', () => {
    const text = exportDocument([draft({
      when: [{ field: 'step', op: 'every', value: '', divisor: '3', remainder: '1' }],
    })])
    const parsed = JSON.parse(text) as { rules: Array<{ when: unknown }> }
    expect(parsed.rules[0]?.when).toEqual([{ field: 'step', op: 'every', divisor: 3, remainder: 1 }])
  })
})

describe('parseDocument', () => {
  it('round-trips an exported table', () => {
    const parsed = parseDocument(exportDocument([draft()]))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.rules).toEqual([draft()])
  })

  it('defaults enabled to true and the remainder to zero', () => {
    const parsed = parseDocument(envelope([
      { id: 'a', when: [{ field: 'step', op: 'every', divisor: 4 }], text: 'x' },
    ]))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.rules[0]?.enabled).toBe(true)
    expect(parsed.rules[0]?.when[0]).toEqual({ field: 'step', op: 'every', value: '', divisor: '4', remainder: '0' })
  })

  it('rejects empty text, invalid JSON, and a non-object document', () => {
    expect(parseDocument('   ')).toEqual({ ok: false, issues: [{ code: 'empty' }] })
    expect(parseDocument('{')).toEqual({ ok: false, issues: [{ code: 'json' }] })
    expect(parseDocument('[]')).toEqual({ ok: false, issues: [{ code: 'json' }] })
  })

  it('rejects an envelope of another kind', () => {
    expect(parseDocument(JSON.stringify({ kind: 'other', version: 1, rules: [authored()] })))
      .toEqual({ ok: false, issues: [{ code: 'kind' }] })
  })

  it('rejects a missing or unknown version', () => {
    expect(parseDocument(JSON.stringify({ kind: TRANSFER_KIND, rules: [authored()] })))
      .toEqual({ ok: false, issues: [{ code: 'version' }] })
    expect(parseDocument(envelope([authored()], 0)))
      .toEqual({ ok: false, issues: [{ code: 'version' }] })
  })

  it('names the newer version it cannot read', () => {
    expect(parseDocument(envelope([authored()], TRANSFER_VERSION + 1)))
      .toEqual({ ok: false, issues: [{ code: 'newer', version: TRANSFER_VERSION + 1 }] })
  })

  it('rejects a rules field that is not a non-empty array', () => {
    expect(parseDocument(JSON.stringify({ kind: TRANSFER_KIND, version: 1, rules: {} })))
      .toEqual({ ok: false, issues: [{ code: 'rules' }] })
    expect(parseDocument(envelope([]))).toEqual({ ok: false, issues: [{ code: 'empty' }] })
  })

  it('locates rule-level failures and imports nothing', () => {
    const parsed = parseDocument(envelope([
      authored(),
      authored({ id: '', text: '' }),
    ]))
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.issues).toEqual([
      { code: 'id', index: 1 },
      { code: 'text', index: 1 },
    ])
  })

  it('rejects non-object rules and unusable operands', () => {
    expect(parseDocument(envelope(['nope'])).ok).toBe(false)
    const parsed = parseDocument(envelope([
      authored({ when: [{ field: 'turn', op: 'eq', value: '1' }] }),
      authored({ id: 'b', when: [{ field: 'turn', op: 'every', divisor: 0 }] }),
      authored({ id: 'c', when: [{ field: 'turn', op: 'every', divisor: 2, remainder: 2 }] }),
    ]))
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.issues).toEqual([
      { code: 'value', index: 0, ruleId: 'opening' },
      { code: 'divisor', index: 1, ruleId: 'b' },
      { code: 'remainder', index: 2, ruleId: 'c' },
    ])
  })

  it('locates a condition field that is no longer supported', () => {
    const parsed = parseDocument(envelope([
      authored({ when: [{ field: 'toolResults', op: 'gte', value: 1 }] }),
    ]))
    expect(parsed).toEqual({ ok: false, issues: [{ code: 'field', index: 0, ruleId: 'opening' }] })
  })

  it('reports a repeated id at its second position', () => {
    expect(parseDocument(envelope([authored(), authored()])))
      .toEqual({ ok: false, issues: [{ code: 'duplicate', index: 1, ruleId: 'opening' }] })
  })
})

describe('mergeRules', () => {
  it('overwrites the staged table', () => {
    const current = [draft({ id: 'old' })]
    const result = mergeRules(current, [draft()], 'overwrite')
    expect(result).toEqual({ rules: [draft()], renamed: 0 })
    expect(current[0]?.id).toBe('old')
  })

  it('appends and renames a conflicting id', () => {
    const current = [draft({ id: 'opening', text: 'keep' })]
    const result = mergeRules(current, [draft({ text: 'imported' })], 'append')
    expect(result.rules.map(rule => rule.id)).toEqual(['opening', 'opening-2'])
    expect(result.rules[0]?.text).toBe('keep')
    expect(result.rules[1]?.text).toBe('imported')
    expect(result.renamed).toBe(1)
  })

  it('keeps a suffix chain unique within the imported batch', () => {
    const current = [draft({ id: 'opening' })]
    const result = mergeRules(current, [
      draft({ id: 'opening' }),
      draft({ id: 'opening-2' }),
    ], 'append')
    expect(result.rules.map(rule => rule.id)).toEqual(['opening', 'opening-2', 'opening-2-2'])
    expect(result.renamed).toBe(2)
  })
})
