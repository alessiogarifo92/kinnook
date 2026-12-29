/** Where anyone finds the app. Only the address: an invite to the family is another link (invite.ts). */
export const appLink = () => `${window.location.origin}/`

/** The address as it is shown below the QR code: the middle of a long name says nothing to who reads it. */
export function shortAddress(link: string) {
  const { host } = new URL(link)
  const parts = host.split('.')
  return parts.length > 3 ? `${parts[0]}…${parts.slice(-2).join('.')}` : host
}
