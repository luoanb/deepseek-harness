/**
 * Summarize the recorded feedback-loop history.
 *
 * Reads the monthly JSONL files written by `dx-record.ts`, filters by loop and
 * time window, and prints one row per loop stage and cache state. Statistics are
 * descriptive: a run count, a mean, a sample standard deviation, and the extremes.
 * The tool never decides whether a value is acceptable.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DxPhase, DxRecord } from './dx-record.ts'
import { historyDirectory, isLoopId } from './dx-record.ts'

/** One aggregated row of history. */
export interface StatRow {
  /** Loop the row aggregates. */
  readonly loop: string
  /** Stage name, or `total` for the whole loop. */
  readonly phase: string
  /** Cache state the row aggregates. */
  readonly cache: string
  /** Number of runs in the row. */
  readonly count: number
  /** Arithmetic mean in milliseconds. */
  readonly meanMs: number
  /** Sample standard deviation in milliseconds. */
  readonly sdMs: number
  /** Smallest value in milliseconds. */
  readonly minMs: number
  /** Largest value in milliseconds. */
  readonly maxMs: number
}

/** Filter applied before aggregation. */
export interface ReportOptions {
  /** Loop to keep; omitted keeps every loop. */
  readonly loop?: string
  /** Width of the trailing window in milliseconds; omitted keeps every time. */
  readonly sinceMs?: number
  /** Reference time for the window; defaults to the current time. */
  readonly now?: Date
}

/**
 * Parse one history text into records.
 * @param text - JSONL history content.
 * @returns the valid records and the number of skipped lines.
 */
export function parseHistory(text: string): { records: DxRecord[]; invalid: number } {
  const records: DxRecord[] = []
  let invalid = 0
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    const parsed = parseLine(trimmed)
    if (parsed === undefined) invalid += 1
    else records.push(parsed)
  }
  return { records, invalid }
}

/**
 * Read every record from a checkout's history directory.
 * @param root - repository root.
 * @returns the records in file order and the number of skipped lines.
 */
export function loadHistory(root: string): { records: DxRecord[]; invalid: number } {
  const directory = historyDirectory(root)
  let files: string[]
  try {
    files = readdirSync(directory)
  } catch (error) {
    if (isMissingDirectory(error)) return { records: [], invalid: 0 }
    throw error
  }
  const records: DxRecord[] = []
  let invalid = 0
  for (const file of files.filter(name => name.endsWith('.jsonl')).sort()) {
    const parsed = parseHistory(readFileSync(join(directory, file), 'utf8'))
    records.push(...parsed.records)
    invalid += parsed.invalid
  }
  return { records, invalid }
}

/**
 * Parse a `--since` window such as `30m`, `24h`, `7d`, or `2w`.
 * @param raw - window as written on the command line.
 * @returns the window width in milliseconds.
 * @throws when the value does not name a supported unit.
 */
export function parseSince(raw: string): number {
  const match = /^(\d+)([mhdw])$/.exec(raw)
  const amount = match === null ? Number.NaN : Number(match[1])
  if (!Number.isFinite(amount)) throw new Error(`--since expects <n><m|h|d|w>, got ${JSON.stringify(raw)}`)
  const unit = match?.[2]
  const scale = unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : unit === 'd' ? 86_400_000 : 604_800_000
  return amount * scale
}

/**
 * Keep the records that match the loop and window.
 * @param records - records to filter.
 * @param options - loop, window width, and reference time.
 * @returns the matching records in input order.
 */
export function filterRecords(records: readonly DxRecord[], options: ReportOptions): DxRecord[] {
  const now = (options.now ?? new Date()).getTime()
  return records.filter(record => (options.loop === undefined || record.loop === options.loop)
    && (options.sinceMs === undefined || now - Date.parse(record.recordedAt) <= options.sinceMs))
}

/**
 * Aggregate records by loop, stage, and cache state.
 * @param records - records to aggregate.
 * @returns the statistic rows ordered by loop, stage, then cache state.
 */
export function summarize(records: readonly DxRecord[]): StatRow[] {
  const groups = new Map<string, { loop: string; phase: string; cache: string; values: number[] }>()
  for (const record of records) {
    const cache = record.attributes['dsh.cache.state'] ?? 'unknown'
    addTo(groups, record.loop, 'total', cache, record.durationMs)
    for (const phase of record.phases) addTo(groups, record.loop, phase.name, cache, phase.durationMs)
  }
  return [...groups.values()]
    .map((group) => {
      const statistics = describe(group.values)
      return { loop: group.loop, phase: group.phase, cache: group.cache, ...statistics }
    })
    .sort((left, right) => left.loop.localeCompare(right.loop)
      || left.phase.localeCompare(right.phase)
      || left.cache.localeCompare(right.cache))
}

/**
 * Format a duration for the human report.
 * @param ms - duration in milliseconds.
 * @returns the duration with two decimals and an `s` suffix.
 */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`
}

/**
 * Parse one JSONL line into a record.
 * @param line - trimmed line.
 * @returns the record, or undefined when the line is malformed.
 */
function parseLine(line: string): DxRecord | undefined {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch (error) {
    // One corrupt line must not hide the rest of the history; the caller counts it.
    void error
    return undefined
  }
  return isDxRecord(value) ? value : undefined
}

/**
 * Test a parsed value for the record fields history consumers rely on.
 * @param value - parsed JSON value.
 * @returns whether the value is a usable record.
 */
function isDxRecord(value: unknown): value is DxRecord {
  if (typeof value !== 'object' || value === null) return false
  const recordedAt = Reflect.get(value, 'recordedAt')
  const durationMs = Reflect.get(value, 'durationMs')
  const phases = Reflect.get(value, 'phases')
  const attributes = Reflect.get(value, 'attributes')
  const change = Reflect.get(value, 'change')
  return Reflect.get(value, 'schemaVersion') === 1
    && typeof Reflect.get(value, 'runId') === 'string'
    && typeof recordedAt === 'string'
    && !Number.isNaN(Date.parse(recordedAt))
    && typeof Reflect.get(value, 'loop') === 'string'
    && typeof durationMs === 'number'
    && Number.isFinite(durationMs)
    && (Reflect.get(value, 'result') === 'success' || Reflect.get(value, 'result') === 'failure')
    && typeof Reflect.get(value, 'exitCode') === 'number'
    && Array.isArray(phases)
    && phases.every(isPhase)
    && isStringArray(Reflect.get(value, 'notes'))
    && typeof attributes === 'object'
    && attributes !== null
    && typeof change === 'object'
    && change !== null
}

/**
 * Test a value for a recorded stage.
 * @param value - candidate value.
 * @returns whether the value has a name and a finite duration.
 */
function isPhase(value: unknown): value is DxPhase {
  if (typeof value !== 'object' || value === null) return false
  const durationMs = Reflect.get(value, 'durationMs')
  return typeof Reflect.get(value, 'name') === 'string' && typeof durationMs === 'number' && Number.isFinite(durationMs)
}

/**
 * Test a value for a string array.
 * @param value - candidate value.
 * @returns whether the value is an array of strings.
 */
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

/**
 * Tell whether a directory read failed because the directory is absent.
 * @param error - caught error.
 * @returns whether the error is `ENOENT`.
 */
function isMissingDirectory(error: unknown): boolean {
  return typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 'ENOENT'
}

/**
 * Append one observation to its group.
 * @param groups - group map keyed by loop, stage, and cache state.
 * @param loop - loop name.
 * @param phase - stage name.
 * @param cache - cache state.
 * @param value - observed milliseconds.
 */
function addTo(
  groups: Map<string, { loop: string; phase: string; cache: string; values: number[] }>,
  loop: string,
  phase: string,
  cache: string,
  value: number,
): void {
  const key = `${loop}\u0000${phase}\u0000${cache}`
  const group = groups.get(key)
  if (group === undefined) groups.set(key, { loop, phase, cache, values: [value] })
  else group.values.push(value)
}

/**
 * Describe one group of observations.
 * @param values - observed milliseconds.
 * @returns count, mean, sample standard deviation, minimum, and maximum.
 */
function describe(values: readonly number[]): { count: number; meanMs: number; sdMs: number; minMs: number; maxMs: number } {
  const count = values.length
  const mean = values.reduce((sum, value) => sum + value, 0) / count
  const spread = count > 1 ? values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (count - 1) : 0
  return { count, meanMs: mean, sdMs: Math.sqrt(spread), minMs: Math.min(...values), maxMs: Math.max(...values) }
}

/** Print one statistic row. */
function printRow(row: StatRow, phaseWidth: number): void {
  const phase = row.phase.padEnd(phaseWidth)
  console.log(`dx: ${row.loop.padEnd(7)} ${phase} cache=${row.cache} n=${String(row.count)} `
    + `mean=${formatSeconds(row.meanMs)} sd=${formatSeconds(row.sdMs)} `
    + `min=${formatSeconds(row.minMs)} max=${formatSeconds(row.maxMs)}`)
}

if (import.meta.main) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  let loop: string | undefined
  let sinceMs: number | undefined
  try {
    const argv = process.argv.slice(2)
    for (let index = 0; index < argv.length; index += 1) {
      const argument = argv[index]
      if (argument === '--loop') {
        const value = argv[index + 1]
        if (value === undefined || !isLoopId(value)) throw new Error(`--loop expects one of dev, verify, build, product, got ${JSON.stringify(value ?? '')}`)
        loop = value
        index += 1
      } else if (argument === '--since') {
        const value = argv[index + 1]
        if (value === undefined) throw new Error('--since needs a value')
        sinceMs = parseSince(value)
        index += 1
      } else {
        throw new Error(`unknown argument ${JSON.stringify(argument ?? '')}`)
      }
    }
  } catch (error) {
    console.error(`dx:report: ${error instanceof Error ? error.message : String(error)}`)
    console.error('dx:report: usage: pnpm run dx:report [--loop <dev|verify|build|product>] [--since <30m|24h|7d|2w>]')
    process.exit(1)
  }
  const history = loadHistory(root)
  const filters: ReportOptions = {
    ...(loop === undefined ? {} : { loop }),
    ...(sinceMs === undefined ? {} : { sinceMs }),
  }
  const rows = summarize(filterRecords(history.records, filters))
  console.log(`dx:report: ${String(history.records.length)} record(s), ${String(history.invalid)} skipped`)
  if (rows.length === 0) console.log('dx:report: no runs match')
  const width = Math.max(0, ...rows.map(row => row.phase.length))
  for (const row of rows) printRow(row, width)
}
