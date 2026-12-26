import { useState } from 'react'
import { inviteLink } from '../lib/invite.ts'

/** Copies the invite link; `message` tells how it went. */
export function useCopyLink(token: string) {
  const [message, setMessage] = useState('')

  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteLink(token))
      setMessage('Link copiato.')
    } catch {
      setMessage('Non riesco a copiarlo da solo. Tieni premuto sul link e scegli Copia.')
    }
  }

  return { message, copy }
}
