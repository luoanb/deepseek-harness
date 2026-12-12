/**
 * Rule model for count-driven prompt injection: the configurable fields and
 * conditions, load-time validation, rule selection, and bounded rendering.
 *
 * Evaluation is stateless. A condition such as `field == n` fires on exactly
 * the evaluation where the count is `n`, while `field >= n` keeps firing once
 * it holds; repetition is therefore expressed by the condition, never by a
 * remembered "already fired" flag.
 *
 * @module @deepseek-ai/dsh-loop-rules/rules
 */

import z from '@deepseek-ai/schemastery'
import type { Volatile } from '@deepseek-ai/cordis'

/** Positions and totals a rule condition may read. */
export const RULE_FIELDS = ['turn', 'step', 'toolCalls'] as const

/** One readable field of {@link RuleValues}. */
export type RuleField = (typeof RULE_FIELDS)[number]

/** Comparison operators plus the periodic `every`. */
export const RULE_OPS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'every'] as const

/** One comparison or periodic operator. */
export type RuleOp = (typeof RULE_OPS)[number]

/** One authored condition, before validation. */
export interface RuleCondition {
  /** Which position or total the condition reads. */
  field: RuleField
  /** Comparison or periodic operator applied to that value. */
  op: RuleOp
  /** Comparison target; required for every `op` except `every`. */
  value?: number
  /** Positive divisor for `op: 'every'`. */
  divisor?: number
  /** Remainder for `op: 'every'`; defaults to 0. */
  remainder?: number
}

/** One authored rule. */
export interface RuleConfig {
  /** Non-empty identifier, unique within the table. */
  readonly id: string
  /** Whether the rule participates in selection; omitted means enabled. */
  readonly enabled?: boolean
  /** Conditions that must all hold; must be non-empty. */
  readonly when: readonly RuleCondition[]
  /** The fragment injected when the rule matches. */
  readonly text: string
}

/** Plugin configuration as authored in a profile row. */
export interface ConfigInput {
  /** Rules in authored order. */
  rules?: RuleConfig[]
  /** Upper bound on one injected message. */
  maxInjectionChars?: number
}

/** Plugin configuration at runtime; `rules` is live so Settings edits apply without a restart. */
export interface Config {
  /** Rules evaluated in order on every model-call boundary. */
  rules: Volatile<RuleConfig[]>
  /** Upper bound on one injected message; over-long joins are truncated. */
  maxInjectionChars: number
}

/** Plain rule configuration, as validation consumes it. */
export interface RulesInput {
  /** Rules in authored order. */
  rules?: readonly RuleConfig[] | undefined
  /** Upper bound on one injected message. */
  maxInjectionChars?: number
}

/** Values a condition is evaluated against. */
export interface RuleValues {
  turn: number
  step: number
  toolCalls: number
}

/** A condition after validation, with the operands its operator requires. */
export type ResolvedCondition =
  | { field: RuleField; op: Exclude<RuleOp, 'every'>; value: number }
  | { field: RuleField; op: 'every'; divisor: number; remainder: number }

/** A rule after validation. */
export interface ResolvedRule {
  id: string
  enabled: boolean
  when: ResolvedCondition[]
  text: string
}

/** Configuration after validation. */
export interface ResolvedConfig {
  rules: ResolvedRule[]
  maxInjectionChars: number
}

/** Default upper bound on one injected message. */
export const DEFAULT_MAX_INJECTION_CHARS = 4096

/** Appended when the joined fragments exceed the configured bound. */
export const TRUNCATION_NOTICE = '[remaining rule text omitted by maxInjectionChars]'

/** Smallest bound that can still carry the truncation notice. */
export const MIN_INJECTION_CHARS = TRUNCATION_NOTICE.length + 2

/** Schemastery schema of {@link ConfigInput}, whose output {@link Config} keeps `rules` live. */
export const Config = z.object({
  rules: z.array(z.object({
    id: z.string().required(),
    enabled: z.boolean().default(true),
    when: z.array(z.object({
      field: z.union(RULE_FIELDS),
      op: z.union(RULE_OPS),
      value: z.number(),
      divisor: z.number(),
      remainder: z.number(),
    })).required(),
    text: z.string().required(),
  })).default([]).volatile(),
  maxInjectionChars: z.number().default(DEFAULT_MAX_INJECTION_CHARS),
}) as z<ConfigInput, Config>

/**
 * Read one required safe integer from authored configuration.
 * @param value - authored operand.
 * @param label - diagnostic name of the operand.
 * @returns the operand as a safe integer.
 * @throws TypeError when the operand is missing or not a safe integer.
 */
function requiredInteger(value: number | undefined, label: string): number {
  if (value === undefined || !Number.isSafeInteger(value)) {
    throw new TypeError(`${label} must be a safe integer`)
  }
  return value
}

/**
 * Validate and normalize one authored condition.
 * @param ruleId - identifier of the owning rule, used in diagnostics.
 * @param condition - authored condition.
 * @returns the condition with the operands its operator requires.
 * @throws TypeError when an operand is missing or out of range.
 */
function resolveCondition(ruleId: string, condition: RuleCondition): ResolvedCondition {
  const at = `loop-rules: rule ${JSON.stringify(ruleId)}`
  if (!RULE_FIELDS.some(field => field === condition.field)) {
    throw new TypeError(`${at} has unknown field ${JSON.stringify(condition.field)}`)
  }
  if (condition.op === 'every') {
    const divisor = requiredInteger(condition.divisor, `${at} divisor`)
    if (divisor <= 0) throw new TypeError(`${at} divisor must be positive`)
    const remainder = requiredInteger(condition.remainder ?? 0, `${at} remainder`)
    if (remainder < 0 || remainder >= divisor) {
      throw new TypeError(`${at} remainder must be in [0, ${String(divisor)})`)
    }
    return { field: condition.field, op: 'every', divisor, remainder }
  }
  const value = requiredInteger(condition.value, `${at} value`)
  return { field: condition.field, op: condition.op, value }
}

/**
 * Validate authored configuration and normalize its rules.
 * @param config - plain rule configuration, already unwrapped from any volatile holder.
 * @returns rules in authored order plus the resolved injection bound.
 * @throws TypeError naming the offending rule or bound.
 */
export function resolveConfig(config: RulesInput): ResolvedConfig {
  const maxInjectionChars = config.maxInjectionChars ?? DEFAULT_MAX_INJECTION_CHARS
  if (!Number.isSafeInteger(maxInjectionChars) || maxInjectionChars < MIN_INJECTION_CHARS) {
    throw new TypeError(
      `loop-rules: maxInjectionChars must be a safe integer of at least ${String(MIN_INJECTION_CHARS)}`,
    )
  }
  const seen = new Set<string>()
  const rules = (config.rules ?? []).map((rule, index): ResolvedRule => {
    const id = rule.id.trim()
    if (id === '') throw new TypeError(`loop-rules: rule #${String(index + 1)} needs a non-empty id`)
    if (seen.has(id)) throw new TypeError(`loop-rules: rule ${JSON.stringify(id)} is declared twice`)
    seen.add(id)
    if (rule.text.trim() === '') throw new TypeError(`loop-rules: rule ${JSON.stringify(id)} has empty text`)
    if (rule.when.length === 0) throw new TypeError(`loop-rules: rule ${JSON.stringify(id)} needs at least one condition`)
    return {
      id,
      enabled: rule.enabled ?? true,
      when: rule.when.map(condition => resolveCondition(id, condition)),
      text: rule.text,
    }
  })
  return { rules, maxInjectionChars }
}

/** Comparison operators, keyed so an operator cannot be missed. */
const COMPARATORS: Record<Exclude<RuleOp, 'every'>, (current: number, value: number) => boolean> = {
  eq: (current, value) => current === value,
  neq: (current, value) => current !== value,
  gt: (current, value) => current > value,
  gte: (current, value) => current >= value,
  lt: (current, value) => current < value,
  lte: (current, value) => current <= value,
}

/**
 * Evaluate one validated condition.
 * @param condition - validated condition.
 * @param values - current positions and totals.
 * @returns whether the condition holds.
 */
export function matches(condition: ResolvedCondition, values: RuleValues): boolean {
  const current = values[condition.field]
  if (condition.op === 'every') return current % condition.divisor === condition.remainder
  return COMPARATORS[condition.op](current, condition.value)
}

/**
 * Select the enabled rules whose conditions all hold, in authored order.
 * @param rules - validated rules.
 * @param values - current positions and totals.
 * @returns matching rules; empty when none match or all are disabled.
 */
export function selectRules(rules: readonly ResolvedRule[], values: RuleValues): ResolvedRule[] {
  return rules.filter(rule => rule.enabled && rule.when.every(condition => matches(condition, values)))
}

/**
 * Join matching fragments, truncating to the configured bound.
 * @param rules - matching rules in output order; must be non-empty.
 * @param maxChars - validated injection bound.
 * @returns the injection text, at most `maxChars` characters.
 */
export function renderInjection(rules: readonly ResolvedRule[], maxChars: number): string {
  const joined = rules.map(rule => rule.text).join('\n\n')
  if (joined.length <= maxChars) return joined
  const room = maxChars - TRUNCATION_NOTICE.length - 1
  return `${joined.slice(0, room).trimEnd()}\n${TRUNCATION_NOTICE}`
}
