# Deploy

Nothing is deployed yet. A deploy needs the owner's yes every time. Run every command from the repository root.

## Before the first deploy, for each environment
Production is the Worker `kinnook`, the preview is `kinnook-preview`: two Workers, two databases, two pairs of secrets.
`CLOUDFLARE_ENV=preview` before a command chooses the preview; without it the command is about production.

1. **Cloudflare token.** Create one from the "Edit Cloudflare Workers" template at
   https://dash.cloudflare.com/profile/api-tokens and add the permission Account / D1 / Edit. Export it as
   `CLOUDFLARE_API_TOKEN`, with the account id as `CLOUDFLARE_ACCOUNT_ID`. Never commit them.
2. **Databases.** `npx wrangler d1 create kinnook` and `npx wrangler d1 create kinnook-preview`, then put the ids they print
   in `wrangler.jsonc` in place of the all-zero ones. The ids are not secret: commit them.
3. **Secrets.** `npx wrangler secret put SETUP_SECRET` and `npx wrangler secret put RECOVERY_SECRET`, each a new
   `openssl rand -base64 32`; the same two with `CLOUDFLARE_ENV=preview` and other values. At least 24 characters each, and
   different from each other: a shorter one turns off what it protects, and equal ones turn off the recovery. The first
   command offers to create the Worker: accept. The deploy stops if one is missing.
4. **HTTPS only.** On a custom domain turn on "Always Use HTTPS" (SSL/TLS, Edge Certificates, in the zone of the domain):
   `Strict-Transport-Security` protects only from the second visit, and a service worker needs HTTPS. Browsers open
   `workers.dev` addresses only with HTTPS already.

5. **Backups.** Create the KV namespace of each environment and put its id in `wrangler.jsonc`, as written in
   [backup.md](backup.md), "Once, before the first deploy".

## Deploy
Check first:
```sh
npm run verify && npm run test:e2e
```
The preview is deployed by Cloudflare (Workers Builds) at every push to `mvp`: Worker `kinnook-preview`, Settings, Build, with
deploy command `npm run deploy`, no build command and the build variable `CLOUDFLARE_ENV=preview`. It runs no tests, so the
checks above come before the push. By hand, from a computer with the token:
```sh
CLOUDFLARE_ENV=preview npm run deploy
```
Production, only after the owner's yes:
```sh
npm run deploy
```
Always through this script. `wrangler deploy` alone deploys the last build, whatever it was for:
`CLOUDFLARE_ENV=preview npx wrangler deploy` after a production build deploys **production**.

`npm run deploy` builds, applies the new migrations to the remote database, then deploys the Worker with the app. It stops
at the first step that fails, so new code never runs on an old database. It asks nothing on the way: wrangler would
deploy also after a "no" to the migrations. `npx wrangler d1 migrations list DB --remote` shows beforehand which are new.

For a moment, or for longer if the deploy fails, the old code runs on the new database. So a migration only adds: a
column or table that is not needed any more goes away in a later deploy. `npx wrangler rollback` brings back the code before
this one, not the database.

## After the deploy
- `https://<address>/api/health` answers `{"status":"ok"}`; open the app, and see the change.
- A page is always asked to the server first, so whoever opens the app gets the new version. An app that stayed open looks
  for it when it comes back to the front, and starts it at the next change of screen (`sw/sw.ts`, `src/lib/update.ts`).
- On a real Android phone and a real iPhone, which no automatic test replaces: install it (Chrome menu, "Installa app";
  Safari, Condividi, "Aggiungi alla schermata Home"), open it from the icon, join with a pasted link, look at the notch and
  the bottom edge, then open it again in airplane mode. After another deploy, check that the new version arrives.
