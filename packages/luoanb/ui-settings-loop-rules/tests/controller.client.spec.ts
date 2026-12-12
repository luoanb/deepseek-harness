/** The loop-rules page controller: load, stage, validate, save, and the trial snapshot. */

import { describe, expect, it, vi } from 'vitest'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { LOOP_RULES_NS, LoopRulesCardController } from '../src/client/controller.ts'
import type { RuleDraft } from '../src/client/drafts.ts'

/** One Settings namespace view as the describe wire returns it. */
function view(rules: unknown[], revision = 1) {
  return {
    ns: LOOP_RULES_NS,
    autoGenerate: false,
    schema: {},
    value: { rules, maxInjectionChars: 2048 },
    base: {},
    user: {},
    applies: 'live' as const,
    secrets: [],
    revision,
  }
}

/** A client context whose only used member is the Settings remote. */
function context(rules: unknown[], revision = 1) {
  const describe = vi.fn(async () => ({ ok: true as const, value: { writable: true, namespaces: [view(rules, revision)] } }))
  const mutate = vi.fn(async () => ({ ok: true as const, value: view(rules, revision + 1) }))
  const ctx = { remote: { settings: { describe, mutate } } } as unknown as ClientContext
  return { ctx, describe, mutate }
}

/** The controller after loading one table. */
async function loaded(rules: unknown[]) {
  const made = context(rules)
  const controller = new LoopRulesCardController(made.ctx)
  await controller.load()
  return { ...made, controller, state: () => controller.store.getSnapshot() }
}

describe('load', () => {
  it('adopts the namespace value and its injection bound', async () => {
    const { state } = await loaded([{ id: 'a', enabled: true, when: [{ field: 'step', op: 'eq', value: 2 }], text: 'hello' }])
    expect(state().status).toBe('ready')
    expect(state().rules.map(rule => rule.id)).toEqual(['a'])
    expect(state().selected).toBe(0)
    expect(state().maxInjectionChars).toBe(2048)
    expect(state().dirty).toBe(false)
    expect(state().saved).toBe(false)
  })

  it('reports a deployment that does not serve the namespace', async () => {
    const empty = { ok: true as const, value: { writable: true, namespaces: [] } }
    const ctx = { remote: { settings: { describe: async () => empty } } } as unknown as ClientContext
    const controller = new LoopRulesCardController(ctx)
    await controller.load()
    expect(controller.store.getSnapshot().status).toBe('unavailable')
  })

  it('keeps the failure text when the read throws', async () => {
    const ctx = { remote: { settings: { describe: async () => { throw new Error('offline') } } } } as unknown as ClientContext
    const controller = new LoopRulesCardController(ctx)
    await controller.load()
    expect(controller.store.getSnapshot().error).toBe('offline')
  })
})

describe('staged edits', () => {
  it('adds a rule at the top with a table-unique id', async () => {
    const { controller, state } = await loaded([{ id: 'opening', enabled: true, when: [{ field: 'turn', op: 'eq', value: 1 }], text: 'x' }])
    const seed: RuleDraft = { id: 'opening', enabled: true, when: [{ field: 'step', op: 'eq', value: '2', divisor: '', remainder: '' }], text: 'y' }
    controller.inject().addRule(seed)
    expect(state().rules.map(rule => rule.id)).toEqual(['opening-2', 'opening'])
    expect(state().selected).toBe(0)
    expect(state().dirty).toBe(true)
  })

  it('marks the table dirty on edit and restores the accepted table on discard', async () => {
    const { controller, state } = await loaded([{ id: 'a', enabled: true, when: [{ field: 'step', op: 'eq', value: 2 }], text: 'hello' }])
    controller.inject().setText(0, 'changed')
    expect(state().rules[0]?.text).toBe('changed')
    expect(state().dirty).toBe(true)
    controller.inject().discard()
    expect(state().rules[0]?.text).toBe('hello')
    expect(state().dirty).toBe(false)
  })

  it('clamps trial counts to non-negative safe integers', async () => {
    const { controller, state } = await loaded([])
    controller.inject().setTrial('step', '3')
    expect(state().trial.step).toBe(3)
    controller.inject().setTrial('step', '-2')
    expect(state().trial.step).toBe(0)
    controller.inject().setTrial('step', '1.5')
    expect(state().trial.step).toBe(0)
  })
})

describe('save', () => {
  it('refuses an invalid table, marks it, and focuses the first failure', async () => {
    const { controller, state, mutate } = await loaded([
      { id: 'good', enabled: true, when: [{ field: 'step', op: 'eq', value: 2 }], text: 'ok' },
      { id: 'bad', enabled: true, when: [{ field: 'step', op: 'eq', value: 2 }], text: '' },
    ])
    controller.inject().setText(1, '')
    await controller.save()
    expect(mutate).not.toHaveBeenCalled()
    expect(state().issues).toEqual([null, 'text'])
    expect(state().selected).toBe(1)
    expect(state().focus).toBe(1)
  })

  it('writes the whole table with the read revision', async () => {
    const { controller, state, mutate } = await loaded([{ id: 'a', enabled: true, when: [{ field: 'step', op: 'eq', value: 2 }], text: 'hello' }])
    controller.inject().setText(0, 'updated')
    await controller.save()
    expect(mutate).toHaveBeenCalledWith(LOOP_RULES_NS, [{
      op: 'set',
      path: ['rules'],
      value: [{ id: 'a', enabled: true, when: [{ field: 'step', op: 'eq', value: 2 }], text: 'updated' }],
    }], 1)
    expect(state().saved).toBe(true)
    expect(state().dirty).toBe(false)
    expect(state().saving).toBe(false)
  })

  it('keeps the staged table and reports a refused write', async () => {
    const { controller, state, mutate } = await loaded([{ id: 'a', enabled: true, when: [{ field: 'step', op: 'eq', value: 2 }], text: 'hello' }])
    mutate.mockResolvedValueOnce({ ok: false as never, error: { message: 'conflict' } } as never)
    controller.inject().setText(0, 'updated')
    await controller.save()
    expect(state().rules[0]?.text).toBe('updated')
    expect(state().error).toBe('conflict')
    expect(state().saved).toBe(false)
    expect(state().saving).toBe(false)
  })
})
