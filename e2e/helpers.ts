import { randomInt } from 'node:crypto'
import type { BrowserContext, Page } from '@playwright/test'

/**
 * Gives this browser its own client address, so that parallel tests do not share the attempts of the rate limit.
 * Cloudflare overwrites this header in production; the local runtime passes it on.
 */
export const useOwnAddress = (context: BrowserContext) =>
  context.setExtraHTTPHeaders({ 'CF-Connecting-IP': `198.18.${randomInt(256)}.${randomInt(256)}` })

/** Creates a new family through the API and signs `page` in as its first member. Call it before `page.goto`. */
export async function signIn(page: Page, { family = 'Rossi', member = 'Marta' } = {}) {
  await useOwnAddress(page.context())
  // Shares its cookies with the page. The base URL comes from playwright.config.ts.
  const res = await page.request.post('/api/families', {
    headers: { Origin: 'http://localhost:4173' },
    data: { setupSecret: process.env.SETUP_SECRET, familyName: family, memberName: member },
  })
  if (!res.ok()) throw new Error(`signIn: ${res.status()} ${await res.text()}`)
}
