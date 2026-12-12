// @vitest-environment jsdom
/** The loop-rules page as the Plugins detail view renders it. */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
// Side-effect type import: the plugin entry declares the locale namespace map this page's `t` reads.
import '../src/client/index.ts'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { DEFAULT_TRIAL } from '../src/client/preview.ts'
import type { LoopRulesState } from '../src/client/controller.ts'
import { LoopRulesCard, type LoopRulesCardProps } from '../src/client/LoopRulesCard.tsx'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = ((key: keyof typeof en, params?: Record<string, unknown>) =>
  en[key].replace(/\{(\w+)\}/g, (match, name: string) => params !== undefined && name in params ? String(params[name]) : match)) as LoopRulesCardProps['t']

/** A settled page with one enabled rule. */
function state(over: Partial<LoopRulesState> = {}): LoopRulesState {
  return {
    status: 'ready',
    writable: true,
    error: null,
    rules: [{
      id: 'opening',
      enabled: true,
      when: [{ field: 'turn', op: 'eq', value: '1', divisor: '', remainder: '' }],
      text: 'Restate the goal.',
    }],
    selected: 0,
    issues: [null],
    trial: { ...DEFAULT_TRIAL },
    maxInjectionChars: 4096,
    dirty: false,
    saving: false,
    saved: false,
    focus: 0,
    ...over,
  }
}

/** Render the card over a test snapshot store and return its actions. */
function renderCard(initial: LoopRulesState) {
  const store = createSnapshotStore<LoopRulesState>(initial)
  const actions = {
    addRule: vi.fn(), removeRule: vi.fn(), selectRule: vi.fn(), moveRule: vi.fn(), toggleRule: vi.fn(),
    setId: vi.fn(), setText: vi.fn(), setConditionField: vi.fn(), setConditionOp: vi.fn(),
    setConditionValue: vi.fn(), setConditionDivisor: vi.fn(), setConditionRemainder: vi.fn(),
    addCondition: vi.fn(), removeCondition: vi.fn(), setTrial: vi.fn(), save: vi.fn(), discard: vi.fn(),
  }
  const props = {
    view: 'page', t, useLoopRulesCard: bindSnapshotSelector(store), hooks: { loopRulesCard: store }, ...actions,
  } as unknown as LoopRulesCardProps
  render(<LoopRulesCard {...props} />)
  return actions
}

describe('empty table', () => {
  it('offers the starter templates and a blank rule', () => {
    const actions = renderCard(state({ rules: [], selected: -1, issues: [] }))
    expect(screen.getByText(en.emptyTitle)).toBeTruthy()
    for (const label of [en.templateOpening, en.templateCheckpoint, en.templateToolBudget]) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy()
    }
    fireEvent.click(screen.getByRole('button', { name: en.templateOpening }))
    expect(actions.addRule).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: en.add }))
    expect(actions.addRule).toHaveBeenCalledTimes(2)
  })
})

describe('rule table and editor', () => {
  it('shows the rule, its trial verdict, and the injected fragment', () => {
    renderCard(state())
    expect(screen.getByRole('button', { name: /opening/ })).toBeTruthy()
    expect(screen.getByText(en.willFire)).toBeTruthy()
    expect(screen.getByText('turn eq 1')).toBeTruthy()
    expect((screen.getByRole('textbox', { name: en.fragment }) as HTMLTextAreaElement).value).toBe('Restate the goal.')
  })

  it('edits the id and the fragment through the injected face', () => {
    const actions = renderCard(state())
    fireEvent.change(screen.getByLabelText(en.id), { target: { value: 'opening-2' } })
    expect(actions.setId).toHaveBeenCalledWith(0, 'opening-2')
    fireEvent.change(screen.getByRole('textbox', { name: en.fragment }), { target: { value: 'New text.' } })
    expect(actions.setText).toHaveBeenCalledWith(0, 'New text.')
  })

  it('adds and removes conditions', () => {
    const actions = renderCard(state({
      rules: [{
        id: 'opening',
        enabled: true,
        when: [
          { field: 'turn', op: 'eq', value: '1', divisor: '', remainder: '' },
          { field: 'step', op: 'gte', value: '2', divisor: '', remainder: '' },
        ],
        text: 'Restate the goal.',
      }],
    }))
    fireEvent.click(screen.getByRole('button', { name: en.addCondition }))
    expect(actions.addCondition).toHaveBeenCalledWith(0)
    fireEvent.click(screen.getAllByRole('button', { name: en.removeCondition })[0] as HTMLElement)
    expect(actions.removeCondition).toHaveBeenCalledWith(0, 0)
  })

  it('saves only when the staged table is dirty', () => {
    const clean = renderCard(state())
    expect((screen.getByRole('button', { name: en.save }) as HTMLButtonElement).disabled).toBe(true)
    expect(clean.save).not.toHaveBeenCalled()
    cleanup()
    const dirty = renderCard(state({ dirty: true }))
    fireEvent.click(screen.getByRole('button', { name: en.save }))
    expect(dirty.save).toHaveBeenCalledTimes(1)
  })

  it('asks before deleting a rule', () => {
    const actions = renderCard(state())
    fireEvent.click(screen.getByRole('button', { name: en.remove }))
    expect(screen.getByText(en.deleteTitle)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.confirmDelete }))
    expect(actions.removeRule).toHaveBeenCalledWith(0)
  })

  it('explains each trial count from its help control', async () => {
    renderCard(state())
    const help = screen.getAllByRole('button', { name: en.helpTurn })[0] as HTMLElement
    fireEvent.pointerEnter(help)
    await waitFor(() => { expect(screen.getByText(en.helpTurn)).toBeTruthy() })
  })

  it('explains what the preview trial answers', async () => {
    renderCard(state())
    const help = screen.getByRole('button', { name: en.helpPreview })
    fireEvent.pointerEnter(help)
    await waitFor(() => { expect(screen.getAllByText(en.helpPreview).length).toBeGreaterThanOrEqual(1) })
    fireEvent.click(help)
    expect(help).toBeTruthy()
  })

  it('shows the count range beside the condition inputs', () => {
    renderCard(state())
    expect(screen.getByText(`${en.rangeLabel} ≥ 1`)).toBeTruthy()
    cleanup()
    renderCard(state({
      rules: [{
        id: 'tools',
        enabled: true,
        when: [{ field: 'toolCalls', op: 'gte', value: '3', divisor: '', remainder: '' }],
        text: 'Summary.',
      }],
    }))
    expect(screen.getByText(`${en.rangeLabel} ≥ 0`)).toBeTruthy()
  })

  it('spells out the periodic operator and labels the preview text', () => {
    renderCard(state())
    expect(screen.getAllByRole('button', { name: en.helpTurn })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: en.helpStep })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: en.helpToolCalls })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: en.helpToolResults })).toHaveLength(1)
    const operator = screen.getAllByRole('combobox')[1] as HTMLSelectElement
    expect([...operator.options].map(option => option.text)).toContain(en.opEvery)
    expect(screen.getAllByText(en.fragment).length).toBeGreaterThanOrEqual(2)
  })

  it('reports the rule failure the controller recorded', () => {
    renderCard(state({ issues: ['text'] }))
    expect(screen.getByText(`${en.invalid} ${en.errText}`)).toBeTruthy()
  })

  it('reports a deployment without the namespace', () => {
    renderCard(state({ status: 'unavailable', rules: [], selected: -1, issues: [] }))
    expect(screen.getByText(en.unavailable)).toBeTruthy()
  })
})
