/**
 * REAL-composition proof: the shipped YAML shape (session + projection
 * registry + loop-counts + loop-rules) boots through the vendored Loader, and
 * the composed pre-step chain injects a configured fragment.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import AgentRegistry, { agentEvents, type Agent } from '@deepseek-ai/dsh-agent'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import LoopCountsPlugin from '@deepseek-ai/dsh-loop-counts'
import * as LoopRulesPlugin from '@deepseek-ai/dsh-loop-rules'
import {
  createLiveSession,
  unsupportedInbox,
  unsupportedModel,
} from '@deepseek-ai/dsh-agent-loop-testkit'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

async function loadYaml(lines: readonly string[]): Promise<Context> {
  root = await mkdtemp(join(tmpdir(), 'dsh-loop-rules-loader-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [...lines, ''].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-agent', AgentRegistry],
    ['@deepseek-ai/dsh-session-store', SessionStore],
    ['@deepseek-ai/dsh-session-data-persisted', PersistedSessionDataService],
    ['@deepseek-ai/dsh-session-projection', SessionProjectionRegistry],
    ['@deepseek-ai/dsh-loop-counts', LoopCountsPlugin],
    ['@deepseek-ai/dsh-loop-rules', LoopRulesPlugin],
  ])
  const internalLoader = context.loader.internal
  if (internalLoader === undefined) throw new Error('Loader internal module loader is unavailable in this runtime')
  const originalImport = internalLoader.import
  Object.assign(internalLoader, {
    version: 'v2' as const,
    import: async (specifier: string, parent: string, attributes: Record<string, never>) => {
      const known = modules.get(specifier)
      // Anything else belongs to the test harness (for example the coverage provider).
      return known === undefined
        ? originalImport.call(internalLoader, specifier, parent, attributes)
        : known
    },
  })
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  return context
}

describe('real Loader composition', () => {
  it('loads loop-rules beside loop-counts and injects through the composed chain', async () => {
    const loaded = await loadYaml([
      "- name: '@deepseek-ai/dsh-session-store'",
      "- name: '@deepseek-ai/dsh-session-data-persisted'",
      "- name: '@deepseek-ai/dsh-session-projection'",
      "- name: '@deepseek-ai/dsh-agent'",
      "- name: '@deepseek-ai/dsh-loop-counts'",
      "- name: '@deepseek-ai/dsh-loop-rules'",
      '  config:',
      '    rules:',
      '      - id: loaded',
      '        when:',
      '          - field: step',
      '            op: eq',
      '            value: 1',
      '        text: FROM YAML',
    ])

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    const session = await createLiveSession(loaded, { id: brandString<SessionId>('composed') })
    const agent: Agent = {
      id: session.id,
      options: {},
      session,
      model: unsupportedModel(),
      inbox: unsupportedInbox(),
      status: 'running',
      ctx: loaded,
      send: () => {},
      followup: () => {},
      steer: () => {},
      inject: () => { throw new Error('loop-rules must append to the open step') },
      cancel: () => {},
      runMaintenance: task => task(new AbortController().signal),
      whenIdle: () => Promise.resolve(),
    }
    const proposed = createUserMessage({ content: [], source: { kind: 'user' } })
    const decision = await agentEvents(loaded, agent).waterfall(
      'agent/pre-step',
      { modelSelection: { provider: 'mock', model: 'mock' }, messages: [proposed], turn: 1, step: 1, signal: new AbortController().signal },
      () => Promise.resolve({ kind: 'enter' as const, messages: [proposed] }),
    )
    expect(decision.kind === 'enter' ? decision.messages.at(-1)?.source : undefined)
      .toMatchObject({ kind: 'loop-rules' })
    expect(decision.kind === 'enter' ? decision.messages.at(-1)?.content : undefined)
      .toEqual([{ type: 'text', text: 'FROM YAML' }])
  })
})
