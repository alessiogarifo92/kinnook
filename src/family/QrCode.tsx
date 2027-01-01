import { QUIET_ZONE, qrPath } from '../lib/qr.ts'

/** A QR code made on the phone. Without a `label` it is only a picture next to a text that says the same. */
export function QrCode({ text, label }: { text: string; label?: string }) {
  const { size, d } = qrPath(text)
  const side = size + 2 * QUIET_ZONE
  return (
    <svg
      className="qr"
      viewBox={`${-QUIET_ZONE} ${-QUIET_ZONE} ${side} ${side}`}
      shapeRendering="crispEdges"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <path d={d} />
    </svg>
  )
}
