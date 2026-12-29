/** Hono environment of the public routes. `Env` is generated from wrangler.jsonc by `npm run types`. */
export type AppEnv = { Bindings: Env & { LOCAL_MAIL_PORT?: string } }

/**
 * Hono environment of the routes behind `requireSession`. Scope every query with `c.get('familyId')`:
 * it comes from the session, never from the request.
 */
export type SessionEnv = AppEnv & { Variables: { familyId: string; memberId: string; sessionHash: string } }
