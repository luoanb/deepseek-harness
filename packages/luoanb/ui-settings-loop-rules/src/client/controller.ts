/**
 * State controller for the loop-rules Plugins page card: reads the resolved
 * namespace value from Settings, stages edits locally, judges them against a
 * trial snapshot, and writes the whole `rules` array back with the revision it
 * read.
 *
 * @module @deepseek-ai/dsh-client-ui-settings-loop-rules/controller
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { createLocalStore } from './store.ts'
import {
  parseRules, ruleIssues, serializeRules,
  type DraftErrorCode, type RuleDraft,
} from './drafts.ts'
import { DEFAULT_MAX_INJECTION_CHARS, DEFAULT_TRIAL, type TrialCounts } from './preview.ts'
import {
  exportDocument, mergeRules, parseDocument,
  type ImportMode, type ImportOutcome,
} from './transfer.ts'

/** Settings namespace of the Host rule plugin. */
export const LOOP_RULES_NS = 'loop-rules'

/** What the card renders. */
export interface LoopRulesState {
  /** Loading, ready, or unavailable when the Host serves no such namespace. */
  status: 'loading' | 'ready' | 'unavailable'
  /** Whether Settings accepts writes. */
  writable: boolean
  /** Transport read or write failure text, already human-readable. */
  error: string | null
  /** Rule drafts in authored order. */
  rules: RuleDraft[]
  /** Index of the rule shown in the editor, or -1 for none. */
  selected: number
  /** One validation failure code per rule, in authored order. */
  issues: (DraftErrorCode | null)[]
  /** Counts the trial and the row verdicts evaluate against. */
  trial: TrialCounts
  /** The Host's injection bound, shown beside the preview. */
  maxInjectionChars: number
  /** Whether the staged table differs from the last accepted one. */
  dirty: boolean
  /** Whether a save is crossing the wire. */
  saving: boolean
  /** Whether the last save in this page landed and staged edits have not started since. */
  saved: boolean
  /** Bumped when the page should move focus to the editor's id field. */
  focus: number
}

/** The registration-side face the card's slot entry injects. */
export interface LoopRulesCardFace {
  hooks: {
    /** Page snapshot bound by the renderer as useLoopRulesCard. */
    loopRulesCard: SnapshotStore<LoopRulesState>
  }
  /** Append a rule (at the top) and select it; a seed gives a template its starting content. */
  addRule: (seed?: RuleDraft) => void
  removeRule: (index: number) => void
  selectRule: (index: number) => void
  moveRule: (index: number, delta: -1 | 1) => void
  toggleRule: (index: number) => void
  setId: (index: number, id: string) => void
  setText: (index: number, text: string) => void
  setConditionField: (index: number, condition: number, field: string) => void
  setConditionOp: (index: number, condition: number, op: string) => void
  setConditionValue: (index: number, condition: number, value: string) => void
  setConditionDivisor: (index: number, condition: number, value: string) => void
  setConditionRemainder: (index: number, condition: number, value: string) => void
  addCondition: (index: number) => void
  removeCondition: (index: number, condition: number) => void
  /** Set one trial count from a number input. */
  setTrial: (kind: keyof TrialCounts, value: string) => void
  /** Serialize the selected staged rules as the versioned exchange document. */
  exportText: (indexes: readonly number[]) => string
  /** Validate and stage a pasted document under the chosen merge mode. */
  importRules: (text: string, mode: ImportMode) => ImportOutcome
  save: () => void
  discard: () => void
}

/** One fresh comparison condition. */
function comparison(): RuleDraft['when'][number] {
  return { field: 'step', op: 'eq', value: '', divisor: '', remainder: '' }
}

/** Parse one trial input as a non-negative safe integer. */
function count(value: string): number {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0
}

/** Follows one Settings namespace and stages the rule table. */
export class LoopRulesCardController {
  /** Snapshot consumed through the renderer's bound selector hook. */
  readonly store: SnapshotStore<LoopRulesState> = createLocalStore({
    status: 'loading',
    writable: false,
    error: null,
    rules: [],
    selected: -1,
    issues: [],
    trial: { ...DEFAULT_TRIAL },
    maxInjectionChars: DEFAULT_MAX_INJECTION_CHARS,
    dirty: false,
    saving: false,
    saved: false,
    focus: 0,
  })

  private revision = 0
  private writable = false
  private accepted: RuleDraft[] = []
  private saving = false
  private disposed = false

  /** @param ctx - client plugin context carrying the Settings remote namespace. */
  constructor(private readonly ctx: ClientContext) {}

  /** Read the namespace and replace the staged table with the resolved value. */
  async load(): Promise<void> {
    let result
    try {
      result = await this.ctx.remote.settings.describe()
    } catch (error: unknown) {
      if (!this.disposed) this.fail(error instanceof Error ? error.message : String(error))
      return
    }
    if (this.disposed) return
    if (!result.ok) {
      this.fail(result.error.message)
      return
    }
    this.writable = result.value.writable
    const view = result.value.namespaces.find(entry => entry.ns === LOOP_RULES_NS)
    if (view === undefined) {
      this.store.update((state) => { state.status = 'unavailable' })
      return
    }
    this.accept(view)
  }

  /** Write the staged rules, reporting validation or transport failures in place. */
  async save(): Promise<void> {
    const state = this.store.getSnapshot()
    const issues = ruleIssues(state.rules)
    const firstInvalid = issues.findIndex(code => code !== null)
    if (firstInvalid >= 0) {
      this.store.update((draft) => {
        draft.issues = issues
        draft.selected = firstInvalid
        draft.error = null
        draft.saved = false
        draft.focus++
      })
      return
    }
    if (!this.writable || this.saving) return
    this.saving = true
    this.store.update((draft) => { draft.saving = true; draft.error = null })
    try {
      const result = await this.ctx.remote.settings.mutate(
        LOOP_RULES_NS,
        [{ op: 'set', path: ['rules'], value: serializeRules(state.rules) }],
        this.revision,
      )
      if (this.disposed) return
      if (!result.ok) {
        this.fail(result.error.message)
        return
      }
      this.accept(result.value, true)
    } finally {
      this.saving = false
      if (!this.disposed) this.store.update((draft) => { draft.saving = false })
    }
  }

  /** Return to the last value the Host accepted. */
  discard(): void {
    if (!this.dirty()) return
    this.store.update((state) => {
      state.rules = clone(this.accepted)
      state.issues = state.rules.map(() => null)
      state.dirty = false
      state.saved = false
      state.error = null
      state.selected = state.rules.length === 0 ? -1 : Math.min(state.selected, state.rules.length - 1)
    })
  }

  /** Release the snapshot; later publishes are ignored. */
  dispose(): void {
    this.disposed = true
  }

  /**
   * Build the face the card's slot registration injects.
   * @returns the hooks, actions, and readers the card renders from.
   */
  inject(): LoopRulesCardFace {
    return {
      hooks: { loopRulesCard: this.store },
      addRule: (seed) => {
        this.edit((rules) => {
          const base = seed ?? { id: `rule-${String(rules.length + 1)}`, enabled: true, when: [comparison()], text: '' }
          rules.unshift(clone([{ ...base, id: uniqueId(base.id, rules) }])[0] as RuleDraft)
          return 0
        })
        this.store.update((state) => { state.focus++ })
      },
      removeRule: (index) => { this.edit((rules) => { rules.splice(index, 1); return Math.max(0, Math.min(index, rules.length - 1)) }) },
      selectRule: (index) => { this.store.update((state) => { state.selected = index }) },
      moveRule: (index, delta) => {
        this.edit((rules) => {
          const target = index + delta
          if (target < 0 || target >= rules.length) return index
          const [moved] = rules.splice(index, 1)
          if (moved !== undefined) rules.splice(target, 0, moved)
          return target
        })
      },
      toggleRule: (index) => {
        this.edit((rules) => {
          const rule = rules[index]
          if (rule !== undefined) rule.enabled = !rule.enabled
          return index
        })
      },
      setId: (index, id) => {
        this.edit((rules) => {
          const rule = rules[index]
          if (rule !== undefined) rule.id = id
          return index
        })
      },
      setText: (index, text) => {
        this.edit((rules) => {
          const rule = rules[index]
          if (rule !== undefined) rule.text = text
          return index
        })
      },
      setConditionField: (index, condition, field) => {
        this.edit((rules) => {
          const draft = rules[index]?.when[condition]
          if (draft !== undefined) {
            draft.field = field as RuleDraft['when'][number]['field']
            draft.value = ''
            draft.divisor = ''
            draft.remainder = ''
          }
          return index
        })
      },
      setConditionOp: (index, condition, op) => {
        this.edit((rules) => {
          const draft = rules[index]?.when[condition]
          if (draft !== undefined) draft.op = op as RuleDraft['when'][number]['op']
          return index
        })
      },
      setConditionValue: (index, condition, value) => { this.setOperand(index, condition, 'value', value) },
      setConditionDivisor: (index, condition, value) => { this.setOperand(index, condition, 'divisor', value) },
      setConditionRemainder: (index, condition, value) => { this.setOperand(index, condition, 'remainder', value) },
      addCondition: (index) => { this.edit((rules) => { rules[index]?.when.push(comparison()); return index }) },
      removeCondition: (index, condition) => { this.edit((rules) => { rules[index]?.when.splice(condition, 1); return index }) },
      setTrial: (kind, value) => {
        this.store.update((state) => { state.trial = { ...state.trial, [kind]: count(value) } })
      },
      exportText: (indexes) => {
        const rules = this.store.getSnapshot().rules
        const picked = [...new Set(indexes)]
          .sort((left, right) => left - right)
          .flatMap((index) => {
            const rule = rules[index]
            return rule === undefined ? [] : [rule]
          })
        return exportDocument(picked)
      },
      importRules: (text, mode) => this.importRules(text, mode),
      save: () => { void this.save() },
      discard: () => { this.discard() },
    }
  }

  /**
   * Validate a pasted document and stage the merged table without writing Settings.
   * @param text - pasted exchange document.
   * @param mode - replace the staged table or append to it.
   * @returns imported count and renamed count, or every located failure.
   */
  private importRules(text: string, mode: ImportMode): ImportOutcome {
    const parsed = parseDocument(text)
    if (!parsed.ok) return parsed
    const current = this.store.getSnapshot().rules
    const merged = mergeRules(current, parsed.rules, mode)
    const first = mode === 'append' ? current.length : 0
    this.store.update((state) => {
      state.rules = merged.rules
      state.selected = merged.rules.length === 0 ? -1 : Math.min(first, merged.rules.length - 1)
      state.issues = ruleIssues(merged.rules)
      state.dirty = !sameTable(merged.rules, this.accepted)
      state.saved = false
      state.error = null
    })
    return { ok: true, count: parsed.rules.length, renamed: merged.renamed }
  }

  /** Apply one staged edit and republish the snapshot. */
  private edit(mutate: (rules: RuleDraft[]) => number): void {
    this.store.update((state) => {
      const rules = clone(state.rules)
      state.rules = rules
      state.selected = mutate(rules)
      state.issues = ruleIssues(rules)
      state.dirty = !sameTable(rules, this.accepted)
      state.saved = false
      state.error = null
    })
  }

  /** Set one numeric operand of a condition. */
  private setOperand(index: number, condition: number, operand: 'value' | 'divisor' | 'remainder', value: string): void {
    this.edit((rules) => {
      const draft = rules[index]?.when[condition]
      if (draft !== undefined) draft[operand] = value
      return index
    })
  }

  /** Whether the staged table differs from the accepted one. */
  private dirty(): boolean {
    return !sameTable(this.store.getSnapshot().rules, this.accepted)
  }

  /** Adopt one Host view as both the staged and the accepted table. */
  private accept(view: SettingsNamespaceView, saved = false): void {
    const rules = parseRules(view.value)
    this.revision = view.revision
    this.accepted = clone(rules)
    const limit = (view.value as { maxInjectionChars?: unknown }).maxInjectionChars
    this.store.update((state) => {
      state.status = 'ready'
      state.writable = this.writable
      state.error = null
      state.rules = rules
      state.selected = state.selected >= 0 && state.selected < rules.length ? state.selected : (rules.length > 0 ? 0 : -1)
      state.issues = rules.map(() => null)
      state.maxInjectionChars = typeof limit === 'number' && Number.isSafeInteger(limit) && limit > 0
        ? limit
        : DEFAULT_MAX_INJECTION_CHARS
      state.dirty = false
      state.saved = saved
    })
  }

  /** Record one transport failure without dropping the staged table. */
  private fail(message: string): void {
    this.store.update((state) => {
      state.status = state.rules.length === 0 && !state.writable ? 'unavailable' : 'ready'
      state.error = message
      state.saved = false
    })
  }
}

/** Deep-copy drafts, including their conditions. */
function clone(rules: readonly RuleDraft[]): RuleDraft[] {
  return rules.map(rule => ({ ...rule, when: rule.when.map(condition => ({ ...condition })) }))
}

/** A table-unique id derived from the wanted one, so a repeated template or default still validates. */
function uniqueId(wanted: string, rules: readonly RuleDraft[]): string {
  const base = wanted.trim() === '' ? 'rule' : wanted
  let candidate = base
  let suffix = 2
  while (rules.some(rule => rule.id.trim() === candidate)) {
    candidate = `${base}-${String(suffix)}`
    suffix++
  }
  return candidate
}

/** Whether two staged tables serialize to the same authored value. */
function sameTable(left: readonly RuleDraft[], right: readonly RuleDraft[]): boolean {
  return JSON.stringify(serializeRules(left)) === JSON.stringify(serializeRules(right))
}
