const encoder = new TextEncoder()

/** 256 random bits as 43 URL-safe characters. Only its hash is ever stored. */
export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace('=', '')
}

const sha256 = (text: string) => crypto.subtle.digest('SHA-256', encoder.encode(text))

/** SHA-256 in hex. */
export async function hashToken(token: string) {
  return Array.from(new Uint8Array(await sha256(token)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Constant-time comparison; hashing first gives both sides the same length. */
export async function sameSecret(given: string, expected: string) {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)])
  return crypto.subtle.timingSafeEqual(a, b)
}
