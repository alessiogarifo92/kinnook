import { useState } from 'react'

/** Copies a link; `message` tells how it went, and `otherWay` how to copy it when the browser refuses (`failed`). */
export function useCopyLink(link: string, otherWay: string) {
  const [copied, setCopied] = useState<boolean | null>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const failed = copied === false
  const message = copied ? 'Link copiato.' : failed ? `Non riesco a copiarlo da solo. ${otherWay}` : ''
  return { message, failed, copy }
}
