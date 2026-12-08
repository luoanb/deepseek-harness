/**
 * Measure the Web development loop: the wait from `pnpm run dev:web` to a
 * servable Web GUI, and the wait from one source edit to the rebuilt client
 * bundle the browser hot-swaps.
 *
 * Each hot-update round rewrites one string literal in a client plugin's locale
 * table, waits until the marker reaches that package's `lib/client.js` — the
 * artifact the Host stat-polls and the browser fetches — then restores the
 * source. The measured path is the developer's: source edit, type emit, tsdown
 * bundle, Host reload broadcast.
 *
 * MUST NOT run beside `pnpm run build`, `build:artifacts`, or another `dev:web`:
 * they write the same `lib/` and `apps/web/dist/` trees.
 *
 * Usage: `pnpm run dev:web:timing [--rounds <n>] [--skip-build] [--json <path>]
 * [--timeout <ms>] [--probe-source <file> --probe-needle <literal> --probe-artifact <file>]
 * [dev-web arguments]`. Unrecognized arguments are forwarded to `dev:web`, which
 * forwards the ones it does not own to `dsh web`.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execa } from 'execa'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

/**
 * One measured edit: the source file to touch, the literal to replace inside
 * it, and the built artifact the replacement must reach.
 */
export interface TimingProbe {
  /** Absolute path of the source file the round rewrites. */
  readonly source: string
  /** Literal text replaced by the round's marker; it must occur exactly once. */
  readonly needle: string
  /** Absolute path of the built artifact that must receive the marker. */
  readonly artifact: string
}

/** A client plugin's English hero headline: unique in the file, preserved by bundling. */
export const DEFAULT_PROBE: TimingProbe = {
  source: join(repoRoot, 'packages/client/ui-conversation/src/client/locales.ts'),
  needle: "'Into the Unknown'",
  artifact: join(repoRoot, 'packages/client/ui-conversation/lib/client.js'),
}

/** Default number of measured hot updates. */
export const DEFAULT_ROUNDS = 3

/** Default wait for one readiness or hot-update observation, in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 120_000

/** Milliseconds between artifact inspections; large enough to stay off the watchers' back. */
const POLL_INTERVAL_MS = 50

/** A parsed `dev:web:timing` command line. */
export interface TimingArguments {
  /** Hot-update rounds to measure. */
  readonly rounds: number
  /** Wait per readiness or hot-update observation, in milliseconds. */
  readonly timeoutMs: number
  /** Report path for the JSON summary; omitted prints only the human report. */
  readonly jsonPath: string | undefined
  /** Harness home the measured server uses; omitted runs against a temporary one. */
  readonly home: string | undefined
  /** Edited source, needle, and expected artifact. */
  readonly probe: TimingProbe
  /** Arguments forwarded verbatim to `dev:web`. */
  readonly forwarded: readonly string[]
}

/**
 * Parse the command line.
 * @param argv - arguments after the script name.
 * @param base - repository root the default probe paths resolve against.
 * @returns the parsed arguments, with every unrecognized token forwarded to `dev:web`.
 * @throws when a timed flag has a missing or invalid value.
 */
export function parseTimingArguments(argv: readonly string[], base: string = repoRoot): TimingArguments {
  let rounds = DEFAULT_ROUNDS
  let timeoutMs = DEFAULT_TIMEOUT_MS
  let jsonPath: string | undefined
  let home: string | undefined
  let source = DEFAULT_PROBE.source
  let needle = DEFAULT_PROBE.needle
  let artifact = DEFAULT_PROBE.artifact
  const forwarded: string[] = []
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === undefined) break
    const next = (name: string): string => {
      const value = argv[index + 1]
      if (value === undefined) throw new Error(`${name} needs a value`)
      index += 1
      return value
    }
    if (argument === '--rounds') {
      rounds = positiveInteger('--rounds', next('--rounds'))
    } else if (argument === '--timeout') {
      timeoutMs = positiveInteger('--timeout', next('--timeout'))
    } else if (argument === '--json') {
      jsonPath = resolve(next('--json'))
    } else if (argument === '--home') {
      home = resolve(next('--home'))
    } else if (argument === '--probe-source') {
      source = resolve(base, next('--probe-source'))
    } else if (argument === '--probe-needle') {
      needle = next('--probe-needle')
    } else if (argument === '--probe-artifact') {
      artifact = resolve(base, next('--probe-artifact'))
    } else {
      forwarded.push(argument)
    }
  }
  const probe: TimingProbe = { source, needle, artifact }
  return { rounds, timeoutMs, jsonPath, home, probe, forwarded }
}

/**
 * Interpret a positive integer flag value.
 * @param name - flag name for the diagnostic.
 * @param value - raw argument text.
 * @returns the parsed integer.
 * @throws when the value is not a positive integer.
 */
function positiveInteger(name: string, value: string): number {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${name} expects a positive integer, got ${JSON.stringify(value)}`)
  return parsed
}

/**
 * Build a round's marker.
 * @param round - 1-based round number.
 * @param token - run-unique suffix, so rounds cannot observe an earlier marker.
 * @returns marker text safe inside a single-quoted locale string.
 */
export function markerFor(round: number, token: string): string {
  return `DSH HMR TUNE ${String(round)} ${token}`
}

/**
 * Replace the probe literal with the round's marker.
 * @param text - current source text.
 * @param needle - literal to replace.
 * @param marker - replacement text, written back as a single-quoted string.
 * @returns the rewritten source text.
 * @throws when the literal does not occur exactly once.
 */
export function rewriteProbe(text: string, needle: string, marker: string): string {
  const occurrences = text.split(needle).length - 1
  if (occurrences !== 1) throw new Error(`probe literal occurs ${String(occurrences)} times; it must occur exactly once`)
  return text.replace(needle, `'${marker}'`)
}

/**
 * Compute the distribution of measured rounds.
 * @param values - measured durations in milliseconds, in round order.
 * @returns minimum, median (middle value, or the mean of the two middle values), and maximum.
 */
export function summarize(values: readonly number[]): { readonly min: number; readonly median: number; readonly max: number } {
  if (values.length === 0) throw new Error('summarize needs at least one measurement')
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 === 1
    ? measurementAt(sorted, middle)
    : (measurementAt(sorted, middle - 1) + measurementAt(sorted, middle)) / 2
  return { min: measurementAt(sorted, 0), median, max: measurementAt(sorted, sorted.length - 1) }
}

/**
 * Read one sorted measurement.
 * @param sorted - measurements in ascending order.
 * @param index - position to read.
 * @returns the measurement at that position.
 * @throws when the position is outside the array.
 */
function measurementAt(sorted: readonly number[], index: number): number {
  const value = sorted[index]
  if (value === undefined) throw new Error(`no measurement at index ${String(index)}`)
  return value
}

/**
 * Extract the served URL from one `dsh web` line.
 * @param line - one output line from the Web development loop.
 * @returns the URL when the line announces readiness, otherwise undefined.
 */
export function readyUrlOf(line: string): string | undefined {
  return /dsh web: (https?:\/\/\S+)/.exec(line)?.[1]
}

/** Format a duration for the human report. */
function seconds(milliseconds: number): string {
  return `${(milliseconds / 1000).toFixed(2)}s`
}

/**
 * Poll one artifact until it contains the marker.
 * @param artifact - artifact path to inspect.
 * @param marker - text that must appear after the rebuild.
 * @param timeoutMs - observation budget.
 * @returns milliseconds from the call to the first observation containing the marker.
 * @throws when the marker does not arrive inside the budget.
 */
export async function waitForMarker(artifact: string, marker: string, timeoutMs: number): Promise<number> {
  const needle = Buffer.from(marker)
  const startedAt = performance.now()
  for (;;) {
    if (readFileSync(artifact).includes(needle)) return performance.now() - startedAt
    if (performance.now() - startedAt > timeoutMs) {
      throw new Error(`${artifact} did not receive the marker within ${String(timeoutMs)}ms`)
    }
    await new Promise(resolveDelay => setTimeout(resolveDelay, POLL_INTERVAL_MS))
  }
}

/**
 * Poll one artifact until the marker is gone, so the next round starts clean.
 * @param artifact - artifact path to inspect.
 * @param marker - text the restored source must remove.
 * @param timeoutMs - observation budget.
 * @throws when the marker survives the budget.
 */
export async function waitForMarkerRemoval(artifact: string, marker: string, timeoutMs: number): Promise<void> {
  const needle = Buffer.from(marker)
  const startedAt = performance.now()
  for (;;) {
    if (!readFileSync(artifact).includes(needle)) return
    if (performance.now() - startedAt > timeoutMs) {
      throw new Error(`${artifact} kept the marker past ${String(timeoutMs)}ms`)
    }
    await new Promise(resolveDelay => setTimeout(resolveDelay, POLL_INTERVAL_MS))
  }
}

/** The JSON report written by `--json`. */
export interface TimingReport {
  /** Milliseconds from spawning `dev:web` to the served URL line. */
  readonly startupMs: number
  /** One duration per hot-update round, in round order. */
  readonly hmrMs: readonly number[]
  /** Artificial probe file the rounds rewrote; restore it from Git if a run was killed hard. */
  readonly probeSource: string
  /** Artifact the rounds waited on. */
  readonly probeArtifact: string
  /** URL the Host advertised. */
  readonly url: string
  /** Harness home the measured server used. */
  readonly home: string
}

/**
 * Start the Web development loop this run measures.
 * @param options - parsed command line supplying the forwarded arguments.
 * @param home - Harness home the served Host reads and writes.
 * @returns the running `dev:web` process, with its output piped to this one.
 */
function spawnDevWeb(options: TimingArguments, home: string) {
  return execa(process.execPath, [
    '--import', 'tsx/esm', 'scripts/dev-web.ts',
    ...(options.forwarded.includes('--no-open') ? [] : ['--no-open']),
    ...options.forwarded,
  ], {
    cwd: repoRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    reject: false,
    env: {
      ...process.env,
      DSH_HOME: home,
      DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY ?? 'keyless-timing-no-call',
    },
  })
}

/**
 * Run one `dev:web` process to readiness, then time the requested edit rounds.
 * @param options - parsed command line.
 * @returns the startup and per-round measurements.
 * @throws when the development loop exits before readiness or an observation times out.
 */
async function measure(options: TimingArguments): Promise<TimingReport> {
  const original = readFileSync(options.probe.source, 'utf8')
  void rewriteProbe(original, options.probe.needle, markerFor(1, 'dry-run'))
  const token = Math.random().toString(16).slice(2, 8)
  const ownsHome = options.home === undefined
  const home = options.home ?? mkdtempSync(join(tmpdir(), 'dsh-dev-web-timing-'))
  let restoring = false
  const restore = (): void => {
    if (restoring) return
    restoring = true
    try {
      writeFileSync(options.probe.source, original)
    } catch (error) {
      console.error(`dev-web:timing: could not restore ${options.probe.source}: ${String(error)}`)
    }
  }
  process.on('exit', restore)
  const startedAt = performance.now()
  const child = spawnDevWeb(options, home)
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      restore()
      child.kill(signal)
      process.exit(signal === 'SIGINT' ? 130 : 0)
    })
  }

  let output = ''
  let url: string | undefined
  const ready = Promise.withResolvers<string>()
  const onData = (chunk: Buffer): void => {
    process.stdout.write(chunk)
    output = (output + chunk.toString()).slice(-64_000)
    // The final segment has no newline yet, so a URL split across chunks would resolve truncated.
    const lines = output.split('\n')
    for (const line of lines.slice(0, -1)) {
      const found = readyUrlOf(line)
      if (found !== undefined) ready.resolve(found)
    }
  }
  child.stdout.on('data', onData)
  child.stderr.on('data', onData)
  void child.then((result) => {
    ready.reject(new Error(`dev:web exited before readiness (code ${String(result.exitCode)}):\n${output}`))
  }, (error: unknown) => { ready.reject(error) })

  const timer = setTimeout(() => {
    ready.reject(new Error(`dev:web did not serve within ${String(options.timeoutMs)}ms:\n${output}`))
  }, options.timeoutMs)
  try {
    url = await ready.promise
  } finally {
    clearTimeout(timer)
  }
  const startupMs = performance.now() - startedAt
  console.log(`\ndev-web:timing: ready at ${url} after ${seconds(startupMs)}`)

  const hmrMs: number[] = []
  try {
    for (let round = 1; round <= options.rounds; round += 1) {
      const marker = markerFor(round, token)
      writeFileSync(options.probe.source, rewriteProbe(original, options.probe.needle, marker))
      const measured = await waitForMarker(options.probe.artifact, marker, options.timeoutMs)
      hmrMs.push(measured)
      console.log(`dev-web:timing: hot update ${String(round)} took ${seconds(measured)}`)
      writeFileSync(options.probe.source, original)
      await waitForMarkerRemoval(options.probe.artifact, marker, options.timeoutMs)
    }
  } finally {
    restore()
    child.kill('SIGTERM')
    await child.catch(() => undefined)
    if (ownsHome) rmSync(home, { recursive: true, force: true })
  }
  return {
    startupMs,
    hmrMs,
    probeSource: options.probe.source,
    probeArtifact: options.probe.artifact,
    url,
    home,
  }
}

const invokedPath = process.argv[1]
const isMain = invokedPath !== undefined && import.meta.url === pathToFileURL(resolve(invokedPath)).href
if (isMain) {
  let options: TimingArguments
  try {
    options = parseTimingArguments(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    console.error('dev-web:timing: usage: pnpm run dev:web:timing [--rounds <n>] [--skip-build] [--json <path>] [--timeout <ms>] [dev-web arguments]')
    process.exit(1)
  }
  measure(options).then((report) => {
    const summary = summarize(report.hmrMs)
    console.log(`\ndev-web:timing: startup ${seconds(report.startupMs)}`)
    console.log(`dev-web:timing: hot update ${seconds(summary.median)} median (${seconds(summary.min)} min, ${seconds(summary.max)} max) over ${String(report.hmrMs.length)} rounds`)
    console.log(`dev-web:timing: probe ${report.probeSource} → ${report.probeArtifact}`)
    if (options.jsonPath !== undefined) {
      writeFileSync(options.jsonPath, `${JSON.stringify(report, undefined, 2)}\n`)
      console.log(`dev-web:timing: report written to ${options.jsonPath}`)
    }
    process.exit(0)
  }, (error: unknown) => {
    console.error(`dev-web:timing: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  })
}
