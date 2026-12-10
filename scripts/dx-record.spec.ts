import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  appendRecord,
  buildRecord,
  cacheState,
  collectContext,
  dxRecordingEnabled,
  historyPath,
  recordSideEffect,
  redactNote,
  redactNotes,
} from './dx-record.ts'
import type { DxContext, DxRecord, DxRecordInput } from './dx-record.ts'

const context: DxContext = {
  change: { id: 'change-abc123', revision: 'abc123', dirty: false, files: 0 },
  cache: 'present',
  host: 'host',
  platform: 'linux',
  runtime: 'v24.22.3',
  compiler: 'unset',
}

const input: DxRecordInput = {
  loop: 'verify',
  durationMs: 2_800.4,
  result: 'success',
  exitCode: 0,
  phases: [{ name: 'typecheck', durationMs: 1_200.6 }],
  notes: [],
  arguments: [],
}

describe('redactNote', () => {
  it('masks credential query values', () => {
    expect(redactNote('url: http://127.0.0.1:1/?token=secret&next=1')).toBe('url: http://127.0.0.1:1/?token=[redacted]&next=1')
    expect(redactNote('a note without credentials')).toBe('a note without credentials')
  })

  it('redacts every note in order', () => {
    expect(redactNotes(['?key=a', 'plain'])).toEqual(['?key=[redacted]', 'plain'])
  })
})

describe('cacheState', () => {
  it('reports absent until every build-info file exists', () => {
    const root = mkdtempSync(join(tmpdir(), 'dx-cache-'))
    try {
      expect(cacheState(root)).toBe('absent')
      writeFileSync(join(root, 'tsconfig.host.tsbuildinfo'), '')
      expect(cacheState(root)).toBe('absent')
      writeFileSync(join(root, 'tsconfig.client.tsbuildinfo'), '')
      expect(cacheState(root)).toBe('present')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('buildRecord', () => {
  it('rounds durations and keeps stage order', () => {
    const record = buildRecord({
      ...input,
      phases: [{ name: 'typecheck', durationMs: 1_200.6 }, { name: 'tests', durationMs: 900.2 }],
      notes: ['?token=leak'],
    }, context, new Date('2026-12-10T00:00:00.000Z'))
    expect(record.schemaVersion).toBe(1)
    expect(record.durationMs).toBe(2_800)
    expect(record.phases).toEqual([
      { name: 'typecheck', durationMs: 1_201 },
      { name: 'tests', durationMs: 900 },
    ])
    expect(record.notes).toEqual(['?token=[redacted]'])
    expect(record.attributes['cicd.pipeline.name']).toBe('verify')
    expect(record.attributes['dsh.cache.state']).toBe('present')
    expect(record.change).toEqual(context.change)
    expect(record.recordedAt).toBe('2026-12-10T00:00:00.000Z')
  })
})

describe('historyPath', () => {
  it('splits history by month', () => {
    expect(historyPath('/repo', new Date('2026-12-10T00:00:00.000Z'))).toBe('/repo/.dsh-report/dx/runs-2026-12.jsonl')
  })
})

describe('appendRecord', () => {
  it('appends each record without rewriting earlier lines', () => {
    const root = mkdtempSync(join(tmpdir(), 'dx-append-'))
    try {
      const first: DxRecord = buildRecord(input, context, new Date('2026-12-10T00:00:00.000Z'))
      const second: DxRecord = buildRecord({ ...input, durationMs: 1_000 }, context, new Date('2026-12-10T01:00:00.000Z'))
      const path = appendRecord(root, first)
      appendRecord(root, second)
      const lines = readFileSync(path, 'utf8').trimEnd().split('\n')
      expect(lines).toHaveLength(2)
      expect(JSON.parse(lines[0] ?? '')).toMatchObject({ runId: first.runId, durationMs: 2_800 })
      expect(JSON.parse(lines[1] ?? '')).toMatchObject({ runId: second.runId, durationMs: 1_000 })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('collectContext', () => {
  it('reads the revision and the working-tree change count', () => {
    const root = mkdtempSync(join(tmpdir(), 'dx-git-'))
    try {
      git(root, ['init', '--quiet'])
      writeFileSync(join(root, 'a.txt'), 'a')
      git(root, ['add', '.'])
      git(root, ['-c', 'user.email=test@example.com', '-c', 'user.name=test', 'commit', '--quiet', '-m', 'first'])
      const clean = collectContext(root)
      expect(clean.change.revision).toMatch(/^[0-9a-f]{40}$/)
      expect(clean.change.dirty).toBe(false)
      expect(clean.change.files).toBe(0)
      expect(collectContext(root).change.id).toBe(clean.change.id)
      writeFileSync(join(root, 'b.txt'), 'b')
      const dirty = collectContext(root)
      expect(dirty.change.dirty).toBe(true)
      expect(dirty.change.files).toBe(1)
      expect(dirty.change.id).not.toBe(clean.change.id)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

/**
 * Run git in a test checkout.
 * @param root - checkout root.
 * @param args - git arguments.
 * @returns the command's standard output.
 * @throws when git exits non-zero.
 */
function git(root: string, args: readonly string[]): string {
  const result = spawnSync('git', [...args], { cwd: root, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout
}

describe('dxRecordingEnabled', () => {
  it('is on unless the switch is 0', () => {
    expect(dxRecordingEnabled({})).toBe(true)
    expect(dxRecordingEnabled({ DSH_DX_RECORD: '1' })).toBe(true)
    expect(dxRecordingEnabled({ DSH_DX_RECORD: '0' })).toBe(false)
  })
})

describe('recordSideEffect', () => {
  it('appends one record when enabled', () => {
    const root = mkdtempSync(join(tmpdir(), 'dx-side-'))
    try {
      git(root, ['init', '--quiet'])
      writeFileSync(join(root, 'a.txt'), 'a')
      git(root, ['add', '.'])
      git(root, ['-c', 'user.email=test@example.com', '-c', 'user.name=test', 'commit', '--quiet', '-m', 'first'])
      const now = new Date('2026-12-10T00:00:00.000Z')
      recordSideEffect(root, input, now, {})
      const lines = readFileSync(historyPath(root, now), 'utf8').trimEnd().split('\n')
      expect(lines).toHaveLength(1)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('writes nothing when disabled', () => {
    const root = mkdtempSync(join(tmpdir(), 'dx-off-'))
    try {
      recordSideEffect(root, input, new Date('2026-12-10T00:00:00.000Z'), { DSH_DX_RECORD: '0' })
      expect(existsSync(join(root, '.dsh-report'))).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
