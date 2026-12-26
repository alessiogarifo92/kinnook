import { Hono } from 'hono'
import type { AppEnv } from './env.ts'
import { health } from './routes/health.ts'

const app = new Hono<AppEnv>().basePath('/api')

app.use(async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

// One module per resource in ./routes, mounted here.
app.route('/health', health)

// Every error is `{ "error": "<code>" }` with a matching status; the client reads it in src/lib/api.ts.
app.notFound((c) => c.json({ error: 'not_found' }, 404))
app.onError((error, c) => {
  console.error(error)
  return c.json({ error: 'internal_error' }, 500)
})

export default app
