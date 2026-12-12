/**
 * Verify the workspaces a local diff touches instead of the whole repository.
 *
 * The full aggregates (`pnpm run typecheck`, `pnpm run lint`, `pnpm run test:gui`)
 * stay the CI and pre-push evidence. During local iteration they spend minutes on
 * unchanged workspaces, so this command maps the diff to owning packages and runs
 * only their projects: `tsc -b` for each owning package, `vitest run` for their
 * `tests/` directories (plus any changed spec file), and Oxlint over the changed
 * TypeScript files. Changed Markdown rejoins the bilingual pairing check.
 *
 * Changes outside every workspace (repository scripts, `tsconfig.*.json`) fall back
 * to the two aggregate programs, because those files belong to both faces.
 *
 * Usage: `pnpm run verify:changed [-- --base <git-ref>] [--plan]`.
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { pnpmCommand } from './release/process.ts'
import { implementationArgs, resolveCommandCompiler } from './typescript-compiler.ts'
import { recordSideEffect } from './dx-record.ts'
import type { DxPhase } from './dx-record.ts'

/** One workspace package the diff touches. */
export interface ChangedPackage {
  /** Package name from its manifest. */
  readonly name: string
  /** Absolute directory, without a trailing separator. */
  readonly directory: string
}

/** Everything one invocation runs, derived from the diff alone. */
export interface VerificationPlan {
  /** Files the diff added or modified, repository-relative. */
  readonly changedFiles: readonly string[]
  /** Owning workspace packages, deduplicated. */
  readonly packages: readonly ChangedPackage[]
  /** Package projects to compile with `tsc -b`, repository-relative. */
  readonly projects: readonly string[]
  /** Directories or spec files passed to `vitest run`. */
  readonly testTargets: readonly string[]
  /** Changed TypeScript files passed to Oxlint. */
  readonly lintFiles: readonly string[]
  /** Changed Markdown whose bilingual pair must stay consistent. */
  readonly markdownFiles: readonly string[]
  /** Changed files no workspace owns. */
  readonly unownedFiles: readonly string[]
}

/** Command-line selection for one invocation. */
export interface VerifyChangedArguments {
  /** Git revision the working tree is compared against. */
  readonly base: string
  /** Print the plan without running it. */
  readonly planOnly: boolean
}

const TYPECHECK_FILES = /\.(?:ts|tsx|mts|cts)$/u
const LINT_FILES = /\.(?:ts|tsx|mts|cts)$/u
const PAIRED_MARKDOWN = /\.md$/u
const SPEC_FILES = /\.(?:spec|test)\.(?:ts|tsx|mts|cts)$/u
const EXCLUDED_LINT_PREFIXES = ['vendor/', 'native/', 'node_modules/'] as const
const PACKAGE_TSCONFIGS = ['tsconfig.host.json', 'tsconfig.client.json', 'tsconfig.json'] as const

/**
 * Parse the command line.
 * @param args - Arguments after the script path.
 * @returns The comparison base and whether to print the plan only.
 * @throws If an option is unknown.
 */
export function parseVerifyChangedArguments(args: readonly string[]): VerifyChangedArguments {
  // `pnpm run <script> -- --base <ref>` forwards the separator itself; parseArgs
  // would treat every later flag as a positional argument.
  const argv = args[0] === '--' ? args.slice(1) : args
  const { values } = parseArgs({
    args: [...argv],
    options: {
      base: { type: 'string', default: 'HEAD' },
      plan: { type: 'boolean', default: false },
    },
    strict: true,
  })
  return { base: values.base, planOnly: values.plan }
}

/**
 * List the files the working tree adds or modifies relative to one revision.
 * @param root - Repository root.
 * @param base - Git revision to compare against.
 * @returns Repository-relative paths of existing files, deduplicated in git order.
 * @throws If git fails; its stderr becomes the error message.
 */
export function changedFiles(root: string, base: string): string[] {
  const tracked = gitLines(root, ['diff', '--name-only', '--diff-filter=ACMRT', base])
  const untracked = gitLines(root, ['ls-files', '--others', '--exclude-standard'])
  return [...new Set([...tracked, ...untracked])].filter(file => existsSync(resolve(root, file)))
}

/**
 * Read the workspace packages pnpm reports for this repository.
 * @param root - Repository root containing the workspace definition.
 * @returns Every named workspace package with its absolute directory.
 * @throws If pnpm fails or prints a payload without named packages.
 */
export function workspacePackages(root: string): ChangedPackage[] {
  const [command, ...prefix] = pnpmCommand()
  const result = spawnSync(command, [...prefix, 'ls', '-r', '--depth', '-1', '--json'], { cwd: root, encoding: 'utf8' })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) throw new Error(`verify:changed: pnpm ls failed: ${result.stderr.trim()}`)
  const parsed: unknown = JSON.parse(result.stdout)
  if (!Array.isArray(parsed)) throw new Error('verify:changed: pnpm ls did not print an array')
  const packages: ChangedPackage[] = []
  for (const entry of parsed) {
    if (typeof entry !== 'object' || entry === null) continue
    const { name, path } = entry as { readonly name?: unknown; readonly path?: unknown }
    if (typeof name !== 'string' || typeof path !== 'string') continue
    const directory = path.replace(/[\\/]+$/u, '')
    // The root manifest owns the repository, not every file in it.
    if (directory === root) continue
    packages.push({ name, directory })
  }
  if (packages.length === 0) throw new Error('verify:changed: pnpm ls reported no workspace packages')
  return packages
}

/**
 * Find the workspace that owns one file.
 * @param file - Absolute file path.
 * @param packages - Workspace packages to search.
 * @returns The innermost owning package, or undefined for repository-level files.
 */
export function ownerOf(file: string, packages: readonly ChangedPackage[]): ChangedPackage | undefined {
  let owner: ChangedPackage | undefined
  for (const candidate of packages) {
    if (file === candidate.directory || file.startsWith(`${candidate.directory}${sep}`)) {
      if (owner === undefined || candidate.directory.length > owner.directory.length) owner = candidate
    }
  }
  return owner
}

/**
 * Decide whether one Markdown file belongs to a bilingual pair.
 * @param file - Absolute Markdown path.
 * @param exists - Filesystem predicate.
 * @returns True when the file or its counterpart exists.
 */
function hasBilingualPair(file: string, exists: (path: string) => boolean): boolean {
  return file.endsWith('.zh.md') ? exists(file.slice(0, -'.zh.md'.length) + '.md') : exists(file.slice(0, -'.md'.length) + '.zh.md')
}

/**
 * Derive the verification steps for one diff.
 * @param root - Repository root; paths in the plan are relative to it.
 * @param files - Changed files, repository-relative.
 * @param packages - Workspace packages used to assign ownership.
 * @param exists - Filesystem predicate, injectable for tests.
 * @returns The plan this invocation runs.
 */
export function planVerification(
  root: string,
  files: readonly string[],
  packages: readonly ChangedPackage[],
  exists: (path: string) => boolean = existsSync,
): VerificationPlan {
  const owners = new Map<string, ChangedPackage>()
  const unownedFiles: string[] = []
  for (const file of files) {
    const owner = ownerOf(resolve(root, file), packages)
    if (owner === undefined) unownedFiles.push(file)
    else owners.set(owner.directory, owner)
  }

  const projects: string[] = []
  const testTargets: string[] = []
  for (const owner of owners.values()) {
    const faceConfigs = PACKAGE_TSCONFIGS
      .map(config => resolve(owner.directory, config))
      .filter(project => exists(project))
    // Face configs name the two compiler faces; a plain tsconfig.json is the
    // package's only project, unless it is a face config as well.
    const selected = faceConfigs.some(project => project.endsWith('tsconfig.host.json') || project.endsWith('tsconfig.client.json'))
      ? faceConfigs.filter(project => !project.endsWith('tsconfig.json'))
      : faceConfigs
    for (const project of selected) projects.push(relative(root, project))
    const tests = resolve(owner.directory, 'tests')
    if (exists(tests)) testTargets.push(relative(root, tests))
  }

  // Repository scripts and root configuration live in both aggregate programs.
  if (unownedFiles.some(file => TYPECHECK_FILES.test(file))) {
    for (const aggregate of ['tsconfig.host.json', 'tsconfig.client.json'] as const) {
      if (exists(resolve(root, aggregate))) projects.push(aggregate)
    }
  }

  const coveredByTestsDirectory = (file: string): boolean =>
    testTargets.some(target => file === target || file.startsWith(`${target}/`))
  const changedSpecs = files.filter(file => SPEC_FILES.test(file) && !coveredByTestsDirectory(file))
  testTargets.push(...changedSpecs)

  const lintFiles = files.filter(file =>
    LINT_FILES.test(file) && !EXCLUDED_LINT_PREFIXES.some(prefix => file.startsWith(prefix)))
  const markdownFiles = files.filter(file => PAIRED_MARKDOWN.test(file) && hasBilingualPair(resolve(root, file), exists))

  return {
    changedFiles: files,
    packages: [...owners.values()].sort((left, right) => left.name.localeCompare(right.name)),
    projects: [...new Set(projects)].sort(),
    testTargets: [...new Set(testTargets)].sort(),
    lintFiles,
    markdownFiles,
    unownedFiles,
  }
}

/**
 * Print one plan for review without running it.
 * @param plan - Plan to print.
 */
export function printPlan(plan: VerificationPlan): void {
  console.log(`verify:changed: ${plan.changedFiles.length} changed file(s)`)
  if (plan.packages.length > 0) {
    console.log(`  packages: ${plan.packages.map(entry => entry.name).join(', ')}`)
  }
  if (plan.projects.length > 0) console.log(`  typecheck: ${plan.projects.join(', ')}`)
  if (plan.testTargets.length > 0) console.log(`  tests: ${plan.testTargets.join(', ')}`)
  if (plan.lintFiles.length > 0) console.log(`  lint: ${plan.lintFiles.length} file(s)`)
  if (plan.markdownFiles.length > 0) console.log(`  pairing: ${plan.markdownFiles.join(', ')}`)
  if (plan.unownedFiles.length > 0) console.log(`  outside workspaces: ${plan.unownedFiles.join(', ')}`)
}

/**
 * Run every step the plan lists, in order, and report each duration.
 * @param root - Repository root the steps run in.
 * @param plan - Plan produced by {@link planVerification}.
 * @param onStep - receives each finished step with its duration.
 * @returns 0 when every step passed, otherwise the first failing step's exit status.
 */
export function runPlan(root: string, plan: VerificationPlan, onStep?: (phase: DxPhase) => void): number {
  let status = 0
  const run = (label: string, command: string, args: readonly string[]): void => {
    const started = performance.now()
    console.log(`verify:changed: ${label} ...`)
    const result = spawnSync(command, [...args], { cwd: root, stdio: 'inherit' })
    const durationMs = performance.now() - started
    const seconds = (durationMs / 1000).toFixed(1)
    if (result.error !== undefined) throw result.error
    if (result.status !== 0 && status === 0) status = result.status ?? 1
    console.log(`verify:changed: ${label} ${result.status === 0 ? 'passed' : 'failed'} in ${seconds}s`)
    onStep?.({ name: label, durationMs })
  }

  if (plan.projects.length > 0) {
    const compiler = resolveCommandCompiler()
    run('typecheck', process.execPath, implementationArgs(compiler, ['-b', ...plan.projects]))
  }
  if (plan.testTargets.length > 0) {
    const [command, ...prefix] = pnpmCommand()
    run('tests', command, [...prefix, 'exec', 'vitest', 'run', '--reporter=dot', ...plan.testTargets])
  }
  if (plan.lintFiles.length > 0) {
    run('lint', process.execPath, ['--import', 'tsx/esm', 'scripts/run-oxlint.ts',
      '--config', '.oxlintrc.staged.json', '--no-error-on-unmatched-pattern', ...plan.lintFiles])
  }
  if (plan.markdownFiles.length > 0) {
    run('pairing', process.execPath, ['--import', 'tsx/esm', 'scripts/verify-translation-pairing.ts', ...plan.markdownFiles])
  }
  return status
}

function gitLines(root: string, args: readonly string[]): string[] {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) throw new Error(`verify:changed: git ${args.join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout.split('\n').map(line => line.trim()).filter(line => line !== '')
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '..')
  const options = parseVerifyChangedArguments(process.argv.slice(2))
  const plan = planVerification(root, changedFiles(root, options.base), workspacePackages(root))
  if (plan.changedFiles.length === 0) {
    console.log(`verify:changed: no working-tree changes against ${options.base}`)
  } else {
    printPlan(plan)
    if (options.planOnly) {
      process.exitCode = 0
    } else {
      const phases: DxPhase[] = []
      const startedAt = performance.now()
      const status = runPlan(root, plan, (phase) => { phases.push(phase) })
      recordSideEffect(root, {
        loop: 'verify',
        durationMs: performance.now() - startedAt,
        result: status === 0 ? 'success' : 'failure',
        exitCode: status,
        phases,
        notes: [`changed files: ${String(plan.changedFiles.length)}`],
        arguments: process.argv.slice(2),
      })
      process.exitCode = status
    }
  }
}
