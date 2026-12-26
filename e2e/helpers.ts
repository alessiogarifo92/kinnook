import { randomInt } from 'node:crypto'
import { expect, type BrowserContext, type Page } from '@playwright/test'

/**
 * Gives this browser its own client address, so that parallel tests do not share the attempts of the rate limit.
 * Cloudflare overwrites this header in production; the local runtime passes it on.
 */
export const useOwnAddress = (context: BrowserContext) =>
  context.setExtraHTTPHeaders({ 'CF-Connecting-IP': `198.18.${randomInt(256)}.${randomInt(256)}` })

/** Creates a new family through the API and signs `page` in as its first member. Call it before `page.goto`. */
export async function signIn(page: Page, { family = 'Rossi', member = 'Marta' } = {}) {
  await useOwnAddress(page.context())
  // Shares its cookies with the page. The base URL comes from playwright.config.ts, which uses the same port.
  const res = await page.request.post('/api/families', {
    headers: { Origin: `http://localhost:${process.env.E2E_PORT || 4173}` },
    data: { setupSecret: process.env.SETUP_SECRET, familyName: family, memberName: member },
  })
  if (!res.ok()) throw new Error(`signIn: ${res.status()} ${await res.text()}`)
}

/**
 * Collects what the console and the page report as errors, Content-Security-Policy violations included. Not the 401 of
 * `GET /me`, which the browser logs on every device that is not signed in.
 */
export function watchProblems(page: Page) {
  const problems: string[] = []
  page.on('console', (message) => {
    const signedOut = message.location().url.endsWith('/api/me') && message.text().includes('401')
    if (message.type() === 'error' && !signedOut) problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(error.message))
  return { expectNone: () => expect(problems).toEqual([]) }
}
