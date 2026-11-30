import { clientBundle } from '../tsdown.client.ts'

const bundler = clientBundle(
  import.meta.dirname,
  ['lib/types/index.js'],
  { hostPhase: true },
)

/**
 * Inline mermaid's dynamic import into the entry chunk. The module table
 * materializes the entry and `require.async` chunks only, so a sibling chunk a
 * dynamic chunk reaches with a synchronous `require` never loads. Inlining
 * trades the lazy download for one self-contained bundle.
 */
export default (inline: Parameters<typeof bundler>[0]) => bundler(inline).map((config) => {
  if (config.name?.endsWith('/client') !== true) return config
  const outputOptions = Array.isArray(config.outputOptions)
    ? config.outputOptions[0] ?? {}
    : config.outputOptions ?? {}
  return { ...config, outputOptions: { ...outputOptions, inlineDynamicImports: true } }
})
