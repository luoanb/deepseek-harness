/**
 * Minimal snapshot store for the rules card. The browser module graph does not
 * expose the client-store engine to this bundle, so the card owns the two
 * operations it needs behind the same `SnapshotStore` contract.
 *
 * @module @deepseek-ai/dsh-client-ui-settings-loop-rules/store
 */

import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'

/**
 * Create a writable snapshot store over plain state.
 * @param initial - first snapshot.
 * @returns a store whose `update` mutates a shallow draft and publishes it.
 */
export function createLocalStore<T extends object>(initial: T): SnapshotStore<T> {
  let state = initial
  const listeners = new Set<() => void>()
  const publish = (): void => {
    for (const listener of [...listeners]) listener()
  }
  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    update: (mutate) => {
      const draft = { ...state }
      mutate(draft)
      state = draft
      publish()
    },
    set: (next) => {
      state = next
      publish()
    },
  }
}
