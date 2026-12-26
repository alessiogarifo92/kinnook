/** The token travels in the fragment, which browsers never send to a server. */
export const inviteLink = (token: string) => `${window.location.origin}/entra#${token}`

/** Finds the invite token in a link, in a bare code, or in the whole message somebody copied. */
export const readInviteToken = (text: string) => /(?:^|[^\w-])([\w-]{43})(?![\w-])/.exec(text)?.[1] ?? null
