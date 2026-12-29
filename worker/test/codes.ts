import { env } from 'cloudflare:workers'
import { vi } from 'vitest'
import { sendMail } from '../mail.ts'
import { call } from './families.ts'

// For the test files that replace `sendMail` with vi.mock('../mail.ts'). The Worker is already loaded, with the real one,
// when a test file starts: `vi.resetModules()` loads it again.

/** The last code sent to an address. */
export function codeSentTo(email: string) {
  const mail = vi.mocked(sendMail).mock.calls.findLast(([, mail]) => mail.to === email)![1]
  return /\d{3} \d{3}/.exec(mail.text)![0]
}

/** Asks for a code like the app does and returns it. */
export async function askCode(email: string, purpose: 'create' | 'recover') {
  const res = await call('/codes', { method: 'POST', body: { email, purpose } })
  if (res.status !== 204) throw new Error(`askCode: ${res.status} ${await res.text()}`)
  return codeSentTo(email)
}

/** Moves the end of the codes of a test back, as if their ten minutes had passed. */
export const expireCodes = () => env.DB.prepare("UPDATE email_codes SET expires_at = '2026-01-01T00:00:00.000Z'").run()

/** Another code: the same but for its last digit. */
export const wrong = (code: string) => code.slice(0, -1) + ((Number(code.at(-1)) + 1) % 10)
