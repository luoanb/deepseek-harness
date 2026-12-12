/**
 * The loop-rules Plugins page, browser half: a card over the `loop-rules`
 * namespace the rule plugin registers. It appears when the Host serves that
 * namespace, so a deployment without the rule plugin shows no trace of it.
 */

// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the ctx.configForms Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: ctx.slots and the Plugins page's SlotMap merge.
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: the ctx.slots service declaration.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { LoopRulesCard } from './LoopRulesCard.tsx'
import { LOOP_RULES_NS, LoopRulesCardController } from './controller.ts'
import { de, en, es, fr, ja, pt, ru, zh, type LoopRulesLocaleKey } from './locales.ts'

export type { LoopRulesCardProps } from './LoopRulesCard.tsx'
export type { LoopRulesCardFace, LoopRulesState } from './controller.ts'
export type { LoopRulesLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Loop-rules card copy. */
    'settings.loopRules': LoopRulesLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'settings.loopRules'

/** Required services. */
export const inject = ['slots', 'locale', 'configForms', 'remote', 'remote.settings']

/**
 * Mount the card while the Host serves its namespace.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-settings-loop-rules: dictionaries')
  const t = ctx.locale.bind(NS)
  const card = new LoopRulesCardController(ctx)
  ctx.effect(() => () => { card.dispose() }, 'ui-settings-loop-rules: controller lifetime')
  ctx.effect(() => ctx.configForms.whileServed([LOOP_RULES_NS], () => {
    void card.load()
    return ctx.slots.inject('plugins.item', () => ctx.slots.register({
      name: 'plugins.item', id: 'loop-rules', order: 40, label: () => t('title'), locale: NS, inject: () => card.inject(),
    }, LoopRulesCard))
  }), 'ui-settings-loop-rules: page')
}
