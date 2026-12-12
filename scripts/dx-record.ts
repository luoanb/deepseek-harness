/**
 * Record one feedback-loop run as an OpenTelemetry-shaped history line.
 *
 * A record keeps the facts a later comparison needs: the loop, its duration, the
 * stages the loop command reported, the outcome, and the conditions that decide
 * whether two runs are comparable. Records are appended to a local JSONL history
 * and never rewritten, so a slow or failed run stays available for review.
 *
 * Field names follow the OpenTelemetry CI/CD semantic conventions where one
 * exists; `dsh.*` keys are repository extensions that carry comparison conditions.
 *
 * Commands record as a side effect of their own run through `recordSideEffect`;
 * `DSH_DX_RECORD=0` turns that side effect off.
 */
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { hostname, platform } from 'node:os'
import { dirname, join } from 'node:path'

/** The four feedback loops a record can describe. */
export type LoopId = 'dev' | 'verify' | 'build' | 'product'

/** Every accepted loop id. */
export const LOOP_IDS: readonly LoopId[] = ['dev', 'verify', 'build', 'product']

/** Environment switch that turns the recording side effect off. */
export const DX_RECORD_ENV = 'DSH_DX_RECORD'

/** One measured stage inside a loop. */
export interface DxPhase {
  /** Stage label as the loop command reports it. */
  readonly name: string
  /** Stage duration in milliseconds. */
  readonly durationMs: number
}

/** Version-control state of the checkout a run measured. */
export interface DxChange {
  /** Content-derived identifier of the working-tree state. */
  readonly id: string
  /** Commit the run started from. */
  readonly revision: string
  /** Whether the working tree had uncommitted changes. */
  readonly dirty: boolean
  /** Number of changed files `git status` reported. */
  readonly files: number
}

/** Conditions that decide whether two runs are comparable. */
export interface DxContext {
  /** Version-control state of the checkout. */
  readonly change: DxChange
  /** Whether the TypeScript build info files already exist. */
  readonly cache: 'present' | 'absent'
  /** Host name the run executed on. */
  readonly host: string
  /** Operating system identifier. */
  readonly platform: string
  /** Node.js runtime version. */
  readonly runtime: string
  /** Compiler the run would select, or `unset` when the environment names none. */
  readonly compiler: string
}

/** Facts one run contributes to its record. */
export interface DxRecordInput {
  /** Loop that was measured. */
  readonly loop: LoopId
  /** Total duration in milliseconds. */
  readonly durationMs: number
  /** Outcome the command produced. */
  readonly result: 'success' | 'failure'
  /** Exit code the command returned. */
  readonly exitCode: number
  /** Stages the underlying command reported, in reporting order. */
  readonly phases: readonly DxPhase[]
  /** Run notes that change how the numbers should be read. */
  readonly notes: readonly string[]
  /** Arguments forwarded to the loop command. */
  readonly arguments: readonly string[]
}

/** One persisted run record. */
export interface DxRecord {
  /** Record format version. */
  readonly schemaVersion: 1
  /** Unique identifier of this run. */
  readonly runId: string
  /** ISO 8601 time the record was written. */
  readonly recordedAt: string
  /** Loop that was measured. */
  readonly loop: LoopId
  /** Total duration in milliseconds. */
  readonly durationMs: number
  /** Outcome the command produced. */
  readonly result: 'success' | 'failure'
  /** Exit code the command returned. */
  readonly exitCode: number
  /** Stages the underlying command reported, in reporting order. */
  readonly phases: readonly DxPhase[]
  /** OpenTelemetry-shaped comparison attributes. */
  readonly attributes: Readonly<Record<string, string>>
  /** Version-control state of the checkout. */
  readonly change: DxChange
  /** Redacted notes. */
  readonly notes: readonly string[]
}

/** Build-info files whose presence means the checkout already compiled its programs. */
const CACHE_MARKERS = ['tsconfig.host.tsbuildinfo', 'tsconfig.client.tsbuildinfo'] as const

/** Query parameters that carry credentials into a recorded note. */
const SECRET_QUERY = /([?&](?:token|key|secret|password|authorization)=)[^&\s]+/gi

/**
 * Report whether the checkout already holds its TypeScript build info.
 * @param root - repository root.
 * @returns `present` when every build-info file exists, otherwise `absent`.
 */
export function cacheState(root: string): 'present' | 'absent' {
  return CACHE_MARKERS.every(marker => existsSync(join(root, marker))) ? 'present' : 'absent'
}

/**
 * Read the version-control state of a checkout.
 * @param root - repository root.
 * @returns the current revision and the working-tree change count.
 * @throws when git cannot describe the checkout.
 */
export function collectChange(root: string): DxChange {
  const revision = git(root, ['rev-parse', 'HEAD']).trim()
  const status = git(root, ['status', '--porcelain'])
  const files = status.split('\n').filter(line => line.trim() !== '').length
  return { id: changeId(root), revision, dirty: files > 0, files }
}

/**
 * Derive an identifier from the working-tree content, so runs of one change group together.
 * @param root - repository root.
 * @returns a short content hash of the tracked diff and the untracked files.
 */
function changeId(root: string): string {
  const hash = createHash('sha256')
  hash.update(git(root, ['status', '--porcelain']))
  hash.update(git(root, ['diff', 'HEAD']))
  for (const path of untrackedPaths(root)) {
    hash.update(path)
    try {
      hash.update(readFileSync(join(root, path)))
    } catch (error) {
      // A path that vanished between listing and reading cannot identify content; its name still distinguishes it.
      void error
    }
  }
  return hash.digest('hex').slice(0, 16)
}

/**
 * List untracked files that Git would still report.
 * @param root - repository root.
 * @returns repository-relative paths.
 */
function untrackedPaths(root: string): string[] {
  return git(root, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(path => path !== '')
}

/**
 * Collect the comparison conditions of one run.
 * @param root - repository root.
 * @returns the change, cache state, host, platform, runtime, and compiler.
 */
export function collectContext(root: string): DxContext {
  return {
    change: collectChange(root),
    cache: cacheState(root),
    host: hostname(),
    platform: platform(),
    runtime: process.version,
    compiler: process.env.DSH_TYPESCRIPT_COMPILER ?? 'unset',
  }
}

/**
 * Mask credentials in one note.
 * @param note - note text as the loop reported it.
 * @returns the note with credential query values replaced by `[redacted]`.
 */
export function redactNote(note: string): string {
  return note.replace(SECRET_QUERY, '$1[redacted]')
}

/**
 * Mask credentials in every note.
 * @param notes - notes as the loop reported them.
 * @returns the redacted notes in the same order.
 */
export function redactNotes(notes: readonly string[]): string[] {
  return notes.map(redactNote)
}

/**
 * Build one record without touching the filesystem.
 * @param input - facts the run produced.
 * @param context - comparison conditions of the run.
 * @param now - record time; defaults to the current time.
 * @returns the record.
 */
export function buildRecord(input: DxRecordInput, context: DxContext, now: Date = new Date()): DxRecord {
  return {
    schemaVersion: 1,
    runId: `${now.getTime().toString(36)}-${randomUUID().slice(0, 8)}`,
    recordedAt: now.toISOString(),
    loop: input.loop,
    durationMs: Math.round(input.durationMs),
    result: input.result,
    exitCode: input.exitCode,
    phases: input.phases.map(phase => ({ name: phase.name, durationMs: Math.round(phase.durationMs) })),
    attributes: {
      'cicd.pipeline.name': input.loop,
      'host.name': context.host,
      'os.type': context.platform,
      'process.runtime.version': context.runtime,
      'dsh.cache.state': context.cache,
      'dsh.compiler': context.compiler,
      'dsh.command.arguments': input.arguments.join(' '),
    },
    change: context.change,
    notes: redactNotes(input.notes),
  }
}

/**
 * Resolve the history directory of a checkout.
 * @param root - repository root.
 * @returns the directory that holds the monthly history files.
 */
export function historyDirectory(root: string): string {
  return join(root, '.dsh-report', 'dx')
}

/**
 * Resolve the monthly history file for one time.
 * @param root - repository root.
 * @param at - time the file covers; its local calendar month names the file.
 * @returns the absolute history file path.
 */
export function historyPath(root: string, at: Date): string {
  const month = `${String(at.getFullYear())}-${String(at.getMonth() + 1).padStart(2, '0')}`
  return join(historyDirectory(root), `runs-${month}.jsonl`)
}

/**
 * Append one record to the monthly history file.
 * @param root - repository root.
 * @param record - record to persist.
 * @returns the absolute path of the file that received the record.
 * @throws when the history directory cannot be created or written.
 */
export function appendRecord(root: string, record: DxRecord): string {
  const path = historyPath(root, new Date(record.recordedAt))
  try {
    mkdirSync(dirname(path), { recursive: true })
    appendFileSync(path, `${JSON.stringify(record)}\n`, 'utf8')
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`cannot append the run record to ${path}: ${reason}`)
  }
  return path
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
 * Report whether commands should record their runs.
 * @param env - environment to read; defaults to this process.
 * @returns false only when `DSH_DX_RECORD=0`.
 */
export function dxRecordingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[DX_RECORD_ENV] !== '0'
}

/**
 * Record one run as a command side effect.
 *
 * Recording is best effort here: a command that already produced its own result
 * keeps that result and exit code, and a failed record is reported on stderr
 * instead of replacing the command's failure.
 * @param root - repository root.
 * @param input - facts the run produced.
 * @param now - record time; defaults to the current time.
 * @param env - environment that carries the switch; defaults to this process.
 */
export function recordSideEffect(
  root: string,
  input: DxRecordInput,
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (!dxRecordingEnabled(env)) return
  try {
    recordRun(root, input, now)
  } catch (error) {
    console.error(`dx: cannot record the ${input.loop} run: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Build and persist one record for a finished run.
 * @param root - repository root.
 * @param input - facts the run produced.
 * @param now - record time; defaults to the current time.
 * @returns the record and the file that received it.
 * @throws when the history file cannot be written.
 */
export function recordRun(root: string, input: DxRecordInput, now: Date = new Date()): { record: DxRecord; path: string } {
  const record = buildRecord(input, collectContext(root), now)
  return { record, path: appendRecord(root, record) }
}

/**
 * Run one git command and return its standard output.
 * @param root - repository root.
 * @param args - git arguments.
 * @returns the command's standard output.
 * @throws when git is missing or exits non-zero.
 */
function git(root: string, args: readonly string[]): string {
  const result = spawnSync('git', [...args], { cwd: root, encoding: 'utf8' })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout
}
