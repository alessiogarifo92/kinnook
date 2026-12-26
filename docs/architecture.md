# Architecture (MVP)

- One Cloudflare Worker (Hono) serving the API and the static PWA; D1 (SQLite) for data.
- Front end: Vite + React + TypeScript, installable PWA, self-hosted fonts.
- Access without email: the creator makes a family; members join with a single-use, expiring invite link;
  a long-lived httpOnly session cookie per device. Any member can create a new link to re-add a device.
  Every query is scoped by family id on the server.
- Sync: polling while the app is visible (a few seconds on the shopping list). No Durable Objects in the MVP.
- Calendar export: read-only ICS feed on a secret, revocable URL.
- Money: integer cents. Who-owes-whom is computed from expenses, never stored.
- No push notifications in the MVP.
- Tests: Vitest (unit, API against local D1), Playwright on Pixel and iPhone profiles. CI: GitHub Actions.
- Deploy: wrangler; needs a Cloudflare API token from the owner.
