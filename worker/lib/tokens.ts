const encoder = new TextEncoder()

/** 256 random bits as 43 URL-safe characters. Only its hash is ever stored. */
export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace('=', '')
}

const toHex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('')

const sha256 = (text: string) => crypto.subtle.digest('SHA-256', encoder.encode(text))

/** SHA-256 in hex. */
export async function hashToken(token: string) {
  return toHex(await sha256(token))
}

/** HMAC-SHA-256 in hex, for values that are easy to guess and so not safe behind a bare hash. */
export async function keyedHash(secret: string, text: string) {
  const algorithm = { name: 'HMAC', hash: 'SHA-256' }
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), algorithm, false, ['sign'])
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)))
}

/** Constant-time comparison; hashing first gives both sides the same length. */
export async function sameSecret(given: string, expected: string) {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)])
  return crypto.subtle.timingSafeEqual(a, b)
}
