/**
 * Trial evaluation for the loop-rules card: match staged rules against a
 * trial snapshot of the ladder counts and render the fragment the Host would
 * inject. Pure and session-free — the page asks "what would this table do at
 * turn/step N", never what a live Session currently reports, so every answer
 * is deterministic and changing a count never touches the Host.
 *
 * The matching and rendering rules mirror `@deepseek-ai/dsh-loop-rules`; the
 * package's spec compares both implementations over a matrix so the preview
 * cannot drift from what the Host injects.
 *
 * @module @deepseek-ai/dsh-client-ui-settings-loop-rules/preview
 */

import type { ConditionDraft, RuleDraft } from './drafts.ts'

/** Appended by the Host when joined fragments exceed the bound; the preview repeats it verbatim. */
export const TRUNCATION_NOTICE = '[remaining rule text omitted by maxInjectionChars]'

/** The Host's default upper bound on one injected message. */
export const DEFAULT_MAX_INJECTION_CHARS = 4096

/** Positions and totals one trial evaluates against. */
export interface TrialCounts {
  /** Ladder turn. */
  turn: number
  /** Step inside the turn. */
  step: number
  /** Recorded tool calls. */
  toolCalls: number
  /** Recorded tool results. */
  toolResults: number
}

/** First step of the first turn: the snapshot an authored rule most often targets. */
export const DEFAULT_TRIAL: TrialCounts = { turn: 1, step: 1, toolCalls: 0, toolResults: 0 }

/** Where one rule stands in the trial: not runnable, disabled, or decided. */
export type RuleVerdict = 'incomplete' | 'disabled' | 'match' | 'miss'

/** One rule's trial outcome. */
export interface RuleTrial {
  /** Staged index. */
  readonly index: number
  /** Verdict the rule's row renders. */
  readonly verdict: RuleVerdict
}

/** Result of rendering the trial's matched fragments. */
export interface TrialPreview {
  /** Indexes of the matching rules, in authored order. */
  readonly matched: readonly number[]
  /** Fragments joined exactly as the Host joins them. */
  readonly text: string
  /** Whether the bound cut the rendered text. */
  readonly truncated: boolean
  /** Characters in {@link text}, including the truncation notice. */
  readonly chars: number
}

/**
 * Parse one operand as the safe integer the Host accepts.
 * @param value - draft operand text.
 * @returns the integer, or undefined when the text is not one.
 */
export function operand(value: string): number | undefined {
  if (value.trim() === '') return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

/**
 * Whether one condition can be evaluated: the operator's operands are present and in range.
 * @param condition - draft condition.
 * @returns whether the condition has every operand its operator requires.
 */
export function conditionReady(condition: ConditionDraft): boolean {
  if (condition.op === 'every') {
    const divisor = operand(condition.divisor)
    if (divisor === undefined || divisor <= 0) return false
    const remainder = condition.remainder.trim() === '' ? 0 : operand(condition.remainder)
    return remainder !== undefined && remainder >= 0 && remainder < divisor
  }
  return operand(condition.value) !== undefined
}

/**
 * Whether one condition holds at the trial snapshot.
 * @param condition - draft condition; must be {@link conditionReady}.
 * @param trial - counts to evaluate.
 * @returns whether the condition holds.
 */
export function conditionHolds(condition: ConditionDraft, trial: TrialCounts): boolean {
  const current = trial[condition.field]
  if (condition.op === 'every') {
    const divisor = operand(condition.divisor) ?? 1
    return current % divisor === (condition.remainder.trim() === '' ? 0 : operand(condition.remainder) ?? 0)
  }
  const value = operand(condition.value) ?? 0
  switch (condition.op) {
    case 'eq': return current === value
    case 'neq': return current !== value
    case 'gt': return current > value
    case 'gte': return current >= value
    case 'lt': return current < value
    case 'lte': return current <= value
  }
}

/**
 * Judge one staged rule at the trial snapshot.
 * @param rule - staged rule.
 * @param trial - counts to evaluate.
 * @returns the rule's verdict.
 */
export function verdictOf(rule: RuleDraft, trial: TrialCounts): RuleVerdict {
  if (!rule.enabled) return 'disabled'
  if (rule.when.length === 0 || rule.when.some(condition => !conditionReady(condition))) return 'incomplete'
  return rule.when.every(condition => conditionHolds(condition, trial)) ? 'match' : 'miss'
}

/**
 * Render the fragments the trial selects, with the Host's truncation rule.
 * @param rules - staged rules in authored order.
 * @param trial - counts to evaluate.
 * @param maxChars - validated injection bound from the Host namespace.
 * @returns the matching indexes and the text the Host would inject.
 */
export function preview(rules: readonly RuleDraft[], trial: TrialCounts, maxChars: number): TrialPreview {
  const matched: number[] = []
  const fragments: string[] = []
  rules.forEach((rule, index) => {
    if (verdictOf(rule, trial) !== 'match') return
    matched.push(index)
    fragments.push(rule.text)
  })
  const joined = fragments.join('\n\n')
  if (joined.length <= maxChars) return { matched, text: joined, truncated: false, chars: joined.length }
  const room = maxChars - TRUNCATION_NOTICE.length - 1
  const text = `${joined.slice(0, room).trimEnd()}\n${TRUNCATION_NOTICE}`
  return { matched, text, truncated: true, chars: text.length }
}

/**
 * One rule's verdicts for a whole table.
 * @param rules - staged rules.
 * @param trial - counts to evaluate.
 * @returns the verdict of each rule, in authored order.
 */
export function verdicts(rules: readonly RuleDraft[], trial: TrialCounts): RuleVerdict[] {
  return rules.map(rule => verdictOf(rule, trial))
}
