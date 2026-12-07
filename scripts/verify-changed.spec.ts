import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ownerOf,
  parseVerifyChangedArguments,
  planVerification,
  type ChangedPackage,
} from './verify-changed.ts'

const root = resolve('/repo')

function workspace(name: string, ...segments: string[]): ChangedPackage {
  return { name, directory: join(root, ...segments) }
}

const packages: ChangedPackage[] = [
  workspace('@deepseek-ai/dsh-core', 'packages', 'core', 'core'),
  workspace('@deepseek-ai/dsh-session-data', 'packages', 'session', 'session-data'),
  workspace('@deepseek-ai/dsh-vendor', 'vendor', 'cordis'),
]

function existing(paths: readonly string[]): (path: string) => boolean {
  const present = new Set(paths.map(path => resolve(root, path)))
  return path => present.has(path)
}

describe('parseVerifyChangedArguments', () => {
  it('defaults to the working tree against HEAD', () => {
    expect(parseVerifyChangedArguments([])).toEqual({ base: 'HEAD', planOnly: false })
  })

  it('accepts a comparison base and plan-only mode', () => {
    expect(parseVerifyChangedArguments(['--base', 'origin/master', '--plan']))
      .toEqual({ base: 'origin/master', planOnly: true })
  })

  it('rejects unknown options', () => {
    expect(() => parseVerifyChangedArguments(['--bogus'])).toThrow()
  })
})

describe('ownerOf', () => {
  it('finds the owning workspace of a source file', () => {
    expect(ownerOf(join(root, 'packages', 'session', 'session-data', 'src', 'index.ts'), packages)?.name)
      .toBe('@deepseek-ai/dsh-session-data')
  })

  it('returns undefined for repository-level files', () => {
    expect(ownerOf(join(root, 'scripts', 'build.ts'), packages)).toBeUndefined()
  })

  it('does not match a sibling whose name merely shares the prefix', () => {
    expect(ownerOf(join(root, 'packages', 'session', 'session-data-extra', 'src', 'index.ts'), packages))
      .toBeUndefined()
  })
})

describe('planVerification', () => {
  it('scopes a package edit to its project, tests directory, and lint files', () => {
    const plan = planVerification(
      root,
      ['packages/session/session-data/src/index.ts', 'packages/session/session-data/tests/fold.spec.ts'],
      packages,
      existing(['packages/session/session-data/tsconfig.json', 'packages/session/session-data/tests']),
    )
    expect(plan.packages.map(entry => entry.name)).toEqual(['@deepseek-ai/dsh-session-data'])
    expect(plan.projects).toEqual([join('packages', 'session', 'session-data', 'tsconfig.json')])
    expect(plan.testTargets).toEqual([join('packages', 'session', 'session-data', 'tests')])
    expect(plan.lintFiles).toHaveLength(2)
    expect(plan.unownedFiles).toEqual([])
  })

  it('adds a changed spec that no package tests directory covers', () => {
    const plan = planVerification(
      root,
      ['scripts/verify-changed.spec.ts'],
      packages,
      existing(['tsconfig.host.json', 'tsconfig.client.json', 'scripts/verify-changed.spec.ts']),
    )
    expect(plan.testTargets).toEqual(['scripts/verify-changed.spec.ts'])
    expect(plan.unownedFiles).toEqual(['scripts/verify-changed.spec.ts'])
  })

  it('falls back to both aggregates for repository-level TypeScript', () => {
    const plan = planVerification(root, ['scripts/build.ts'], packages, existing(['tsconfig.host.json', 'tsconfig.client.json']))
    expect(plan.projects).toEqual(['tsconfig.client.json', 'tsconfig.host.json'])
  })

  it('keeps client and host projects when a package declares both faces', () => {
    const plan = planVerification(
      root,
      ['packages/core/core/src/index.ts'],
      packages,
      existing(['packages/core/core/tsconfig.host.json', 'packages/core/core/tsconfig.client.json']),
    )
    expect(plan.projects).toEqual([
      join('packages', 'core', 'core', 'tsconfig.client.json'),
      join('packages', 'core', 'core', 'tsconfig.host.json'),
    ])
  })

  it('excludes vendored sources from lint while keeping their package', () => {
    const plan = planVerification(
      root,
      ['vendor/cordis/src/index.ts'],
      packages,
      existing(['vendor/cordis/tsconfig.json']),
    )
    expect(plan.packages.map(entry => entry.name)).toEqual(['@deepseek-ai/dsh-vendor'])
    expect(plan.lintFiles).toEqual([])
  })

  it('routes changed paired Markdown to the pairing check', () => {
    const plan = planVerification(root, ['docs/development.md'], packages, existing(['docs/development.zh.md']))
    expect(plan.markdownFiles).toEqual(['docs/development.md'])
  })

  it('leaves unpaired Markdown to the documentation aggregate', () => {
    const plan = planVerification(root, ['AGENTS.md'], packages, existing([]))
    expect(plan.markdownFiles).toEqual([])
  })

  it('plans nothing for an empty diff', () => {
    const plan = planVerification(root, [], packages, existing([]))
    expect(plan).toMatchObject({ changedFiles: [], packages: [], projects: [], testTargets: [], lintFiles: [], markdownFiles: [] })
  })
})
