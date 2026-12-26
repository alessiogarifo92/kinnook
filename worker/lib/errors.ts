import { HTTPException } from 'hono/http-exception'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

/** Throw it to answer `{ "error": "<code>" }` with this status. */
export const apiError = (status: ContentfulStatusCode, code: string) => new HTTPException(status, { message: code })
