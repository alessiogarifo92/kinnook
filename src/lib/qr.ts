import qrcode from 'qrcode-generator'

/** The light border a reader needs around the code, in modules (ISO/IEC 18004). */
export const QUIET_ZONE = 4

/** Draws a QR code as an SVG path, one unit per module; `size` is the side without the quiet zone. */
export function qrPath(text: string) {
  const code = qrcode(0, 'M')
  code.addData(text)
  code.make()
  const size = code.getModuleCount()
  let d = ''
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const start = x
      while (x < size && code.isDark(y, x)) x++
      if (x > start) d += `M${start} ${y}h${x - start}v1h${start - x}z`
    }
  }
  return { size, d }
}
