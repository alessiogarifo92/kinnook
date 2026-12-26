# Kinnook

Free family organizer: shared calendar, shopping list, expenses and recipes.

## Run locally

Needs Node.js 22.18 or newer. No Cloudflare account is involved: the Worker and its D1 database run on your machine.
Run every command from the repository root.

```sh
npm ci
npm run dev        # applies the migrations, then serves app and API on http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run verify` | Typecheck, lint, unit and Worker API tests, build. The same command runs in CI |
| `npm run test:e2e` | Playwright smoke against the production build, on Pixel (Chromium) and iPhone (WebKit) profiles |
| `npm run preview` | Serves the last `npm run build` on http://localhost:4173 |
| `npm run db:migrate` | Applies `migrations/` to the local database (`rm -rf .wrangler/state` resets it) |
| `npm run icons` | Regenerates the PNG icons from `public/icons/icon.svg` |

The smoke needs the browsers once: `npx playwright install chromium webkit`. Where only Chromium is available, use
`PW_IPHONE_BROWSER=chromium npm run test:e2e`: the iPhone project then keeps its viewport but not the Safari engine.
Screenshots land in `test-results/screens/`.

## Layout

- `worker/`: Cloudflare Worker (Hono), served under `/api`. One module per resource in `worker/routes/`, mounted in
  `worker/index.ts`. Errors are `{ "error": "<code>" }` with a matching status.
- `migrations/`: D1 schema. Add a new numbered file; never edit one that has been released.
- `src/sections/<section>/`: one folder per section. Its screen receives the path parts after the section address.
- `src/app/`: router, frame, tab bar, icons. Every screen is a `<Frame>` with one `<PrimaryButton>`.
- `src/lib/api.ts`: the only way the app calls the API.
- `src/styles/tokens.css`: the tokens of `DESIGN.md` as CSS variables.
- Tests sit next to the code they cover; browser tests are in `e2e/`.

## Cloudflare environments

`wrangler.jsonc` defines production (`kinnook`) and `preview` (`kinnook-preview`), each with its own D1 database.
The all-zero database ids are placeholders until the databases exist. Nothing is deployed yet.
