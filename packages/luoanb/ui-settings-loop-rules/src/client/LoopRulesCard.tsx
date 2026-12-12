/**
 * The loop-rules settings page: the rule table, one rule's editor, and the
 * fragment the trial counts would inject. The page asks for a trial snapshot
 * rather than a live Session, so every verdict and every preview is
 * deterministic and never reaches the Host until a save.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import {
  Button, Checkbox, IconChevronDownOutlineRegular, IconChevronLeftOutlineRegular, IconChevronUpOutlineRegular,
  IconCloseOutlineRegular, IconDownloadOutlineRegular, IconPlusOutlineRegular, IconUploadOutlineRegular,
  Modal, SettingsForm, Switch, Tag, Tooltip, writeClipboard, type TagTone,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { RULE_FIELDS, summarizeRule, type ConditionDraft, type DraftErrorCode, type RuleDraft, type RuleField, type RuleOp } from './drafts.ts'
import { preview, verdicts, type RuleVerdict } from './preview.ts'
import type { LoopRulesCardFace, LoopRulesState } from './controller.ts'
import type { LoopRulesLocaleKey } from './locales.ts'
import type { ImportMode, TransferIssue } from './transfer.ts'
import styles from './LoopRulesCard.module.css'

/** Props the renderer binds for the loop-rules page. */
export type LoopRulesCardProps =
  PropsRuntime<'plugins.item'>
  & PropsLocale<'settings.loopRules'>
  & InjectFace<LoopRulesCardFace>

type T = LoopRulesCardProps['t']

/** The page actions the children call; the snapshot hook arrives as its own prop. */
type CardActions = Omit<LoopRulesCardFace, 'hooks'>

/** Locale key of each validation code. */
const ERROR_KEYS: Record<DraftErrorCode, LoopRulesLocaleKey> = {
  id: 'errId',
  duplicate: 'errDuplicate',
  text: 'errText',
  condition: 'errCondition',
  value: 'errValue',
  divisor: 'errDivisor',
  remainder: 'errRemainder',
}

/** Symbol of each comparison; `every` names its periodic form through the dictionary instead. */
const OPERATOR_SYMBOLS: Record<Exclude<RuleOp, 'every'>, string> = {
  eq: '=',
  neq: '≠',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
}

/** Operator choices in menu order. */
const OPERATORS: readonly RuleOp[] = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'every']

/** Field labels reuse the trial count names. */
const FIELD_LABELS: Record<RuleField, LoopRulesLocaleKey> = {
  turn: 'trialTurn',
  step: 'trialStep',
  toolCalls: 'trialToolCalls',
}

/** One starter template: a label, the fragment it inserts, and its condition. */
const TEMPLATES: readonly {
  label: LoopRulesLocaleKey
  text: LoopRulesLocaleKey
  id: string
  when: readonly ConditionDraft[]
}[] = [
  {
    label: 'templateOpening',
    text: 'templateOpeningText',
    id: 'opening',
    when: [{ field: 'turn', op: 'eq', value: '1', divisor: '', remainder: '' }],
  },
  {
    label: 'templateCheckpoint',
    text: 'templateCheckpointText',
    id: 'checkpoint',
    when: [{ field: 'step', op: 'every', value: '', divisor: '3', remainder: '0' }],
  },
  {
    label: 'templateToolBudget',
    text: 'templateToolBudgetText',
    id: 'tool-budget',
    when: [{ field: 'toolCalls', op: 'gte', value: '10', divisor: '', remainder: '' }],
  },
]

/** One starter template's entry shape. */
type Template = typeof TEMPLATES[number]

/** Copy and tone of each row verdict; the words carry the meaning, not the color. */
const VERDICT_COPY: Record<Exclude<RuleVerdict, 'miss'>, { key: LoopRulesLocaleKey; tone: TagTone }> = {
  match: { key: 'willFire', tone: 'success' },
  disabled: { key: 'offStatus', tone: 'neutral' },
  incomplete: { key: 'incompleteStatus', tone: 'warning' },
}

/**
 * Render the page's one-liner or its editor, as the Plugins page asks.
 * @param props - the view asked for, locale copy, the page snapshot, and its actions.
 * @returns the one-liner, or the editor.
 */
export function LoopRulesCard(props: LoopRulesCardProps) {
  const { t, view } = props
  const state = props.useLoopRulesCard(snapshot => snapshot)
  const [pendingDelete, setPendingDelete] = useState<number | null>(null)
  const [pane, setPane] = useState<'list' | 'editor'>('list')
  const [exportOpen, setExportOpen] = useState(false)
  const [exportPicked, setExportPicked] = useState<boolean[]>([])
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [importMode, setImportMode] = useState<ImportMode>('append')
  const [importIssues, setImportIssues] = useState<TransferIssue[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const idInput = useRef<HTMLInputElement>(null)
  const seenFocus = useRef(0)

  useEffect(() => {
    if (state.focus === seenFocus.current) return
    seenFocus.current = state.focus
    idInput.current?.focus()
  }, [state.focus])

  if (view === 'summary') return t('description')
  if (state.status === 'loading') return <p className={styles.hint}>{t('loading')}</p>
  if (state.status === 'unavailable' && state.rules.length === 0) {
    return (
      <div className={styles.notice} role="status">
        <p className={styles.noticeText}>{t('unavailable')}</p>
        {state.error === null ? null : <p className={styles.error}>{state.error}</p>}
      </div>
    )
  }

  const selected = state.selected >= 0 && state.selected < state.rules.length ? state.selected : -1
  const table = preview(state.rules, state.trial, state.maxInjectionChars)
  const rowVerdicts = verdicts(state.rules, state.trial)
  const labels = {
    unavailable: t('unavailable'),
    readOnly: t('readOnly'),
    saveFailed: t('saveFailed'),
    save: t('save'),
    saving: t('saving'),
  }
  const addRule = useCallback((seedRule?: RuleDraft): void => {
    props.addRule(seedRule)
    setPane('editor')
  }, [props])
  const addBlank = useCallback((): void => { addRule() }, [addRule])
  const pickTemplate = useCallback((template: Template): void => { addRule(seed(template, t)) }, [addRule, t])
  const selectRule = useCallback((index: number): void => {
    props.selectRule(index)
    setPane('editor')
  }, [props])
  const requestDelete = useCallback((index: number): void => { setPendingDelete(index) }, [])
  const closeDelete = useCallback((): void => { setPendingDelete(null) }, [])
  const confirmDelete = useCallback((): void => {
    if (pendingDelete === null) return
    props.removeRule(pendingDelete)
    setPendingDelete(null)
    if (state.rules.length <= 1) setPane('list')
  }, [pendingDelete, props, state.rules.length])
  const backToList = useCallback((): void => { setPane('list') }, [])
  const hiddenOnNarrow = (target: 'list' | 'editor'): string => pane === target ? '' : (styles.narrowHidden ?? '')
  const exportable = state.issues.every(code => code === null)
  const openExport = useCallback((): void => {
    setExportPicked(state.rules.map(() => true))
    setCopyState('idle')
    setExportOpen(true)
  }, [state.rules])
  const closeExport = useCallback((): void => { setExportOpen(false) }, [])
  const pickedIndexes = exportPicked.flatMap((on, index) => on ? [index] : [])
  const exported = exportOpen ? props.exportText(pickedIndexes) : ''
  const toggleExport = useCallback((index: number, next: boolean): void => {
    setExportPicked(current => current.map((on, at) => at === index ? next : on))
    setCopyState('idle')
  }, [])
  const toggleAllExport = useCallback((next: boolean): void => {
    setExportPicked(current => current.map(() => next))
    setCopyState('idle')
  }, [])
  const copyExport = useCallback((): void => {
    void writeClipboard(exported).then((ok) => { setCopyState(ok ? 'copied' : 'failed') })
  }, [exported])
  const openImport = useCallback((): void => {
    setImportText('')
    setImportMode(state.rules.length === 0 ? 'overwrite' : 'append')
    setImportIssues([])
    setImportOpen(true)
  }, [state.rules.length])
  const closeImport = useCallback((): void => { setImportOpen(false) }, [])
  const submitImport = useCallback((): void => {
    const outcome = props.importRules(importText, importMode)
    if (!outcome.ok) {
      setImportIssues(outcome.issues)
      return
    }
    setImportOpen(false)
    setPane('editor')
    setNotice(outcome.renamed > 0
      ? t('importedRenamed', { count: outcome.count, renamed: outcome.renamed })
      : t('imported', { count: outcome.count }))
  }, [importMode, importText, props, t])
  const save = useCallback((): void => { setNotice(null); props.save() }, [props])
  const discard = useCallback((): void => { setNotice(null); props.discard() }, [props])
  const allPicked = state.rules.length > 0 && state.rules.every((_rule, index) => exportPicked[index] === true)
  const somePicked = state.rules.some((_rule, index) => exportPicked[index] === true)

  return (
    <SettingsForm
      labels={labels}
      state={{ available: true, writable: state.writable, dirty: state.dirty, invalid: false, saving: state.saving, failed: false }}
      onSave={save}
      onDiscard={discard}
    >
      <div className={styles.page}>
        {state.rules.length === 0
          ? (
            <EmptyState
              t={t}
              onTemplate={pickTemplate}
              onBlank={addBlank}
              onImport={openImport}
              importEnabled={state.writable && !state.saving}
            />
          )
          : (
            <>
              <div className={styles.toolbar}>
                <Button size="sm" variant="ghost" icon={<IconUploadOutlineRegular />} onClick={openImport}
                  disabled={!state.writable || state.saving}>
                  {t('import')}
                </Button>
                <Button size="sm" variant="ghost" icon={<IconDownloadOutlineRegular />} onClick={openExport}
                  disabled={!state.writable || state.saving || !exportable}
                  title={exportable ? undefined : t('exportInvalid')}>
                  {t('export')}
                </Button>
              </div>
              <div className={styles.grid}>
                <section className={`${styles.listPane} ${hiddenOnNarrow('list')}`} aria-labelledby="loop-rules-list-title">
                  <header className={styles.paneHead}>
                    <h4 id="loop-rules-list-title" className={styles.paneTitle}>{t('listTitle')}</h4>
                    <span className={styles.count}>{state.rules.length}</span>
                    <Button size="sm" variant="outline" icon={<IconPlusOutlineRegular />} onClick={addBlank}>
                      {t('add')}
                    </Button>
                  </header>
                  <ul className={styles.list}>
                    {state.rules.map((rule, index) => (
                      <RuleRow
                        key={`${rule.id}-${String(index)}`}
                        t={t}
                        rule={rule}
                        index={index}
                        verdict={rowVerdicts[index] ?? 'miss'}
                        selected={selected === index}
                        issue={state.issues[index] ?? null}
                        disabled={!state.writable || state.saving}
                        face={props}
                        onSelect={selectRule}
                      />
                    ))}
                  </ul>
                </section>

                <section className={`${styles.editorPane} ${hiddenOnNarrow('editor')}`} aria-label={t('title')}>
                  {selected < 0
                    ? <p className={styles.hint}>{t('empty')}</p>
                    : (
                      <RuleEditor
                        t={t}
                        rule={state.rules[selected] as RuleDraft}
                        index={selected}
                        last={selected === state.rules.length - 1}
                        issue={state.issues[selected] ?? null}
                        disabled={!state.writable || state.saving}
                        idInput={idInput}
                        face={props}
                        onBack={backToList}
                        onRemove={requestDelete}
                      />
                    )}
                </section>

                <PreviewPanel
                  t={t}
                  state={state}
                  table={table}
                  face={props}
                  className={`${styles.previewPane} ${hiddenOnNarrow('editor')}`}
                />
              </div>
            </>
          )}

        {state.error === null ? null : <p className={styles.error} role="status">{state.error}</p>}
        {state.saved && state.error === null
          ? <p className={styles.saved} role="status" aria-live="polite">{t('saved')}</p>
          : null}
        {notice === null ? null : <p className={styles.saved} role="status" aria-live="polite">{notice}</p>}
      </div>

      <Modal
        open={pendingDelete !== null}
        onClose={closeDelete}
        title={t('deleteTitle')}
        closeLabel={t('cancel')}
        description={t('deleteBody', { id: ruleName(state.rules[pendingDelete ?? 0], t) })}
        footer={(
          <>
            <Button variant="outline" onClick={closeDelete}>{t('cancel')}</Button>
            <Button variant="primary" onClick={confirmDelete}>{t('confirmDelete')}</Button>
          </>
        )}
      >
      </Modal>

      <Modal
        open={exportOpen}
        onClose={closeExport}
        title={t('exportTitle')}
        closeLabel={t('cancel')}
        description={t('exportHint')}
        footer={(
          <>
            <Button variant="outline" onClick={closeExport}>{t('cancel')}</Button>
            <Button variant="primary" onClick={copyExport} disabled={pickedIndexes.length === 0}>
              {copyState === 'copied' ? t('exportCopied') : t('exportCopy')}
            </Button>
          </>
        )}
      >
        <div className={styles.transfer}>
          <Checkbox checked={allPicked} indeterminate={somePicked && !allPicked}
            label={t('exportSelectAll')} onChange={toggleAllExport} modalAutofocus />
          <ul className={styles.transferList} aria-label={t('exportTitle')}>
            {state.rules.map((rule, index) => (
              <ExportItem
                key={`${rule.id}-${String(index)}`}
                t={t}
                rule={rule}
                index={index}
                checked={exportPicked[index] === true}
                onToggle={toggleExport}
              />
            ))}
          </ul>
          <label className={styles.fragmentField}>
            <span className={styles.fieldLabel}>{t('exportJsonLabel')}</span>
            <textarea className={styles.textarea} rows={8} readOnly value={exported} aria-label={t('exportJsonLabel')} />
          </label>
          {pickedIndexes.length === 0 ? <p className={styles.hint}>{t('exportEmptySelection')}</p> : null}
          {copyState === 'failed' ? <p className={styles.error} role="status">{t('exportCopyFailed')}</p> : null}
        </div>
      </Modal>

      <Modal
        open={importOpen}
        onClose={closeImport}
        title={t('importTitle')}
        closeLabel={t('cancel')}
        description={t('importHint')}
        footer={(
          <>
            <Button variant="outline" onClick={closeImport}>{t('cancel')}</Button>
            <Button variant="primary" onClick={submitImport} disabled={importText.trim() === ''}>
              {t('importAction')}
            </Button>
          </>
        )}
      >
        <div className={styles.transfer}>
          <textarea className={styles.textarea} rows={9} value={importText} aria-label={t('importTextLabel')}
            placeholder={t('importPlaceholder')} data-modal-autofocus
            onChange={(event) => { setImportText(event.target.value); setImportIssues([]) }} />
          <fieldset className={styles.transferModes}>
            <legend className={styles.legend}>{t('importMode')}</legend>
            <label className={styles.transferMode}>
              <input type="radio" name="loop-rules-import-mode" checked={importMode === 'overwrite'}
                onChange={() => { setImportMode('overwrite') }} />
              <span>{t('importOverwrite')}</span>
            </label>
            <p className={styles.hint}>{t('importOverwriteHint')}</p>
            <label className={styles.transferMode}>
              <input type="radio" name="loop-rules-import-mode" checked={importMode === 'append'}
                onChange={() => { setImportMode('append') }} />
              <span>{t('importAppend')}</span>
            </label>
            <p className={styles.hint}>{t('importAppendHint')}</p>
          </fieldset>
          {importIssues.length === 0
            ? null
            : (
              <ul className={styles.transferIssues} role="alert">
                {importIssues.slice(0, 6).map((issue, at) => (
                  <li key={String(at)} className={styles.error}>{transferIssueText(issue, t)}</li>
                ))}
                {importIssues.length > 6
                  ? <li className={styles.hint}>{t('importMoreIssues', { count: importIssues.length - 6 })}</li>
                  : null}
              </ul>
            )}
        </div>
      </Modal>
    </SettingsForm>
  )
}

/** Render one transfer failure with its rule location when the failure has one. */
function transferIssueText(issue: TransferIssue, t: T): string {
  const located = (reason: string): string => issue.index === undefined
    ? reason
    : `${t('importErrRule', { index: String(issue.index + 1) })} ${reason}`
  switch (issue.code) {
    case 'json': return t('importErrJson')
    case 'kind': return t('importErrKind')
    case 'version': return t('importErrVersion')
    case 'newer': return t('importErrNewer', { version: String(issue.version ?? '') })
    case 'rules': return t('importErrRules')
    case 'empty': return t('importErrEmpty')
    case 'rule': return located(t('importErrRuleShape'))
    case 'field': return located(t('importErrField'))
    case 'id': return located(t(ERROR_KEYS.id))
    case 'duplicate': return located(t(ERROR_KEYS.duplicate))
    case 'text': return located(t(ERROR_KEYS.text))
    case 'condition': return located(t(ERROR_KEYS.condition))
    case 'value': return located(t(ERROR_KEYS.value))
    case 'divisor': return located(t(ERROR_KEYS.divisor))
    case 'remainder': return located(t(ERROR_KEYS.remainder))
  }
}

/** One rule's checkbox row in the export dialog. */
function ExportItem(props: {
  t: T
  rule: RuleDraft
  index: number
  checked: boolean
  onToggle: (index: number, next: boolean) => void
}) {
  const toggle = useCallback((next: boolean): void => { props.onToggle(props.index, next) }, [props.onToggle, props.index])
  return (
    <li className={styles.transferItem}>
      <Checkbox checked={props.checked} label={ruleName(props.rule, props.t)} onChange={toggle} />
      <span className={styles.rowSummary}>{summarizeRule(props.rule)}</span>
    </li>
  )
}

/** Display name of a rule, falling back to the untitled copy. */
function ruleName(rule: RuleDraft | undefined, t: T): string {
  const id = rule?.id.trim() ?? ''
  return id === '' ? t('untitled') : id
}

/** Seed a template's draft with the page's language. */
function seed(template: typeof TEMPLATES[number], t: T): RuleDraft {
  return {
    id: template.id,
    enabled: true,
    when: template.when.map(condition => ({ ...condition })),
    text: t(template.text),
  }
}

/** The empty table's explanation and starter templates. */
function EmptyState(props: {
  t: T
  onTemplate: (template: Template) => void
  onBlank: () => void
  onImport: () => void
  importEnabled: boolean
}) {
  const { t } = props
  return (
    <div className={styles.empty}>
      <p className={styles.emptyTitle}>{t('emptyTitle')}</p>
      <p className={styles.hint}>{t('emptyHint')}</p>
      <div className={styles.templates}>
        {TEMPLATES.map(template => (
          <TemplateButton key={template.id} template={template} label={t(template.label)} onPick={props.onTemplate} />
        ))}
      </div>
      <div className={styles.emptyActions}>
        <Button size="sm" variant="ghost" icon={<IconUploadOutlineRegular />} onClick={props.onImport}
          disabled={!props.importEnabled}>{t('import')}</Button>
        <Button size="sm" variant="ghost" icon={<IconPlusOutlineRegular />} onClick={props.onBlank}>{t('add')}</Button>
      </div>
    </div>
  )
}

/** One starter template's button, with a stable pick handler for its memoized host. */
function TemplateButton(props: { template: Template; label: string; onPick: (template: Template) => void }) {
  const pick = useCallback((): void => { props.onPick(props.template) }, [props.onPick, props.template])
  return <Button size="sm" variant="outline" onClick={pick}>{props.label}</Button>
}

/** One rule's row in the table. */
function RuleRow(props: {
  t: T
  rule: RuleDraft
  index: number
  verdict: RuleVerdict
  selected: boolean
  issue: DraftErrorCode | null
  disabled: boolean
  face: CardActions
  onSelect: (index: number) => void
}) {
  const { t, rule, verdict, face, index } = props
  const name = ruleName(rule, t)
  const chip = verdict === 'miss' ? null : VERDICT_COPY[verdict]
  const toggle = useCallback((_next: boolean): void => { face.toggleRule(index) }, [face, index])
  const select = useCallback((): void => { props.onSelect(index) }, [props.onSelect, index])
  return (
    <li className={styles.row} data-selected={props.selected ? 'true' : 'false'} data-issue={props.issue !== null ? 'true' : 'false'}>
      <Switch
        checked={rule.enabled}
        label={t('enableRule', { id: name })}
        disabled={props.disabled}
        onChange={toggle}
        className={styles.rowSwitch}
      />
      <button type="button" className={styles.rowButton} onClick={select} aria-current={props.selected ? 'true' : undefined}>
        <span className={styles.rowId}>
          {name}
          {props.issue === null ? null : <span className={styles.issueDot} aria-hidden="true" />}
        </span>
        <span className={styles.rowSummary}>{summarizeRule(rule)}</span>
      </button>
      {chip === null
        ? <Tag tone="quiet" className={styles.rowVerdict}>{t('wontFire')}</Tag>
        : <Tag tone={chip.tone} className={styles.rowVerdict}>{t(chip.key)}</Tag>}
    </li>
  )
}

/** The selected rule's inputs. */
function RuleEditor(props: {
  t: T
  rule: RuleDraft
  index: number
  last: boolean
  issue: DraftErrorCode | null
  disabled: boolean
  idInput: React.RefObject<HTMLInputElement | null>
  face: CardActions
  onBack: () => void
  onRemove: (index: number) => void
}) {
  const { t, rule, face, index } = props
  const moveUp = useCallback((): void => { face.moveRule(index, -1) }, [face, index])
  const moveDown = useCallback((): void => { face.moveRule(index, 1) }, [face, index])
  const addCondition = useCallback((): void => { face.addCondition(index) }, [face, index])
  const remove = useCallback((): void => { props.onRemove(index) }, [props.onRemove, index])
  return (
    <div className={styles.editor}>
      <header className={styles.editorHead}>
        <button type="button" className={styles.back} onClick={props.onBack} aria-label={t('backToList')}>
          <IconChevronLeftOutlineRegular />
          <span>{t('backToList')}</span>
        </button>
        <input
          ref={props.idInput}
          className={styles.idInput}
          value={rule.id}
          aria-label={t('id')}
          aria-invalid={props.issue === 'id' || props.issue === 'duplicate' ? true : undefined}
          disabled={props.disabled}
          onChange={(event) => { face.setId(index, event.target.value) }}
        />
        <span className={styles.editorActions}>
          <button type="button" className={styles.iconButton} aria-label={t('moveUp')} disabled={props.disabled || index === 0}
            onClick={moveUp}>
            <IconChevronUpOutlineRegular />
          </button>
          <button type="button" className={styles.iconButton} aria-label={t('moveDown')} disabled={props.disabled || props.last}
            onClick={moveDown}>
            <IconChevronDownOutlineRegular />
          </button>
        </span>
      </header>

      <fieldset className={styles.conditions}>
        <legend className={styles.legend}>{t('conditions')}</legend>
        {rule.when.map((condition, position) => (
          <ConditionRow
            key={String(position)}
            t={t}
            face={face}
            ruleIndex={index}
            condition={condition}
            position={position}
            disabled={props.disabled}
            canRemove={rule.when.length > 1}
          />
        ))}
        <button type="button" className={styles.addCondition} disabled={props.disabled} onClick={addCondition}>
          <IconPlusOutlineRegular />
          {t('addCondition')}
        </button>
      </fieldset>

      <label className={styles.fragmentField}>
        <span className={styles.fieldLabel}>{t('fragment')}</span>
        <textarea
          className={styles.textarea}
          rows={5}
          value={rule.text}
          disabled={props.disabled}
          aria-invalid={props.issue === 'text' ? true : undefined}
          onChange={(event) => { face.setText(index, event.target.value) }}
        />
      </label>
      <div className={styles.counterRow}>
        <span className={styles.counter}>{t('chars')} {rule.text.length}</span>
        <Button size="sm" variant="ghost" onClick={remove} disabled={props.disabled}>{t('remove')}</Button>
      </div>
      {props.issue === null
        ? null
        : <p className={styles.error}>{t('invalid')} {t(ERROR_KEYS[props.issue])}</p>}
    </div>
  )
}

/** Display label of one operator; the periodic form spells out that it takes a divisor and a remainder. */
function operatorLabel(op: RuleOp, t: T): string {
  return op === 'every' ? t('opEvery') : OPERATOR_SYMBOLS[op]
}

/** One condition's field, operator, operands, and the operator's meaning. */
function ConditionRow(props: {
  t: T
  face: CardActions
  ruleIndex: number
  condition: ConditionDraft
  position: number
  disabled: boolean
  canRemove: boolean
}) {
  const { t, condition, face, ruleIndex, position } = props
  const minimum = condition.field === 'turn' || condition.field === 'step' ? 1 : 0
  return (
    <div className={styles.condition}>
      <select className={styles.select} value={condition.field} aria-label={t('field')} disabled={props.disabled}
        onChange={(event) => { face.setConditionField(ruleIndex, position, event.target.value) }}>
        {RULE_FIELDS.map(field => <option key={field} value={field}>{t(FIELD_LABELS[field])}</option>)}
      </select>
      <select className={styles.opSelect} value={condition.op} aria-label={t('operator')} disabled={props.disabled}
        onChange={(event) => { face.setConditionOp(ruleIndex, position, event.target.value) }}>
        {OPERATORS.map(operator => <option key={operator} value={operator}>{operatorLabel(operator, t)}</option>)}
      </select>
      {condition.op === 'every'
        ? (
          <>
            <input className={styles.operand} inputMode="numeric" value={condition.divisor} aria-label={t('divisor')}
              placeholder={t('divisor')} disabled={props.disabled}
              onChange={(event) => { face.setConditionDivisor(ruleIndex, position, event.target.value) }} />
            <input className={styles.operand} inputMode="numeric" value={condition.remainder} aria-label={t('remainder')}
              placeholder={t('remainder')} disabled={props.disabled}
              onChange={(event) => { face.setConditionRemainder(ruleIndex, position, event.target.value) }} />
          </>
        )
        : (
          <input className={styles.operand} inputMode="numeric" value={condition.value} aria-label={t('value')}
            disabled={props.disabled}
            onChange={(event) => { face.setConditionValue(ruleIndex, position, event.target.value) }} />
        )}
      <span className={styles.range}>{t('rangeLabel')} ≥ {minimum}</span>
      <button type="button" className={styles.iconButton} aria-label={t('removeCondition')}
        disabled={props.disabled || !props.canRemove} onClick={() => { face.removeCondition(ruleIndex, position) }}>
        <IconCloseOutlineRegular />
      </button>
      <p className={styles.hint}>{conditionHint(condition, t)}</p>
    </div>
  )
}

/** State a condition's operator reads as, in words rather than color. */
function conditionHint(condition: ConditionDraft, t: T): string {
  switch (condition.op) {
    case 'eq': return t('hintEq')
    case 'neq': return t('hintNeq')
    case 'every': return t('hintEvery', { divisor: condition.divisor || '?', remainder: condition.remainder || '0' })
    default: return t('hintCompare')
  }
}

/** The trial counts and the fragment they would inject. */
function PreviewPanel(props: {
  t: T
  state: LoopRulesState
  table: ReturnType<typeof preview>
  face: CardActions
  className: string
}) {
  const { t, state, table } = props
  const counts = [
    { kind: 'turn' as const, label: t('trialTurn'), help: t('helpTurn') },
    { kind: 'step' as const, label: t('trialStep'), help: t('helpStep') },
    { kind: 'toolCalls' as const, label: t('trialToolCalls'), help: t('helpToolCalls') },
  ]
  return (
    <section className={props.className} aria-labelledby="loop-rules-preview-title">
      <details className={styles.previewDetails} open>
        <summary className={styles.previewHead}>
          <span className={styles.previewTitleRow}>
            <span id="loop-rules-preview-title" className={styles.paneTitle}>{t('previewTitle')}</span>
            <Tooltip label={t('helpPreview')} side="bottom" portal>
              <button
                type="button"
                className={styles.help}
                aria-label={t('helpPreview')}
                onClick={(event) => { event.preventDefault(); event.stopPropagation() }}
              >?</button>
            </Tooltip>
          </span>
          <span className={styles.meta}>{t('previewMeta', { count: table.matched.length, chars: table.chars, max: state.maxInjectionChars })}</span>
        </summary>
        <div className={styles.trial}>
          <span className={styles.trialTitle}>{t('trialTitle')}</span>
          <div className={styles.trialFields}>
            {counts.map(count => (
              <div key={count.kind} className={styles.trialField}>
                <span className={styles.trialLabelRow}>
                  <span className={styles.trialLabel}>{count.label}</span>
                  <Tooltip label={count.help} side="top" portal>
                    <button type="button" className={styles.help} aria-label={count.help}>?</button>
                  </Tooltip>
                </span>
                <input
                  className={styles.trialInput}
                  type="number"
                  min={0}
                  step={1}
                  aria-label={count.label}
                  value={state.trial[count.kind]}
                  onChange={(event) => { props.face.setTrial(count.kind, event.target.value) }}
                />
              </div>
            ))}
          </div>
        </div>
        <p className={styles.fieldLabel}>{t('fragment')}</p>
        <pre className={styles.previewText} data-empty={table.text === '' ? 'true' : 'false'}>
          {table.text === '' ? t('previewEmpty') : table.text}
        </pre>
        {table.truncated ? <p className={styles.warning}>{t('previewTruncated')}</p> : null}
        <p className={`${styles.hint} ${styles.trialNote}`}>{t('trialHint')}</p>
      </details>
    </section>
  )
}
