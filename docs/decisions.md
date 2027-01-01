# Decisions

## 2026-12-26 — Direction (confirmed by the owner)
- Family organizer for the owner's own family: free, no ads, no subscription.
- Platforms: installable PWA on Android and iPhone. UI in Italian.
- Hosting: Cloudflare free tier.
- MVP modules: family invite by link, shared calendar (read-only subscription from Google/Apple Calendar),
  real-time shopping list, expenses with who-owes-whom, family recipes with "add to shopping list".
- Later: weekly menu, chores, reminders and birthdays, documents, fridge and expiry dates.
- Out: chat, location sharing.
- The owner authorised unattended work up to the MVP once the repository exists.
  Design pick, spending, deploy and merge gates still apply.

## Market study (summary)
- FamilyWall: calendar, lists, chat free; Google sync, meal planner, budget paid (about USD 45/year).
  41% of its negative Google Play reviews mention the paywall, 10% sync, 10% bugs
  (RemindHer analysis, a competitor: https://remindher.app/familywall-review).
- Cozi: free with ads, calendar limited to 30 days ahead.
- TimeTree: free with ads, mostly a calendar.
- Self-hosted: https://github.com/bvdr/familywell , https://github.com/ulsklyc/yuvomi (need a server).

## Stack and architecture
Delegated by the owner; see docs/architecture.md. Supabase free rejected: pauses after a week idle.

## Design
Three drafts: https://claude.ai/artifact/M4v4t2VbTNwTLrKZdd5bM8 — A plus B was picked by delegation, then rejected by the owner as too generic; then the owner picked H (card folders), see ../DESIGN.md.
No real competitor screenshots: the session's network blocks the Play Store image host.

## Sharing the app (#11, 2026-12-29)
- Option B of the mockups picked by the owner: a row on the family page opens a full-screen QR code, with "Condividi" (share
  sheet of the phone) and "Copia link". No card after completions.
- It shares the app, not an invite: the link is the address the app is open on (`window.location.origin`), without token, id
  or name. The preview therefore shares the preview. Kinnook has no native build, so no fixed address is needed.
- The code is made on the phone with `qrcode-generator` 2.0.4 (MIT, no dependencies), so it works offline too. `jsqr`
  (Apache-2.0, development only) reads it back in the tests.
