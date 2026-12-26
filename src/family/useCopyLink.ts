import { useState } from 'react'
import { inviteLink } from '../lib/invite.ts'

/** Copies the invite link; `message` tells how it went, and `otherWay` how to copy it when the browser refuses. */
export function useCopyLink(token: string, otherWay: string) {
  const [message, setMessage] = useState('')

  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteLink(token))
      setMessage('Link copiato.')
    } catch {
      setMessage(`Non riesco a copiarlo da solo. ${otherWay}`)
    }
  }

  return { message, copy }
}
