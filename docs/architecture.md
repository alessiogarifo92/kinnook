# Architecture (MVP)

- One Cloudflare Worker (Hono) serving the API and the static PWA; D1 (SQLite) for data.
- Front end: Vite + React + TypeScript, installable PWA, self-hosted fonts.
- Access: the creator confirms an email address with a 6-digit code and makes a family; members join with a single-use,
  expiring invite link and give no email;
  a long-lived httpOnly session cookie per device. Any member can create a new link to re-add a device.
  Every query is scoped by family id on the server.
- Sync: polling while the app is visible (a few seconds on the shopping list, never for expenses and balances).
  No Durable Objects in the MVP.
- Calendar export: read-only ICS feed on a secret, revocable URL.
- Money: integer cents. Who-owes-whom is computed from expenses, never stored.
- No push notifications in the MVP.
- Tests: Vitest (unit, API against local D1), Playwright on Pixel and iPhone profiles. CI: GitHub Actions.
- Deploy: wrangler; needs a Cloudflare API token from the owner. Migrations first, then the code (`docs/deploy.md`).
- Offline shell: a service worker (`sw/`) keeps the page, scripts, styles and fonts of one build, in a cache of its own, and
  never an answer of `/api`. Pages come from the network first, the saved one after 3 seconds without an answer. An open app
  with an older version loads again at the next change of screen, but not while a change is being sent or its answer is
  unknown (`src/lib/update.ts`).
- Oggi has no endpoint of its own: it reads events, items, balances and recipes, the items once a minute. Its recipe
  changes every day and is the same for the whole family. Events, balances and recipes are not kept for offline use.

## Data model (D1)
All tables except `families` carry `family_id`; ids are random strings; times are UTC ISO-8601; all-day dates are `YYYY-MM-DD`.
- families(id, name, currency='EUR', timezone='Europe/Rome')
- members(id, family_id, name, color, ics_token_hash, ics_token_lineage, removed_at)
- sessions(token_hash, member_id, family_id, last_seen_at, expires_at, lineage, inviters)
- invites(token_hash, family_id, member_id NULL, created_by NULL, creator_lineage, creator_inviters, expires_at, used_at)
- items(id, family_id, name, qty, aisle, added_by, done_at, deleted_at, updated_at)
- events(id, family_id, title, start, end, all_day, repeat NULL|daily|weekly|monthly|yearly, repeat_until, place, version, last_save)
- event_members(family_id, event_id, member_id)
- expenses(id, family_id, title, amount_cents, category, paid_by, date, kind expense|settlement, deleted_at, version, last_save)
- expense_shares(family_id, expense_id, member_id, cents)  -- sum equals amount_cents
- recipes(id, family_id, title, servings, steps, created_by, deleted_at, version, last_save)
- ingredients(family_id, recipe_id, position, name, qty)
- rate_limits(key_hash, attempts, window_ends_at)  -- no family: HMAC of bucket and client (IPv4 address or IPv6 /64), or email address
- email_codes(email_hash, purpose create|recover, code_hash, attempts, expires_at)  -- no family: one code for each address and purpose
- recovery_emails(family_id, member_id, email_hash)  -- who created the family, to get back in; deleted when the member is removed

## API
JSON under `/api`, session cookie, family id always taken from the session, never from the request.
Without a session: `POST /codes` (sends a code), `POST /families` and `POST /recovery/email` (use it), `POST /recovery` and
`/recovery/link` (recovery secret), `POST /join/preview` (reads an invite), `POST /join` (redeems it). With a session: `GET /me`, `POST /invites` (with `memberId`: a re-join link),
`DELETE /members/:id`, `POST /logout`, `/items`, `/events`, `/expenses` and `/recipes` (below), `GET /balances`,
`POST /settlements`.
- Events: `GET /events?from=&to=` lists occurrences (62 days at most), `POST /events` with an id made by the phone, `GET`, `PUT` and `DELETE /events/:id` for every
  occurrence, `GET`, `PUT` and `DELETE /events/:id/occurrences/:date` for one. Changing one cancels that day and adds a one-off event.
  Moving a daily or weekly series moves its cancelled days by as much; any other move, or a new rhythm, forgets them and the
  form says so. The list finds one-off events by date and series apart, so its cost does not grow with the past.
- Calendar feed: `GET /calendar-link` tells whether the member has a link, `POST /calendar-link` creates or replaces it.
  `GET /ics/:token` needs no session and has the events of the family; a wrong or replaced token is a 404.
  One-off events and ended series older than one year are left out, so they also disappear from the connected calendar;
  they stay in Kinnook. The free plan gives a request 10 ms of CPU: one `Intl` formatter per feed, no work per character
  on short lines.

## Codes by email
- `POST /codes` `{email, purpose: create|recover}` sends 6 digits and answers 204, the same for every address: whether an
  address has a family is only told to who has typed the code sent to it. A new code replaces the one before.
- `POST /families` `{familyName, memberName, email, code}` creates the family. `POST /recovery/email`
  `{email, code, familyId?, logOutOthers?}` lets back in who created one: `{me}`, or `{families}` to choose from when there are
  several (the code is still good), or 404 `no_family`. Only the family ids of that address are accepted.
- A code lasts 10 minutes, works once and only for its purpose, and is void after 5 wrong tries. Using it and writing what it
  allows are one batch, so two requests with the same code make one family. Wrong, expired, used and never sent all get the
  same 403 `wrong_code`: a difference would tell who tries an address whether its owner is waiting for a code.
- Limits. Per mailbox (without what follows a `+`, and without the dots of Gmail): 3 codes an hour, 10 a day. Per client: 10
  requests for a code and 20 checks of one in 15 minutes, 20 requests a day. In all: 100 codes a day, 70 for new families and 30
  for coming back. Past a limit the answer is 429 and nothing is written or sent.
- The email goes out through `worker/mail.ts`: SMTP with TLS to Gmail, with an app password. The code is stored once Gmail has
  accepted the email; if it does not, the answer is 502 `email_failed`, the try counts for the limits and the code before stays good.
- When the answer that signs a device in is lost, the app asks `GET /me` and goes on if the device is in. If the cookie was lost
  too, the family exists all the same, and its creator gets in with a new code.
- The phone keeps the form, never the code, for 10 minutes in localStorage (deleted at the next start after that, or when the device is in): iOS may close the app while the member reads the
  email, and it then opens again at the code.

## Changes by two people
- Events, expenses and recipes have a `version`, which their `GET` gives and which grows at every change. `PUT` takes the
  `version` the form was opened on and a `saveId`, a new random id for each opened form. If somebody else has changed the row since, the
  answer is 409 `event_changed`, `expense_changed` or `recipe_changed` and nothing is saved. The same `saveId` is accepted
  again, also with a correction: the answer to the first try may have been lost. Without the two fields: 400 `invalid_version`.
- `POST` of an event, an expense or a recipe with an id already there saves it again only while nobody has changed it with a
  `PUT`; then it is 409 `event_already_saved`, `expense_already_saved` or `recipe_already_saved`.
- The app reads again what it changes when the form opens. After a 409 the form says that the change was not saved and starts
  again from what is saved now; if that cannot be read, what was typed stays (`src/app/useChange.ts`).
- `PUT` of one occurrence takes the `version` of its series. Changing or cancelling one does not give the series a new version,
  so two people can change two days. The same day changed by both is a 404 for the second. The one-off event gets the `saveId`
  as its id: the same form sent again changes that event, by the rules of a `POST`.
- Deleting something that is not there is a 404, which the app takes as done: an earlier answer may have been lost. Not for one
  occurrence, which may have been moved: the app says to check the agenda.
- Forms that save wait 10 seconds for an answer, then the member can try again.
- Known limits. An earlier try of a form that arrives after a later one of the same form wins: they have the same `saveId`.
  Changing or cancelling one occurrence does not change the version of its series, so a form for the whole series opened
  before that is still accepted. A deleted event leaves no row: its first form, sent again after that, adds it again.

## Expenses
- `GET /expenses?before=<id>`: 30 at a time from the latest, settlements included; `next` is the `before` of the older ones.
  `POST /expenses` `{id, title, amountCents, category, paidBy, date, shares: [{memberId, cents}]}`, `GET`, `PUT` and
  `DELETE /expenses/:id`. The phone splits the amount; the server refuses shares that do not add up to it. In an equal split
  the cents left over go one each to the first members, in order of arrival.
- The phone makes the id: sending an expense again saves the same one, and a deleted id is never used again.
- Removed members can only be in expenses they were already in. They are in the balances until they reach zero.
- An amount like "0.500" is refused by the form: the dot is that of the thousands before three digits, the comma of the cents.
- `GET /balances`: `{balances: [{memberId, cents}], transfers: [{from, to, cents}]}`. A positive balance is money to receive;
  the transfers settle everything. They follow the order of arrival, so making one leaves the others as they are.
  It goes once through all the expenses of the family (`rows_read` is about six for each expense between two people), so it is
  not polled: the app reads balances and expenses when a screen opens and when it comes back to the front.
- `POST /settlements` `{id, from, to, cents, date}` records one of those transfers, whole. If it is no longer suggested, for
  example because the other person has just recorded it, the answer is 409 `debt_changed`. It is stored as an expense of kind
  `settlement`, paid by `from`, with one share, of `to`; deleting it brings the debt back.

## Recipes
- `GET /recipes` lists `{id, title, servings}`. `POST /recipes` `{id, title, servings, steps, ingredients: [{name, qty}]}`,
  `GET`, `PUT` and `DELETE /recipes/:id`. `servings` can be missing or null; `steps` and `ingredients` must be there, but can
  be empty; at most 50 ingredients, as long as an item can be.
  The phone makes the id, with the same rules as an expense.
- `POST /recipes/:id/to-list` `{items: [{id, name, qty}]}` adds the chosen ingredients as the phone shows them, even if
  somebody has changed the recipe in the meantime. The phone makes the ids and keeps them until the answer arrives, so
  a double tap or another try adds nothing twice. Without an answer after 10 seconds they may be in the list or not: the app
  keeps ids and choice, also if the page is left but not if it is closed, and only lets the member try again. Two minutes after
  the first try they may have been bought already, and the same ids would add nothing: the member is told to look at the list,
  chooses again, and the ids are new. Added again on purpose, the ingredients are new items.

## Shopping list sync
- `GET /items`: not deleted, and not checked off for more than a day. `POST /items` `{id, name, qty, aisle, at}`,
  `PATCH /items/:id` `{done, at}`, `DELETE /items/:id`. `at` is when the user did it. Changes answer 204 also when they
  change nothing, so a queue can be replayed.
- The phone keeps the last answer and the unsent changes in localStorage, by family; both are deleted when the session
  ends or changes family. Logging out tries to send the changes first, and warns if some are left. Changes are sent in order from any screen; the list is read every 3 seconds, only while it is on screen (every minute on Oggi, which only counts).
- Conflicts: for check-offs the last write wins by `at`, not by arrival, so a phone that was offline does not undo what
  was done after. The phone dates a change later than the version it saw; the server counts a future `at` as now.
  A phone whose clock is wrong corrects it with the `Date` of the answers. Limits: a change made before the first answer
  since the app was opened has the time of the phone, and a clock less than about a second ahead is not noticed. Then a
  change sent again after a lost answer counts as made at that later moment, and can win over one made in between.
  Deleting always wins, and a deleted id is never used again: undoing a deletion adds a new item.
- Calls carry the family on screen in `X-Family-Id`, only as a guard: 409 `other_family` if the session has another one,
  as when another window joined it. The app then reads `GET /me` again and the section on screen starts over. Expenses,
  settlements and balances do the same when they are read, saved or deleted; recipes, events and the calendar link when they
  are saved or deleted. The data always comes from the family of the session.
- Only a 400 with a code of the Worker drops a change. After any other refusal the changes wait, and the list is still read.
- Rows checked off or deleted more than 30 days ago are purged when something is added. A phone that repeats an addition
  later than that would bring the item back.
- Other modules add items with `addItems` in `worker/items.ts`: two queries for any number of items.

## Security
- Tokens: 256 random bits, only the SHA-256 is stored. Invites expire in 7 days, single use.
- Invite token travels in the URL fragment so it does not reach server logs.
- Cookie: HttpOnly, Secure, SameSite=Lax; state-changing requests check `Origin`.
- `POST /families` is public and needs a code sent by email; the limits above stop mass creation.
- Email addresses are never stored: an HMAC-SHA-256 with `EMAIL_HASH_SECRET`, which is not in the database, so a copy of the data
  cannot be tried against a list of addresses. Codes are stored the same way, together with address and purpose. Nothing logs an address.
  The sending account is outside this: Gmail keeps a copy of what it sends, address included, see `deploy.md`.
- Accepted risks of the codes. Who knows an address can use up its 10 codes of a day, and keep its owner from coming back by email
  for as long as they go on; and can guess 50 times a day among a million, about 2% in a year, unnoticed but for the emails.
  Five clients can use up the 100 codes of a day, which stops new families and recovery by email until the next day. Who is
  already in is not touched; invites and the recovery secret still work.
- Known gap: a family can write without a limit, and all families share the free quota of D1 and one nightly backup, so one of
  them could stop the others. Before the address is shared outside the owner's family it needs a quota for each family.
- A removed member's sessions are deleted. Per client and 15 minutes: 30 `join` calls, 10 checks of the recovery secret.
- Only the recovery routes take a family id from the request: the recovery secret belongs to who runs the installation, and
  recovery by email accepts only the families of that address.
- Session lineage: a session opened with a re-join link carries the member who created the link, if another one, plus the
  lineage of the session it was created from. Removing a member ends every session whose lineage names them, the one
  that removes included, and cancels all unused invites of the family. "Log out my other devices" does the same for
  the member who asks, except for the session being opened.
- Session inviters: the session of a new person records who invited them and that member's own inviters, apart from the
  lineage, so removing an inviter does not log out who they invited. When that person creates a re-join link for another
  member, the inviters join the lineage of the session it opens: a guest cannot hide the member who brought them in.
- The device keeps the last `GET /me` in localStorage to open offline; a 401 of `GET /me` or a logout deletes it. A 401 of any other call only
  asks `GET /me` again, because it may be the late answer to the session before.
- ICS URL is a secret; it can be regenerated. It keeps the lineage of the session that created it: removing a member turns
  off their link and every link whose lineage names them, and "log out my other devices" does the same for the member who
  asks. The app then says to create a new link and connect the calendar again. Inviters are not recorded: as with
  sessions, removing an inviter leaves alone who they invited. The token is part of the address, so `wrangler.jsonc` turns off invocation logs,
  which record the address of every request.

## iPhone caveat
An installed iOS web app does not share storage with Safari: a link opened in Safari does not log in the
installed app. The join screen must accept a pasted invite link or code inside the installed app, and the
join page must say "install first, then paste".

## Review amendments (2026-12-26, override anything above)
1. Events store local wall time (`date`, `time`) expanded in `families.timezone`; ICS uses TZID + VTIMEZONE. Monthly/yearly on a missing day is skipped, as RRULE does.
2. `event_exceptions(family_id, event_id, date)` for a cancelled occurrence (EXDATE); a moved one is a cancellation plus a one-off event.
3. ICS token is per member (`members.ics_token_hash`), revoked on removal.
4. Re-join offers "log out my other devices"; total lockout is covered by a code to the email of who created the family, else by a
   recovery-secret link.
5. Shopping list works offline: cached list, queued changes, client-generated ids, absolute `done` values.
6. Invite is redeemed only on an explicit tap. Manifest and a real-iPhone check happen in #2.
7. Backups: scheduled export to private storage (never a public repo artifact) and one rehearsed restore: a nightly cron writes to
   Workers KV, see `backup.md`. A new table goes in `worker/lib/backup-format.ts`.
8. Preview uses its own D1 database; production migrations are an explicit deploy step.
9. Index active items by family; purge old ones; write `last_seen_at` at most daily.
10. Removed members stay visible in balances until zero.
11. Composite foreign keys with `family_id`; a cross-family test on every module ticket.
Free tier (docs source on GitHub): 100k Worker requests/day, D1 5M rows read and 100k written/day, 1,000 queries per invocation,
a batch counting as one (it was 50; read on 2026-12-26 in https://developers.cloudflare.com/d1/platform/limits/ and, as
"subrequests to internal services", in https://developers.cloudflare.com/workers/platform/limits/).
