/**
 * Report the latency of the four feedback loops as facts, without judging them.
 *
 * Each loop starts from a different command and ends at a different observable
 * result: the development loop from `dev:web` to a served Web GUI and a rebuilt
 * client bundle, the verification loop from a working-tree change to a
 * trustworthy exit code, the delivery loop from a change to a distributable
 * artifact tree, and the product loop from a user launch to a first response.
 * The tool prints the total and, where the underlying command already reports
 * per-stage timings, the stages that make it up.
 *
 * No thresholds live here: a run reports milliseconds and exit status, and the
 * caller decides whether a value is acceptable.
 *
 * Usage: `pnpm run timing <dev|verify|build|product> [--json <path>] [--timeout <ms>] [loop arguments]`.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execa } from 'execa'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

/** The four feedback loops this tool reports on. */
export type LoopId = 'dev' | 'verify' | 'build' | 'product'

/** One measured stage inside a loop. */
export interface PhaseTiming {
  /** Stage label as the underlying command reports it, or this tool's own name for the stage. */
  readonly phase: string
  /** Stage duration in milliseconds. */
  readonly ms: number
}

/** One loop measurement. */
export interface LoopReport {
  /** Loop that was measured. */
  readonly loop: LoopId
  /** End-to-end duration in milliseconds. */
  readonly durationMs: number
  /** Stages the underlying command reported, in reporting order. */
  readonly phases: readonly PhaseTiming[]
  /** Facts about the run that change how the numbers should be read. */
  readonly notes: readonly string[]
}

/** A parsed `timing` command line. */
export interface LoopArguments {
  /** Loop to measure. */
  readonly loop: LoopId
  /** JSON report path; omitted prints only the human report. */
  readonly jsonPath: string | undefined
  /** Budget for the whole loop run, in milliseconds. */
  readonly timeoutMs: number
  /** Arguments forwarded verbatim to the loop command. */
  readonly forwarded: readonly string[]
}

/** Every accepted loop id. */
export const LOOP_IDS: readonly LoopId[] = ['dev', 'verify', 'build', 'product']

/** Default loop budget: a delivery build of this repository takes minutes, not seconds. */
export const DEFAULT_TIMEOUT_MS = 1_800_000

/**
 * Parse the command line.
 * @param argv - arguments after the script name.
 * @returns the loop, report path, budget, and forwarded arguments.
 * @throws when the loop is missing or unknown, or a flag lacks a valid value.
 */
export function parseLoopArguments(argv: readonly string[]): LoopArguments {
  let loop: LoopId | undefined
  let jsonPath: string | undefined
  let timeoutMs = DEFAULT_TIMEOUT_MS
  const forwarded: string[] = []
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === undefined) break
    if (argument === '--json') {
      const value = argv[index + 1]
      if (value === undefined) throw new Error('--json needs a value')
      jsonPath = resolve(value)
      index += 1
    } else if (argument === '--timeout') {
      const value = argv[index + 1]
      if (value === undefined) throw new Error('--timeout needs a value')
      const parsed = Number(value)
      if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`--timeout expects a positive integer, got ${JSON.stringify(value)}`)
      timeoutMs = parsed
      index += 1
    } else if (loop === undefined && isLoopId(argument)) {
      loop = argument
    } else {
      forwarded.push(argument)
    }
  }
  if (loop === undefined) throw new Error(`expected one of ${LOOP_IDS.join(', ')}, got ${JSON.stringify(argv[0] ?? '')}`)
  return { loop, jsonPath, timeoutMs, forwarded }
}

/**
 * Test a token for a supported loop id.
 * @param value - candidate token.
 * @returns whether the token names a loop.
 */
export function isLoopId(value: string): value is LoopId {
  return (LOOP_IDS as readonly string[]).includes(value)
}

/**
 * Read the stages an artifact build reports.
 * @param output - captured `run-gates` output.
 * @returns one phase per completed gate, in completion order.
 */
export function parseBuildPhases(output: string): PhaseTiming[] {
  return matchPhases(output, /^run-gates: PASS (.+?) \(([\d.]+)s\)$/gm)
}

/**
 * Read the stages a scoped verification run reports.
 * @param output - captured `verify:changed` output.
 * @returns one phase per finished step, in completion order.
 */
export function parseVerifyPhases(output: string): PhaseTiming[] {
  return matchPhases(output, /^verify:changed: (.+?) (?:passed|failed) in ([\d.]+)s$/gm)
}

/**
 * Collect `label (seconds)` pairs from a line-oriented report.
 * @param output - captured command output.
 * @param pattern - global pattern whose first group is the label and second the seconds.
 * @returns the collected phases in output order.
 */
function matchPhases(output: string, pattern: RegExp): PhaseTiming[] {
  const phases: PhaseTiming[] = []
  for (const match of output.matchAll(pattern)) {
    const label = match[1]
    const seconds = Number(match[2])
    if (label === undefined || !Number.isFinite(seconds)) continue
    phases.push({ phase: label, ms: seconds * 1000 })
  }
  return phases
}

/**
 * Extract the served URL from a `dsh web` readiness line.
 * @param line - one output line.
 * @returns the URL when the line announces readiness, otherwise undefined.
 */
export function readyUrlOf(line: string): string | undefined {
  return /dsh web: (https?:\/\/\S+)/.exec(line)?.[1]
}

/** A running child process whose output this tool forwards. */
interface MeasuredChild {
  /** Resolves with the exit code when the process ends. */
  readonly exited: Promise<number | null>
  /** Captured output, forwarded to this process's stdout. */
  readonly output: () => string
  /** Request termination. */
  kill(): void
}

/**
 * Start one child and forward its output while capturing it.
 * @param command - executable.
 * @param args - arguments.
 * @param environment - extra environment entries.
 * @returns the running child.
 */
function startMeasured(command: string, args: readonly string[], environment: NodeJS.ProcessEnv = {}): MeasuredChild {
  const child = execa(command, [...args], {
    cwd: repoRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    reject: false,
    env: { ...process.env, ...environment },
  })
  let captured = ''
  const onData = (chunk: Buffer): void => {
    process.stdout.write(chunk)
    captured = (captured + chunk.toString()).slice(-1_000_000)
  }
  child.stdout.on('data', onData)
  child.stderr.on('data', onData)
  return { exited: child.then(result => result.exitCode ?? null, () => null), output: () => captured, kill: () => { child.kill('SIGTERM') } }
}

/**
 * Measure the artifact build and the stages `run-gates` reports.
 * @param options - parsed command line.
 * @returns the report.
 * @throws when the build fails.
 */
async function measureBuild(options: LoopArguments): Promise<LoopReport> {
  const startedAt = performance.now()
  const child = startMeasured('pnpm', ['run', 'build:artifacts', ...options.forwarded])
  const code = await withTimeout(child.exited, options.timeoutMs, 'build:artifacts', child)
  const durationMs = performance.now() - startedAt
  if (code !== 0) throw new Error(`build:artifacts exited with ${String(code)}\n${child.output()}`)
  return { loop: 'build', durationMs, phases: parseBuildPhases(child.output()), notes: [] }
}

/**
 * Measure a scoped verification run and the steps it reports.
 * @param options - parsed command line.
 * @returns the report.
 * @throws when the verification run fails.
 */
async function measureVerify(options: LoopArguments): Promise<LoopReport> {
  const startedAt = performance.now()
  const command = options.forwarded[0] === 'full' ? ['run', 'typecheck'] : ['run', 'verify:changed', '--', ...options.forwarded]
  const child = startMeasured('pnpm', command)
  const code = await withTimeout(child.exited, options.timeoutMs, 'verify', child)
  const durationMs = performance.now() - startedAt
  if (code !== 0) throw new Error(`verify exited with ${String(code)}\n${child.output()}`)
  return { loop: 'verify', durationMs, phases: parseVerifyPhases(child.output()), notes: [] }
}

/**
 * Measure the development loop through the existing timing entry.
 * @param options - parsed command line.
 * @returns the report.
 * @throws when `dev:web:timing` fails.
 */
async function measureDev(options: LoopArguments): Promise<LoopReport> {
  const reportPath = join(mkdtempSync(join(tmpdir(), 'dsh-loop-timing-')), 'dev.json')
  const startedAt = performance.now()
  const child = startMeasured(process.execPath, [
    '--import', 'tsx/esm', 'scripts/dev-web-timing.ts',
    '--json', reportPath,
    '--timeout', String(options.timeoutMs),
    ...options.forwarded,
  ])
  const code = await withTimeout(child.exited, options.timeoutMs, 'dev', child)
  const durationMs = performance.now() - startedAt
  if (code !== 0) throw new Error(`dev:web:timing exited with ${String(code)}\n${child.output()}`)
  const measured = JSON.parse(readFileSync(reportPath, 'utf8')) as { startupMs: number; hmrMs: number[] }
  rmSync(reportPath, { force: true })
  const rounds = measured.hmrMs
  return {
    loop: 'dev',
    durationMs,
    phases: [
      { phase: 'startup', ms: measured.startupMs },
      ...rounds.map((ms, index) => ({ phase: `hot update ${String(index + 1)}`, ms })),
    ],
    notes: [],
  }
}

/**
 * Measure the product loop: a launch of the Web GUI to its first served response.
 * @param options - parsed command line.
 * @returns the report.
 * @throws when the Host never serves a response inside the budget.
 */
async function measureProduct(options: LoopArguments): Promise<LoopReport> {
  const home = mkdtempSync(join(tmpdir(), 'dsh-loop-product-'))
  const startedAt = performance.now()
  const child = startMeasured(process.execPath, [
    '--import', 'tsx/esm', 'apps/cli/src/bin.ts', 'web', '--no-open', '--port', '0',
    ...options.forwarded,
  ], { DSH_HOME: home, DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY ?? 'keyless-loop-timing' })
  try {
    const url = await waitForUrl(child, options.timeoutMs)
    const bootMs = performance.now() - startedAt
    const first = await waitForResponse(url, options.timeoutMs)
    return {
      loop: 'product',
      durationMs: performance.now() - startedAt,
      phases: [
        { phase: 'host boot', ms: bootMs },
        { phase: 'first response', ms: first.at - startedAt - bootMs },
      ],
      notes: [`isolated Harness home: ${home}`, `url: ${url}`, `first response status: ${String(first.status)}`],
    }
  } finally {
    child.kill()
    await child.exited
    rmSync(home, { recursive: true, force: true })
  }
}

/**
 * Wait for the `dsh web` readiness line.
 * @param child - running Host.
 * @param timeoutMs - observation budget.
 * @returns the advertised URL.
 * @throws when no URL appears inside the budget.
 */
async function waitForUrl(child: MeasuredChild, timeoutMs: number): Promise<string> {
  const startedAt = performance.now()
  for (;;) {
    for (const line of child.output().split('\n')) {
      const url = readyUrlOf(line)
      if (url !== undefined) return url
    }
    if (performance.now() - startedAt > timeoutMs) throw new Error(`dsh web did not advertise a URL within ${String(timeoutMs)}ms`)
    await new Promise(resolveDelay => setTimeout(resolveDelay, 50))
  }
}

/**
 * Poll the served URL until any HTTP response arrives; the status describes the
 * answer, and a redirect or denial still proves the server answered.
 * @param url - advertised URL.
 * @param timeoutMs - observation budget.
 * @returns the arrival time and status of the first response.
 * @throws when no response arrives inside the budget.
 */
async function waitForResponse(url: string, timeoutMs: number): Promise<{ at: number; status: number }> {
  const startedAt = performance.now()
  for (;;) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) })
      return { at: performance.now(), status: response.status }
    } catch (error) {
      // A refused connection is expected until the listener is ready; only the budget decides failure.
      void error
    }
    if (performance.now() - startedAt > timeoutMs) throw new Error(`no response from ${url} within ${String(timeoutMs)}ms`)
    await new Promise(resolveDelay => setTimeout(resolveDelay, 50))
  }
}

/**
 * Await a child exit inside a budget.
 * @param exited - child exit promise.
 * @param timeoutMs - budget.
 * @param label - loop label for the diagnostic.
 * @param child - the running child, terminated when the budget expires.
 * @returns the exit code.
 * @throws when the budget expires.
 */
async function withTimeout(exited: Promise<number | null>, timeoutMs: number, label: string, child: MeasuredChild): Promise<number | null> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      exited,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          child.kill()
          reject(new Error(`${label} did not finish within ${String(timeoutMs)}ms`))
        }, timeoutMs)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

/** Format one duration for the human report. */
function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`
}

/**
 * Measure one loop.
 * @param options - parsed command line.
 * @returns the report.
 * @throws when the loop fails or its budget expires.
 */
export async function measureLoop(options: LoopArguments): Promise<LoopReport> {
  switch (options.loop) {
    case 'build': return measureBuild(options)
    case 'verify': return measureVerify(options)
    case 'dev': return measureDev(options)
    case 'product': return measureProduct(options)
  }
}

const invokedPath = process.argv[1]
const isMain = invokedPath !== undefined && import.meta.url === pathToFileURL(resolve(invokedPath)).href
if (isMain) {
  let options: LoopArguments
  try {
    options = parseLoopArguments(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    console.error('timing: usage: pnpm run timing <dev|verify|build|product> [--json <path>] [--timeout <ms>] [loop arguments]')
    process.exit(1)
  }
  measureLoop(options).then((report) => {
    console.log(`\ntiming: ${report.loop} loop ${seconds(report.durationMs)}`)
    for (const phase of report.phases) console.log(`timing:   ${phase.phase} ${seconds(phase.ms)}`)
    for (const note of report.notes) console.log(`timing:   note: ${note}`)
    if (options.jsonPath !== undefined) {
      writeFileSync(options.jsonPath, `${JSON.stringify(report, undefined, 2)}\n`)
      console.log(`timing: report written to ${options.jsonPath}`)
    }
    process.exit(0)
  }, (error: unknown) => {
    console.error(`timing: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  })
}
