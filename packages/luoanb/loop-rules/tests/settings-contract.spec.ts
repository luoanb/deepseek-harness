/**
 * The host contract Settings depends on: the plugin's Config must expose
 * exactly one volatile field, named `rules`, whose form the Settings service
 * can render. A missing or renamed volatile field removes the namespace from
 * the Plugins page with no other symptom, so this test pins it directly.
 */

import { describe, expect, it } from 'vitest'
import { Config } from '../src/rules.ts'
import { volatileForm } from '../../../settings/settings/src/schema.ts'

describe('settings contract', () => {
  it('exposes exactly one volatile field named rules', () => {
    const form = volatileForm(Config)
    expect(form).toBeDefined()
    expect(Object.keys((form as { dict?: object }).dict ?? {})).toEqual(['rules'])
  })
})
