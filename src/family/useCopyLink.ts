import { useState } from 'react'

/** Copies a link; `message` tells how it went, and `otherWay` how to copy it when the browser refuses. */
export function useCopyLink(link: string, otherWay: string) {
  const [message, setMessage] = useState('')

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setMessage('Link copiato.')
    } catch {
      setMessage(`Non riesco a copiarlo da solo. ${otherWay}`)
    }
  }

  return { message, copy }
}
