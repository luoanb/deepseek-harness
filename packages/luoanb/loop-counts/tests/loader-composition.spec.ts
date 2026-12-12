/**
 * REAL-composition proof: the shipped YAML shape (session + projection
 * registry + loop-counts) boots through the vendored Loader, and a full logged
 * turn serves the ladder counts through the composed `ctx.loopCounts` service.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import type { ModuleLoaderV2 } from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { type SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import LoopCountsPlugin from '@deepseek-ai/dsh-loop-counts'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

async function loadYaml(lines: readonly string[]): Promise<Context> {
  root = await mkdtemp(join(tmpdir(), 'dsh-loop-counts-loader-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [...lines, ''].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-session-store', SessionStore],
    ['@deepseek-ai/dsh-session-data-persisted', PersistedSessionDataService],
    ['@deepseek-ai/dsh-session-projection', SessionProjectionRegistry],
    ['@deepseek-ai/dsh-loop-counts', LoopCountsPlugin],
  ])
  const internalLoader = context.loader.internal
  if (internalLoader === undefined) throw new Error('Loader internal module loader is unavailable in this runtime')
  const originalImport = internalLoader.import
  const entryImports: Pick<ModuleLoaderV2, 'version' | 'import'> = {
    version: 'v2',
    import: async (specifier: string, parent: string, attributes: Record<string, never>) => {
      const known = modules.get(specifier)
      // Anything else belongs to the test harness (for example the coverage provider).
      return known === undefined
        ? originalImport.call(internalLoader, specifier, parent, attributes)
        : known
    },
  }
  Object.assign(internalLoader, entryImports)
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  return context
}

describe('real Loader composition', () => {
  it('loads the shipped loop-counts YAML shape and serves ladder counts', async () => {
    const loaded = await loadYaml([
      "- name: '@deepseek-ai/dsh-session-store'",
      "- name: '@deepseek-ai/dsh-session-data-persisted'",
      "- name: '@deepseek-ai/dsh-session-projection'",
      "- name: '@deepseek-ai/dsh-loop-counts'",
    ])

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    const session = await createLiveSession(loaded, { id: brandString<SessionId>('composed') })
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    expect(loaded.loopCounts.stateOf(session)).toEqual({
      turnStarts: 1, productiveTurns: 1, steps: 1, toolCalls: 0, toolResults: 0, toolCallsInTurn: 0,
    })
  })
})
