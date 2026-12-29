import jsQR from 'jsqr'
import { describe, expect, it } from 'vitest'
import { QUIET_ZONE, qrPath } from './qr.ts'

/** Paints the path as the page does, dark on white with the quiet zone, and reads it like a camera. */
function read({ size, d }: ReturnType<typeof qrPath>) {
  const scale = 4
  const side = (size + 2 * QUIET_ZONE) * scale
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255)
  for (const [, x, y, width] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let row = 0; row < scale; row++) {
      for (let col = 0; col < Number(width) * scale; col++) {
        const at = (((Number(y) + QUIET_ZONE) * scale + row) * side + (Number(x) + QUIET_ZONE) * scale + col) * 4
        pixels.fill(28, at, at + 3)
      }
    }
  }
  return jsQR(pixels, side, side, { inversionAttempts: 'dontInvert' })?.data
}

describe('QR code', () => {
  it.each(['http://localhost:5173/', 'https://kinnook.example.workers.dev/', `https://example.com/${'a'.repeat(300)}`])(
    '%s is read back',
    (link) => expect(read(qrPath(link))).toBe(link),
  )

  it('has the three corner squares and nothing outside its side', () => {
    const { size, d } = qrPath('https://example.com/')
    expect(d).toContain('M0 0h7v1h-7z')
    expect(d).toContain(`M${size - 7} 0h7v1h-7z`)
    expect(d).toContain(`M0 ${size - 1}h7v1h-7z`)
    for (const [, x, y, width] of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
      expect(Number(x) + Number(width)).toBeLessThanOrEqual(size)
      expect(Number(y)).toBeLessThan(size)
    }
  })

  it('refuses what no QR code can hold', () => {
    expect(() => qrPath('a'.repeat(3000))).toThrow()
  })
})
