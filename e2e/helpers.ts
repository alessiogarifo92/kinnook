import { randomInt, randomUUID } from 'node:crypto'
import { expect, type BrowserContext, type Page, type TestInfo } from '@playwright/test'

/**
 * Gives this browser its own client address, so that parallel tests do not share the attempts of the rate limit.
 * Cloudflare overwrites this header in production; the local runtime passes it on.
 */
export const useOwnAddress = (context: BrowserContext) =>
  context.setExtraHTTPHeaders({ 'CF-Connecting-IP': `198.18.${randomInt(256)}.${randomInt(256)}` })

/** An address that no other test uses: an email can get only a few codes. */
export const newEmail = () => `marta.${randomUUID().slice(0, 8)}@example.com`

/** The code in the last email sent to an address, as the mailbox of the local server got it (dev/mailbox.ts). */
export async function readCode(page: Page, email: string) {
  const mail = await page.request.get(`/__mailbox?to=${email}`)
  if (!mail.ok()) throw new Error(`readCode: ${mail.status()}`)
  return /\d{3} \d{3}/.exec(await mail.text())![0]
}

/** Creates a new family through the API and signs `page` in as its first member. Call it before `page.goto`. */
export async function signIn(page: Page, { family = 'Rossi', member = 'Marta', email = newEmail() } = {}) {
  await useOwnAddress(page.context())
  // Shares its cookies with the page. The base URL comes from playwright.config.ts, which uses the same port.
  const headers = { Origin: `http://localhost:${process.env.E2E_PORT || 4173}` }
  const sent = await page.request.post('/api/codes', { headers, data: { email, purpose: 'create' } })
  if (!sent.ok()) throw new Error(`signIn: ${sent.status()} ${await sent.text()}`)
  const data = { email, code: await readCode(page, email), familyName: family, memberName: member }
  const res = await page.request.post('/api/families', { headers, data })
  if (!res.ok()) throw new Error(`signIn: ${res.status()} ${await res.text()}`)
}

// To take a screenshot in WebKit, Playwright adds an empty <style> to the page and removes it at once
// (inPagePrepareForScreenshots, `syncAnimations`). Our policy refuses it, and WebKit logs this error.
const REFUSED_STYLE =
  "Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' appears in neither the style-src directive nor the default-src directive of the Content Security Policy."
/** Pages that are taking a WebKit screenshot whose one refused style has not been logged yet. */
const awaitingRefusedStyle = new WeakSet<Page>()

/** Takes a screenshot for the manual check. */
export async function shot(page: Page, testInfo: TestInfo, name: string) {
  if (page.context().browser()?.browserType().name() === 'webkit') awaitingRefusedStyle.add(page)
  try {
    await page.screenshot({ path: `test-results/screens/${testInfo.project.name}-${name}.png` })
  } finally {
    awaitingRefusedStyle.delete(page)
  }
}

/**
 * Collects what the console and the page report as errors, Content-Security-Policy violations included. Not the 401 of
 * `GET /me`, which the browser logs on every device that is not signed in, nor the style of a WebKit screenshot.
 */
export function watchProblems(page: Page) {
  const problems: string[] = []
  page.on('console', (message) => {
    if (message.text() === REFUSED_STYLE && awaitingRefusedStyle.delete(page)) return
    const signedOut = message.location().url.endsWith('/api/me') && message.text().includes('401')
    if (message.type() === 'error' && !signedOut) problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(error.message))
  return { problems, expectNone: () => expect(problems).toEqual([]) }
}
