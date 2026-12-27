import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { AppEnv } from './env.ts'
import { balances } from './routes/balances.ts'
import { calendarLink } from './routes/calendar-link.ts'
import { events } from './routes/events.ts'
import { expenses } from './routes/expenses.ts'
import { families } from './routes/families.ts'
import { health } from './routes/health.ts'
import { ics } from './routes/ics.ts'
import { invites } from './routes/invites.ts'
import { items } from './routes/items.ts'
import { join } from './routes/join.ts'
import { logout } from './routes/logout.ts'
import { mailTest } from './routes/mail-test.ts'
import { me } from './routes/me.ts'
import { members } from './routes/members.ts'
import { recipes } from './routes/recipes.ts'
import { recovery } from './routes/recovery.ts'
import { settlements } from './routes/settlements.ts'
import { requireSameOrigin, requireSession } from './session.ts'

const app = new Hono<AppEnv>().basePath('/api')

app.use(async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})
app.use(requireSameOrigin)

// One module per resource in ./routes, mounted here. Public routes: only what works without a session.
app.route('/health', health)
app.route('/families', families)
app.route('/join', join)
app.route('/recovery', recovery)
app.route('/ics', ics)
app.route('/mail-test', mailTest)

// Everything mounted below this line needs a session.
app.use(requireSession)
app.route('/me', me)
app.route('/logout', logout)
app.route('/invites', invites)
app.route('/members', members)
app.route('/items', items)
app.route('/events', events)
app.route('/calendar-link', calendarLink)
app.route('/expenses', expenses)
app.route('/balances', balances)
app.route('/settlements', settlements)
app.route('/recipes', recipes)

// Every error is `{ "error": "<code>" }` with a matching status; the client reads it in src/lib/api.ts.
app.notFound((c) => c.json({ error: 'not_found' }, 404))
app.onError((error, c) => {
  if (error instanceof HTTPException) return c.json({ error: error.message }, error.status)
  console.error(error)
  return c.json({ error: 'internal_error' }, 500)
})

export default app
