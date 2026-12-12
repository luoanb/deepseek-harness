/**
 * Editable rule drafts for the Plugins page card: runtime parsing from the
 * Settings wire value, pure edit helpers, validation codes, and serialization
 * back to the authored rule shape. No React, no Context.
 *
 * @module @deepseek-ai/dsh-client-ui-settings-loop-rules/drafts
 */

import type { JsonValue } from '@deepseek-ai/dsh-util-values'

/** Fields a condition may read; mirrors the Host rule model. */
export const RULE_FIELDS = ['turn', 'step', 'toolCalls', 'toolResults'] as const

/** One readable field. */
export type RuleField = (typeof RULE_FIELDS)[number]

/** Operators a condition may use; `every` is the periodic form. */
export const RULE_OPS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'every'] as const

/** One comparison or periodic operator. */
export type RuleOp = (typeof RULE_OPS)[number]

/** One condition as edited: numeric operands stay text so typing is not destructive. */
export interface ConditionDraft {
  field: RuleField
  op: RuleOp
  value: string
  divisor: string
  remainder: string
}

/** One rule as edited. */
export interface RuleDraft {
  id: string
  enabled: boolean
  when: ConditionDraft[]
  text: string
}

/** Locale-independent validation outcome; the card resolves it to copy. */
export type DraftErrorCode = 'id' | 'duplicate' | 'text' | 'condition' | 'value' | 'divisor' | 'remainder'

/** One validation failure, located at its rule. */
export interface DraftError {
  ruleId: string
  code: DraftErrorCode
}


/** Read one string field from an untrusted wire value. */
function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

/** Read one boolean field, defaulting to enabled. */
function flag(value: unknown): boolean {
  return value !== false
}

/** Read a finite number as editable text. */
function numberText(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
}

/** Read one condition from an untrusted wire value, falling back to a comparison. */
function parseCondition(value: unknown): ConditionDraft {
  const record = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
  const field = RULE_FIELDS.find(candidate => candidate === record['field']) ?? 'step'
  const op = RULE_OPS.find(candidate => candidate === record['op']) ?? 'eq'
  return {
    field,
    op,
    value: numberText(record['value']),
    divisor: numberText(record['divisor']),
    remainder: numberText(record['remainder']),
  }
}

/**
 * Parse the Settings value's `rules` array into editable drafts.
 * @param value - resolved namespace value from the Settings wire.
 * @returns drafts in authored order; an unusable value yields an empty table.
 */
export function parseRules(value: unknown): RuleDraft[] {
  const rules = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)['rules'] : undefined
  if (!Array.isArray(rules)) return []
  return rules.map((entry): RuleDraft => {
    const record = typeof entry === 'object' && entry !== null ? entry as Record<string, unknown> : {}
    const when = Array.isArray(record['when']) ? record['when'].map(parseCondition) : []
    return {
      id: text(record['id']),
      enabled: flag(record['enabled']),
      when: when.length > 0 ? when : [parseCondition(undefined)],
      text: text(record['text']),
    }
  })
}

/**
 * Render one condition for the list summary.
 * @param condition - draft condition.
 * @returns a compact `field op value` form.
 */
export function summarizeCondition(condition: ConditionDraft): string {
  if (condition.op === 'every') {
    const remainder = condition.remainder === '' ? '0' : condition.remainder
    return `${condition.field} every ${condition.divisor === '' ? '?' : condition.divisor}+${remainder}`
  }
  return `${condition.field} ${condition.op} ${condition.value === '' ? '?' : condition.value}`
}

/**
 * Render one rule's one-line summary.
 * @param rule - draft to summarize.
 * @returns conditions joined with a middle dot.
 */
export function summarizeRule(rule: RuleDraft): string {
  return rule.when.map(summarizeCondition).join(' · ')
}

/** Parse one numeric operand, or undefined when it is not a safe integer. */
function integer(value: string): number | undefined {
  if (value.trim() === '') return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

/**
 * Validate one rule inside an authored table, threading the ids seen so far.
 * @param rule - draft to check.
 * @param seen - trimmed ids of the rules before it, updated with this rule's id.
 * @returns the rule's first failure, or null when it is saveable.
 */
function ruleIssue(rule: RuleDraft, seen: Set<string>): DraftErrorCode | null {
  const id = rule.id.trim()
  if (id === '') return 'id'
  if (seen.has(id)) return 'duplicate'
  seen.add(id)
  if (rule.text.trim() === '') return 'text'
  if (rule.when.length === 0) return 'condition'
  for (const condition of rule.when) {
    if (condition.op === 'every') {
      const divisor = integer(condition.divisor)
      if (divisor === undefined || divisor <= 0) return 'divisor'
      const remainder = condition.remainder.trim() === '' ? 0 : integer(condition.remainder)
      if (remainder === undefined || remainder < 0 || remainder >= divisor) return 'remainder'
      continue
    }
    if (integer(condition.value) === undefined) return 'value'
  }
  return null
}

/**
 * Validate a table, locating the first failure of each rule.
 * @param rules - drafts to check.
 * @returns one failure code per rule, or null for a saveable rule.
 */
export function ruleIssues(rules: readonly RuleDraft[]): (DraftErrorCode | null)[] {
  const seen = new Set<string>()
  return rules.map(rule => ruleIssue(rule, seen))
}

/**
 * Find the first validation failure in authored order.
 * @param rules - drafts to check.
 * @returns the first failure, or null when every rule is saveable.
 */
export function firstError(rules: readonly RuleDraft[]): DraftError | null {
  const issues = ruleIssues(rules)
  const index = issues.findIndex(code => code !== null)
  if (index < 0) return null
  return { ruleId: rules[index]?.id ?? '', code: issues[index] as DraftErrorCode }
}

/** Serialize one validated condition. */
function serializeCondition(condition: ConditionDraft): JsonValue {
  if (condition.op === 'every') {
    return {
      field: condition.field,
      op: 'every',
      divisor: integer(condition.divisor) ?? 1,
      remainder: condition.remainder.trim() === '' ? 0 : integer(condition.remainder) ?? 0,
    }
  }
  return { field: condition.field, op: condition.op, value: integer(condition.value) ?? 0 }
}

/**
 * Serialize drafts for the Settings write.
 * @param rules - drafts; call {@link firstError} first to reject invalid tables.
 * @returns rules in the Host's authored shape.
 */
export function serializeRules(rules: readonly RuleDraft[]): JsonValue[] {
  return rules.map(rule => ({
    id: rule.id.trim(),
    enabled: rule.enabled,
    when: rule.when.map(serializeCondition),
    text: rule.text,
  }))
}
