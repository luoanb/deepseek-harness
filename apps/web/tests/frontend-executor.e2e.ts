/**
 * Live `app_render` path through the assembled Web client: the model asks for a
 * mermaid diagram, the page renders it, and the committed PNG appears in the
 * conversation. The replay suites cannot exercise this route because the
 * renderer is browser-native and the request is answered by the live page.
 */
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold } from './scaffold.ts'
import { connectFreshWorkspace, writeComposerDraft } from './support.ts'

const SOURCE = 'graph TD; A[Open page]-->B[Render diagram]; B-->C[Show image]'

it.skipIf(process.env.DEEPSEEK_API_KEY === undefined)('renders a mermaid diagram on the connected page', async () => {
  const scaffold = await launchWebScaffold()
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US' })
  const page = await context.newPage()
  const pageErrors: string[] = []
  page.on('pageerror', (error) => { pageErrors.push(error.message) })
  await page.goto(scaffold.authenticatedUrl)
  await connectFreshWorkspace(page, scaffold.workspaceCwd)
  const composer = page.getByRole('textbox').first()
  await writeComposerDraft(page, composer, `Call app_render once with this mermaid source and nothing else: ${SOURCE}`)
  await composer.press('Enter')
  const image = page.getByRole('img').filter({ hasNot: page.locator('[alt=""]') }).last()
  await image.waitFor({ state: 'visible', timeout: 180_000 })
  const source = await image.getAttribute('src')
  expect(source).toMatch(/attachment/u)
  expect(pageErrors).toEqual([])
})
