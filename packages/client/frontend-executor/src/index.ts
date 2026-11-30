/**
 * Host half of the frontend-executor channel: the model-facing `app_render`
 * tool. It validates one mermaid source, dispatches the Agent-scoped
 * `frontend-executor/request` waterfall to the owning page, enforces the
 * request deadline, validates the returned PNG, commits it to the attachment
 * store, and copies it under `.dsh/figures/` in the Session workspace so a
 * reply can show the diagram by path. Rendering itself belongs to the page.
 * @module @deepseek-ai/dsh-client-frontend-executor
 */

import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { AttachmentStore, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AttachmentId } from '@deepseek-ai/dsh-attachment'
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { scopeTarget } from '@deepseek-ai/dsh-scope'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolExecution } from '@deepseek-ai/dsh-tools'
import {
  DEFAULT_SCALE, MERMAID_THEMES, MAX_EDGE_PX, MAX_SCALE, REQUEST_TIMEOUT_MS, isRenderErrorCode,
} from './constants.ts'
import type { MermaidTheme, RenderOutcome, RenderRequest } from './types.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'frontend-executor'

/** The tool registry is the only Host service this plugin reads. */
export const inject = ['tools']

/** Stable failure surface for this capability. */
export class FrontendExecutorError extends HarnessError {
  constructor(message: string, code: string, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'FrontendExecutorError'
  }
}

/** Structured image outcome declared by the tool output schema. */
export interface RenderToolValue {
  /** Persisted PNG reference shown in the conversation. */
  image: {
    attachmentId: string
    mediaType: 'image/png'
    bytes: number
    width: number
    height: number
    name: string
  }
  /** Workspace-relative path of the copy written beside the Session, absent when nothing was written. */
  path?: string
  /** Scale multiplier actually applied. */
  scale: number
}

const IMAGE_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: true,
  properties: {
    attachmentId: { type: 'string', required: true },
    mediaType: { type: 'string', required: true, const: 'image/png' },
    bytes: { type: 'integer', required: true },
    width: { type: 'integer', required: true },
    height: { type: 'integer', required: true },
    name: { type: 'string', required: true },
  },
} as const

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const

/**
 * Read the pixel dimensions declared by a PNG IHDR chunk.
 * @param data - decoded PNG bytes.
 * @returns the declared dimensions, or undefined when the bytes are not a PNG.
 */
export function readPngDimensions(data: Uint8Array): { width: number; height: number } | undefined {
  if (data.byteLength < 24) return undefined
  for (const [offset, byte] of PNG_SIGNATURE.entries()) {
    if (data[offset] !== byte) return undefined
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  if (width === 0 || height === 0) return undefined
  return { width, height }
}

/**
 * Decode the page's base64 payload.
 * @param png - base64 text returned by a page.
 * @returns decoded bytes.
 * @throws {FrontendExecutorError} `raster-failed` when the text is not base64.
 */
function decodePng(png: string): Uint8Array {
  if (png.length === 0 || png.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(png)) {
    throw new FrontendExecutorError('the DSH page returned an unreadable image payload', 'raster-failed')
  }
  return new Uint8Array(Buffer.from(png, 'base64'))
}

/**
 * Map one attachment-store refusal to this capability's vocabulary.
 * @param error - the rejection from `saveImage`.
 * @param attachments - store whose limits the message names.
 * @returns the error to throw.
 */
function saveFailure(error: unknown, attachments: AttachmentStore): FrontendExecutorError {
  const limits = attachments.imageLimits
  const reason = error instanceof Error ? error.message : String(error)
  return new FrontendExecutorError(
    `the rendered image could not be stored (edge ${String(limits.maxImageDimension)}px, ${String(limits.maxImageBytes)} bytes): ${reason}`,
    'artifact-too-large',
    error instanceof Error ? { cause: error } : undefined,
  )
}

/**
 * Wait for one page outcome under the request deadline and the caller's
 * cancellation lifetime.
 * @param ctx - plugin context owning the waterfall dispatch.
 * @param agent - the calling Agent; scopes the waterfall and addresses the owner page.
 * @param request - request payload carrying the Agent, program and limits.
 * @param signal - caller cancellation lifetime.
 * @returns the page outcome, or undefined when no page answered.
 */
async function requestRender(
  ctx: Context,
  agent: Agent,
  request: RenderRequest,
  signal: AbortSignal,
): Promise<RenderOutcome | undefined> {
  if (signal.aborted) {
    throw new FrontendExecutorError('the turn was interrupted before the page answered', 'frontend-cancelled')
  }
  const deadline = new AbortController()
  const timer = setTimeout(() => {
    deadline.abort(new FrontendExecutorError(
      `the DSH page did not answer within ${String(REQUEST_TIMEOUT_MS / 1000)} seconds`,
      'frontend-timeout',
    ))
  }, REQUEST_TIMEOUT_MS)
  const lifetime = AbortSignal.any([signal, deadline.signal])
  const aborted = new Promise<never>((_, reject) => {
    lifetime.addEventListener('abort', () => {
      reject(lifetime.reason instanceof FrontendExecutorError
        ? lifetime.reason
        : new FrontendExecutorError('the turn was interrupted before the page answered', 'frontend-cancelled'))
    }, { once: true })
  })
  try {
    return await Promise.race([
      ctx.waterfall(
        scopeTarget(agent, agent),
        'frontend-executor/request',
        request,
        () => Promise.resolve(undefined),
      ),
      aborted,
    ])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Validate one page outcome into a durable image reference.
 * @param attachments - store that commits the bytes.
 * @param outcome - page outcome or undefined when no page answered.
 * @returns the persisted image, the bytes to copy beside the Session, and the reference it describes.
 */
async function commitOutcome(
  attachments: AttachmentStore,
  outcome: RenderOutcome | undefined,
): Promise<{ image: RenderToolValue['image']; data: Uint8Array }> {
  if (outcome === undefined) {
    throw new FrontendExecutorError(
      'no DSH page is connected; open this session in the Web or desktop app and try again',
      'frontend-unavailable',
    )
  }
  if (outcome.kind === 'failed') {
    const code = isRenderErrorCode(outcome.code) ? outcome.code : 'raster-failed'
    throw new FrontendExecutorError(outcome.message, code)
  }
  const data = decodePng(outcome.png)
  const size = readPngDimensions(data)
  if (size === undefined) {
    throw new FrontendExecutorError('the DSH page returned bytes that are not a valid PNG', 'raster-failed')
  }
  if (size.width > MAX_EDGE_PX || size.height > MAX_EDGE_PX) {
    throw new FrontendExecutorError(
      `the rendered image is ${String(size.width)}x${String(size.height)} px, beyond the ${String(MAX_EDGE_PX)}px edge limit; reduce the scale`,
      'artifact-too-large',
    )
  }
  let ref: ImageAttachmentRef
  try {
    ref = await attachments.saveImage({ data, mediaType: 'image/png', name: `mermaid-${randomUUID()}.png` })
  } catch (error: unknown) {
    throw saveFailure(error, attachments)
  }
  return {
    image: {
      attachmentId: ref.attachmentId,
      mediaType: 'image/png',
      bytes: ref.bytes,
      width: ref.width,
      height: ref.height,
      name: ref.name ?? 'mermaid.png',
    },
    data,
  }
}

/**
 * Copy one rendered PNG beside the Session workspace so replies can reference it by path.
 * The browser half only returns bytes; the Attachment store is not addressable from a
 * Markdown image, so a workspace copy is what makes the diagram visible in the transcript.
 * @param cwd - the Session's canonical working directory.
 * @param data - PNG bytes already committed to the Attachment store.
 * @returns the workspace-relative POSIX path of the written file.
 * @throws when the directory cannot be created or the file cannot be written.
 */
export async function saveFigure(cwd: string, data: Uint8Array): Promise<string> {
  const directory = join(cwd, '.dsh', 'figures')
  await mkdir(directory, { recursive: true })
  const file = join(directory, `mermaid-${randomUUID()}.png`)
  await writeFile(file, data)
  return relative(cwd, file).split(sep).join('/')
}

/**
 * Copy the PNG beside the Session without failing the render when the workspace
 * refuses the write: the image is already committed to the Attachment store.
 * @param cwd - the Session's canonical working directory.
 * @param data - PNG bytes.
 * @returns the relative path, or undefined when the copy failed.
 */
async function saveFigureQuietly(cwd: string, data: Uint8Array): Promise<string | undefined> {
  try {
    return await saveFigure(cwd, data)
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error)
    console.warn(`app_render: could not copy the diagram beside the session workspace: ${reason}`)
    return undefined
  }
}

/**
 * Project one render into its model-facing envelope and image block.
 * @param value - the committed render outcome.
 * @returns the content blocks that carry the diagram into the conversation.
 */
export function renderResult(value: RenderToolValue): ContentBlock[] {
  const { image } = value
  const summary = [`${String(image.width)}x${String(image.height)} px, scale ${String(value.scale)}x`]
  if (value.path !== undefined) summary.push(`saved: ${value.path}`)
  return [
    {
      type: 'text',
      text: `<mermaid-diagram>\n${summary.join('\n')}\n</mermaid-diagram>`,
    },
    {
      type: 'image',
      attachment: {
        attachmentId: brandString<AttachmentId>(image.attachmentId),
        mediaType: 'image/png',
        bytes: image.bytes,
        width: image.width,
        height: image.height,
        name: image.name,
      },
    },
  ]
}

/**
 * Validate and normalize the tool's render arguments.
 * @param args - raw tool arguments.
 * @returns normalized source, theme, scale and optional background.
 * @throws {ToolArgsError} when one field violates its documented bounds.
 */
export function parseArguments(args: {
  mermaid: string
  theme?: string
  scale?: number
  background?: string
}): { source: string; theme: MermaidTheme; scale: number; background?: string } {
  const problems: string[] = []
  const source = args.mermaid.trim()
  if (source.length === 0) problems.push('mermaid must be a non-empty diagram source')
  const theme = args.theme ?? 'default'
  if (!(MERMAID_THEMES as readonly string[]).includes(theme)) {
    problems.push(`theme must be one of ${MERMAID_THEMES.join(', ')}`)
  }
  const scale = args.scale ?? DEFAULT_SCALE
  if (!Number.isInteger(scale) || scale < 1 || scale > MAX_SCALE) {
    problems.push(`scale must be an integer from 1 to ${String(MAX_SCALE)}`)
  }
  const background = args.background
  if (background !== undefined && !/^#[0-9a-fA-F]{6}$/u.test(background)) {
    problems.push('background must be a #RRGGBB color')
  }
  if (problems.length > 0) throw new ToolArgsError(problems)
  return {
    source,
    theme: theme as MermaidTheme,
    scale,
    ...background === undefined ? {} : { background },
  }
}

/** Register `app_render` into the given context. */
export function apply(ctx: Context): void {
  ctx.inject(['attachments'], (scope) => {
    scope.tools.register(defineTool({
      name: 'app_render',
      description: 'Render a Mermaid diagram in the user\'s own DSH page and show the result as an image in this conversation. '
        + 'Use it whenever a flowchart, sequence, class, state, ER, gantt or pie chart explains the answer better than prose. '
        + 'The diagram renders with the fonts and layout of the user\'s browser.',
      parameters: {
        mermaid: { type: 'string', required: true, description: 'Mermaid diagram source, without a surrounding code fence.' },
        theme: {
          type: 'string',
          enum: MERMAID_THEMES,
          description: 'Diagram theme. Defaults to default.',
        },
        scale: {
          type: 'integer',
          description: `Output pixel multiplier from 1 to ${String(MAX_SCALE)}. Defaults to ${String(DEFAULT_SCALE)}.`,
        },
        background: { type: 'string', description: 'Optional #RRGGBB background composited under the diagram.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            image: IMAGE_VALUE_SCHEMA,
            path: { type: 'string' },
            scale: { type: 'integer', required: true },
          },
        },
        render: (_args, value) => renderResult(value),
        presentationMeta: (_args, value) => ({ width: value.image.width, height: value.image.height, scale: value.scale }),
      },
      isConcurrencySafe: () => true,
      async execute(args, exec: ToolExecution): Promise<RenderToolValue> {
        const parsed = parseArguments(args)
        const attachments = ctx.get('attachments')
        if (attachments === undefined) {
          throw new ToolContextUnavailableError('app_render needs an attachment store to keep the image')
        }
        const agent = exec.agent
        if (agent === undefined) {
          throw new ToolContextUnavailableError('app_render needs the calling Agent to find its page')
        }
        const request: RenderRequest = {
          agent,
          signal: exec.signal,
          requestId: randomUUID(),
          program: { kind: 'mermaid', source: parsed.source, theme: parsed.theme },
          scale: parsed.scale,
          ...parsed.background === undefined ? {} : { background: parsed.background },
        }
        const outcome = await requestRender(ctx, agent, request, exec.signal)
        const { image, data } = await commitOutcome(attachments, outcome)
        const cwd = agent.session.header.cwd
        const path = cwd === undefined ? undefined : await saveFigureQuietly(cwd, data)
        return { image, scale: parsed.scale, ...path === undefined ? {} : { path } }
      },
      presentCall(): GenericCallView {
        return {
          card: 'generic',
          title: 'Render mermaid diagram',
          kind: 'read',
        }
      },
    }))
  })
}
