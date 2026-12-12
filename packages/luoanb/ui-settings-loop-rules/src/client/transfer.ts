/**
 * Copy/paste exchange for the loop-rules page: build the versioned document,
 * parse and validate a pasted one, and merge it into the staged table under
 * overwrite or append semantics. Pure data only; the page owns clipboard and
 * file-free presentation.
 *
 * @module @deepseek-ai/dsh-client-ui-settings-loop-rules/transfer
 */

import {
  RULE_FIELDS, RULE_OPS, serializeRules,
  type ConditionDraft, type DraftErrorCode, type RuleDraft,
} from './drafts.ts'

/** Marker that distinguishes an exchange document from arbitrary JSON. */
export const TRANSFER_KIND = 'dsh-loop-rules'

/** Current exchange document version; bump only with a migration path. */
export const TRANSFER_VERSION = 1

/** How an imported table joins the staged one. */
export type ImportMode = 'overwrite' | 'append'

/** Envelope or rule failure a paste can produce. */
export type TransferErrorCode =
  | 'json' | 'kind' | 'version' | 'newer' | 'rules' | 'empty' | 'rule' | 'field'
  | DraftErrorCode

/** One located validation failure; `index` is the rule's 0-based position. */
export interface TransferIssue {
  code: TransferErrorCode
  index?: number
  ruleId?: string
  version?: number
}

/** Whether a pasted document parsed, with its issues when it did not. */
export type ParsedDocument =
  | { ok: true; rules: RuleDraft[] }
  | { ok: false; issues: TransferIssue[] }

/** Outcome of staging an imported document. */
export type ImportOutcome =
  | { ok: true; count: number; renamed: number }
  | { ok: false; issues: TransferIssue[] }

/** The staged table after merging, plus how many imported ids were renamed. */
export interface MergeResult {
  rules: RuleDraft[]
  renamed: number
}

/**
 * Serialize selected rules as the exchange document.
 * @param rules - staged rules that already passed validation.
 * @returns pretty-printed JSON ending in one newline.
 */
export function exportDocument(rules: readonly RuleDraft[]): string {
  const document = { kind: TRANSFER_KIND, version: TRANSFER_VERSION, rules: serializeRules(rules) }
  return `${JSON.stringify(document, null, 2)}\n`
}

/** Build one located issue, omitting a rule id the document did not supply. */
function issueAt(code: TransferErrorCode, index: number, ruleId: string): TransferIssue {
  return ruleId === '' ? { code, index } : { code, index, ruleId }
}

/** Read a safe integer, or undefined for any other value. */
function integer(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined
}

/**
 * Validate one imported condition and convert its operands to draft text.
 * @param raw - untrusted condition value.
 * @param index - owning rule position for diagnostics.
 * @param ruleId - owning rule id for diagnostics.
 * @param issues - collector receiving every failure.
 * @returns the draft condition, or null when it is not usable.
 */
function parseCondition(
  raw: unknown,
  index: number,
  ruleId: string,
  issues: TransferIssue[],
): ConditionDraft | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    issues.push(issueAt('condition', index, ruleId))
    return null
  }
  const record = raw as Record<string, unknown>
  const field = RULE_FIELDS.find(candidate => candidate === record['field'])
  const op = RULE_OPS.find(candidate => candidate === record['op'])
  if (field === undefined) {
    issues.push(issueAt('field', index, ruleId))
    return null
  }
  if (op === undefined) {
    issues.push(issueAt('condition', index, ruleId))
    return null
  }
  if (op === 'every') {
    const divisor = integer(record['divisor'])
    if (divisor === undefined || divisor <= 0) {
      issues.push(issueAt('divisor', index, ruleId))
      return null
    }
    const hasRemainder = record['remainder'] !== undefined
    const remainder = hasRemainder ? integer(record['remainder']) : 0
    if (remainder === undefined || remainder < 0 || remainder >= divisor) {
      issues.push(issueAt('remainder', index, ruleId))
      return null
    }
    return { field, op, value: '', divisor: String(divisor), remainder: String(remainder) }
  }
  const value = integer(record['value'])
  if (value === undefined) {
    issues.push(issueAt('value', index, ruleId))
    return null
  }
  return { field, op, value: String(value), divisor: '', remainder: '' }
}

/**
 * Validate one imported rule, collecting every failure it has.
 * @param raw - untrusted rule value.
 * @param index - rule position for diagnostics.
 * @param seen - trimmed ids already accepted, updated with this rule's id.
 * @param issues - collector receiving every failure.
 * @returns the draft rule, or null when it has any failure.
 */
function parseRule(
  raw: unknown,
  index: number,
  seen: Set<string>,
  issues: TransferIssue[],
): RuleDraft | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    issues.push({ code: 'rule', index })
    return null
  }
  const record = raw as Record<string, unknown>
  let usable = true
  const id = typeof record['id'] === 'string' ? record['id'].trim() : ''
  if (id === '') {
    issues.push({ code: 'id', index })
    usable = false
  } else if (seen.has(id)) {
    issues.push(issueAt('duplicate', index, id))
    usable = false
  } else {
    seen.add(id)
  }
  const enabled = record['enabled']
  if (enabled !== undefined && typeof enabled !== 'boolean') {
    issues.push(issueAt('rule', index, id))
    usable = false
  }
  const text = typeof record['text'] === 'string' ? record['text'] : ''
  if (text.trim() === '') {
    issues.push(issueAt('text', index, id))
    usable = false
  }
  const when = record['when']
  const conditions: ConditionDraft[] = []
  if (!Array.isArray(when) || when.length === 0) {
    issues.push(issueAt('condition', index, id))
    usable = false
  } else {
    for (const entry of when) {
      const condition = parseCondition(entry, index, id, issues)
      if (condition === null) usable = false
      else conditions.push(condition)
    }
  }
  if (!usable) return null
  return { id, enabled: enabled !== false, when: conditions, text }
}

/**
 * Parse and strictly validate a pasted exchange document.
 * @param text - pasted JSON, possibly with surrounding whitespace.
 * @returns the imported drafts, or every located failure with nothing imported.
 */
export function parseDocument(text: string): ParsedDocument {
  const trimmed = text.trim()
  if (trimmed === '') return { ok: false, issues: [{ code: 'empty' }] }
  let raw: unknown
  try {
    raw = JSON.parse(trimmed)
  } catch {
    return { ok: false, issues: [{ code: 'json' }] }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, issues: [{ code: 'json' }] }
  }
  const record = raw as Record<string, unknown>
  if (record['kind'] !== TRANSFER_KIND) return { ok: false, issues: [{ code: 'kind' }] }
  const version = integer(record['version'])
  if (version === undefined || version < 1) return { ok: false, issues: [{ code: 'version' }] }
  if (version > TRANSFER_VERSION) return { ok: false, issues: [{ code: 'newer', version }] }
  if (version !== TRANSFER_VERSION) return { ok: false, issues: [{ code: 'version' }] }
  const rules = record['rules']
  if (!Array.isArray(rules)) return { ok: false, issues: [{ code: 'rules' }] }
  if (rules.length === 0) return { ok: false, issues: [{ code: 'empty' }] }
  const issues: TransferIssue[] = []
  const seen = new Set<string>()
  const drafts: RuleDraft[] = []
  rules.forEach((entry, index) => {
    const rule = parseRule(entry, index, seen, issues)
    if (rule !== null) drafts.push(rule)
  })
  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, rules: drafts }
}

/** Deep-copy one draft, including its conditions. */
function cloneRule(rule: RuleDraft): RuleDraft {
  return { ...rule, when: rule.when.map(condition => ({ ...condition })) }
}

/**
 * Merge imported rules into the staged table.
 * @param current - staged table before the import.
 * @param incoming - validated imported rules.
 * @param mode - replace the table, or keep it and append.
 * @returns the merged table and how many imported ids gained a numeric suffix.
 */
export function mergeRules(
  current: readonly RuleDraft[],
  incoming: readonly RuleDraft[],
  mode: ImportMode,
): MergeResult {
  if (mode === 'overwrite') return { rules: incoming.map(cloneRule), renamed: 0 }
  const used = new Set(current.map(rule => rule.id.trim()))
  let renamed = 0
  const appended = incoming.map((rule) => {
    const base = rule.id.trim()
    let candidate = base
    if (used.has(candidate)) {
      let suffix = 2
      while (used.has(`${base}-${String(suffix)}`)) suffix++
      candidate = `${base}-${String(suffix)}`
      renamed++
    }
    used.add(candidate)
    return { ...cloneRule(rule), id: candidate }
  })
  return { rules: [...current.map(cloneRule), ...appended], renamed }
}
