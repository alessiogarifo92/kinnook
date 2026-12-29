import { useCopyLink } from './useCopyLink.ts'

/** Hands a link to the share sheet of the phone, or to the clipboard where there is none (`canShare`) or it fails. */
export function useShareLink(data: { url: string; text: string; title?: string }, otherWay: string) {
  const { message, failed, copy } = useCopyLink(data.url, otherWay)
  const canShare = typeof navigator.share === 'function'

  async function share() {
    try {
      await navigator.share(data)
    } catch (error) {
      // Closing the share sheet is not a failure; for anything else there is the clipboard.
      if (!(error instanceof DOMException && error.name === 'AbortError')) await copy()
    }
  }

  return { canShare, share, copy, message, failed }
}
