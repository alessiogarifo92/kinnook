# Deploy

The preview is online, production is not. A production deploy needs the owner's yes every time. Run every command from the repository root.

## Before the first deploy, for each environment
Production is the Worker `kinnook`, the preview is `kinnook-preview`: two Workers, two databases, two sets of secrets.
`CLOUDFLARE_ENV=preview` before a command chooses the preview; without it the command is about production.

1. **Cloudflare token.** Create one from the "Edit Cloudflare Workers" template at
   https://dash.cloudflare.com/profile/api-tokens and add the permission Account / D1 / Edit. Export it as
   `CLOUDFLARE_API_TOKEN`, with the account id as `CLOUDFLARE_ACCOUNT_ID`. Never commit them.
2. **Databases.** `npx wrangler d1 create kinnook` and `npx wrangler d1 create kinnook-preview`, then put the ids they print
   in `wrangler.jsonc` in place of the all-zero ones. The ids are not secret: commit them.
3. **Sending account.** A Gmail account used only for this, with 2-Step Verification on, and an app password from
   https://myaccount.google.com/apppasswords. Gmail allows about 500 recipients a day; Kinnook stops at 100 codes. It keeps a copy of
   every email in Sent, with the address of who asked for the code, and gets the notices of
   those that could not be delivered: empty both folders regularly.
4. **Secrets.** Four, saved as type Secret in the dashboard (Worker, Settings, Variables and Secrets) or with
   `npx wrangler secret put <NAME>`, with `CLOUDFLARE_ENV=preview` for the preview: `EMAIL_HASH_SECRET` and `RECOVERY_SECRET`, each a
   new `openssl rand -base64 32`, at least 24 characters and different from each other; `GMAIL_USER` and `GMAIL_APP_PASSWORD`. Other
   random values for each environment. Never change `EMAIL_HASH_SECRET` afterwards: who created a family could not get back in
   by email any more. Keep a copy of it outside Cloudflare, which never shows it again.
   The deploy stops if one of those listed in `secrets.required` of `wrangler.jsonc` is missing. The preview lists only `RECOVERY_SECRET`
   until the others are saved: until then it is deployed, and asking for a code answers that emails are off.
   `SETUP_SECRET` is no longer used: delete it where it exists.
5. **HTTPS only.** On a custom domain turn on "Always Use HTTPS" (SSL/TLS, Edge Certificates, in the zone of the domain):
   `Strict-Transport-Security` protects only from the second visit, and a service worker needs HTTPS. Browsers open
   `workers.dev` addresses only with HTTPS already.

6. **Backups.** Create the KV namespace of each environment and put its id in `wrangler.jsonc`, as written in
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
- Ask for a code with a real address and see that it arrives, and not in the spam.
- `https://<address>/api/health` answers `{"status":"ok"}`; open the app, and see the change.
- A page is always asked to the server first, so whoever opens the app gets the new version. An app that stayed open looks
  for it when it comes back to the front, and starts it at the next change of screen (`sw/sw.ts`, `src/lib/update.ts`).
- On a real Android phone and a real iPhone, which no automatic test replaces: install it (Chrome menu, "Installa app";
  Safari, Condividi, "Aggiungi alla schermata Home"), open it from the icon, join with a pasted link, look at the notch and
  the bottom edge, then open it again in airplane mode. After another deploy, check that the new version arrives.
