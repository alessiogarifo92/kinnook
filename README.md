# Kinnook

Free family organizer: shared calendar, shopping list, expenses and recipes.

## Run locally

Needs Node.js 22.18 or newer. No Cloudflare account is involved: the Worker and its D1 database run on your machine.
Run every command from the repository root.

```sh
npm ci
cp .dev.vars.example .dev.vars   # then choose your own secrets
npm run dev        # applies the migrations, then serves app and API on http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run verify` | Typecheck, lint, unit and Worker API tests, build. The same command runs in CI |
| `npm run test:e2e` | Playwright smoke against the production build, on Pixel (Chromium) and iPhone (WebKit) profiles |
| `npm run preview` | Serves the last `npm run build` on http://localhost:4173 |
| `npm run db:migrate` | Applies `migrations/` to the local database (`rm -rf .wrangler/state` resets it) |
| `npm run deploy` | Builds, migrates the remote database and deploys, only with the owner's yes: see `docs/deploy.md` |
| `npm run icons` | Regenerates the PNG icons from `public/icons/icon.svg` |
| `npm run backup:list`, `backup:restore`, `backup:revoke-access` | Lists the nightly backups, loads one into an empty database, ends every access after D1 Time Travel: see `docs/backup.md` |

The smoke needs the browsers once: `npx playwright install chromium webkit`. Where only Chromium is available, use
`PW_IPHONE_BROWSER=chromium npm run test:e2e`: the iPhone project then keeps its viewport but not the Safari engine.
Screenshots land in `test-results/screens/`. The browser tests use the secrets of `.dev.vars`, or test values
when there is none, so CI needs no repository secrets. `E2E_PORT=4183 npm run test:e2e` serves them on another port, to
run them in two checkouts at once.

No email leaves your machine: `npm run dev` and the browser tests send them to a mailbox of their own (`dev/mailbox.ts`).
The dev server prints each one in the terminal, code included, and `/__mailbox?to=<address>` has the last one of an address.
`npm run preview` sends none, unless both it and the build before it run with `LOCAL_MAIL_PORT=2525`.

## Layout

- `worker/main.ts`: entry point of the Worker, the API plus the nightly backup (`worker/backup.ts`, restored by `scripts/backup.ts`).
- `worker/`: Cloudflare Worker (Hono), served under `/api`. One module per resource in `worker/routes/`, mounted in
  `worker/index.ts`. Errors are `{ "error": "<code>" }` with a matching status.
- Access: routes mounted below `requireSession` in `worker/index.ts` read `c.get('familyId')` and `c.get('memberId')`,
  which come from the session. Scope every query with them; never take a family id from the request.
- `worker/codes.ts`: the codes sent by email, for creating a family and for getting back in. `worker/mail.ts` is the only
  module that sends email; changing provider changes that file. `worker/rate-limit.ts` has every limit.
- `migrations/`: D1 schema. Add a new numbered file; never edit one that has been released.
- `src/sections/<section>/`: one folder per section. Its screen receives the path parts after the section address.
- `src/app/`: router, frame, tab bar, icons. Every screen is a `<Frame>` with one `<PrimaryButton>`.
- `sw/`: the service worker that opens the app offline, and the Vite plugin that builds it into `/sw.js`. Only the build
  has it, not `npm run dev`.
- `src/family/`: welcome, create, join, recovery and member screens. `pending.ts` keeps the form while the member reads the email.
  `useMe()` in `src/app/session.tsx` gives every section the member, the family and all members; `src/app/Member.tsx` has
  the avatar and the chip that show them.
- `worker/items.ts`: rules of the shopping list, and `addItems` for the modules that add to it. `src/sections/shopping/store.ts`
  is its copy on the phone: queue, polling, offline.
- `src/app/Field.tsx`, `src/app/Choices.tsx`, `src/app/useAction.ts`, `src/styles/controls.css`: fields, button actions, rows and chips.
- `worker/events.ts`: `loadOccurrences()` gives what happens between two days, recurrence included; `useOccurrences()` in
  `src/sections/calendar/events.ts` does the same for a screen. `worker/ics.ts` writes the calendar feed.
- `worker/balances.ts`: who owes whom, computed at every read. `loadMemberBalance()` gives the balance of one member;
  `useBalances()`, `transfersOf()` and `debtText()` in `src/sections/expenses/expenses.ts` do the same for a screen.
  `src/sections/expenses/money.ts` reads, writes and splits amounts, in whole cents.
- `worker/recipes.ts`, `src/sections/recipes/`: recipes, and their ingredients to the shopping list. `limits.ts` has the
  limits that the app and the Worker share.
- `src/app/useApi.ts`: reads an API path for a screen, once or regularly while the app is visible.
- `src/lib/messages.ts`: the Italian text of every API error code.
- `src/lib/api.ts`: the only way the app calls the API.
- `src/styles/tokens.css`: the tokens of `DESIGN.md` as CSS variables.
- Tests sit next to the code they cover; browser tests are in `e2e/`.
- Test helpers: `createTwoFamilies()` in `worker/test/families.ts` for the cross-family test every module needs,
  `stubApi()` in `src/test/api.ts` for screens, `signIn(page)` in `e2e/helpers.ts` for browser tests.

## Cloudflare environments

`wrangler.jsonc` defines production (`kinnook`) and `preview` (`kinnook-preview`), each with its own D1 database.
Each also has its own KV namespace for the backups. The all-zero ids are placeholders until databases and namespaces exist. Only the preview is online.

Each environment needs four secrets, which whoever runs the installation keeps and does not share.

| Secret | What it is | Without it |
| --- | --- | --- |
| `EMAIL_HASH_SECRET` | A long random value. Key of the hashes of email addresses and codes; changing it makes every address unknown | No code is sent or accepted |
| `GMAIL_USER` | The Gmail account that sends the codes, used for nothing else | No code is sent |
| `GMAIL_APP_PASSWORD` | An app password of that account | No code is sent |
| `RECOVERY_SECRET` | A long random value, asked for in `/recupero/installazione`: a link for any member of any family, also one that was removed, when nobody can let them back in | That recovery is off |

The two random values have at least 24 characters and differ from each other. How to save them: `docs/deploy.md`.

`public/_headers` sends a strict Content-Security-Policy: no inline scripts, no `style` attributes in markup, nothing
from other hosts. Styles set from code (React's `style`) are fine.
