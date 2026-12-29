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

## 2026-12-27 — New families activate themselves with an email code (ticket #9, confirmed by the owner)
- Who creates a family confirms an email address with a 6-digit code: no activation code to ask for, no approval by the owner.
  `SETUP_SECRET` is retired. Joining by invite link is unchanged and asks for no email.
- Sending: a dedicated Gmail account with an app password, free and without a domain, behind one module (`worker/mail.ts`). If Google
  blocks it or it proves unreliable, the owner decides on a domain with Resend.
- The address is not stored, only a keyed hash, which also lets who created the family back in with a new code. `RECOVERY_SECRET`
  stays for whoever runs the installation.
- Screens: draft B, the form first and the code last, was picked by the owner over "email first" and "all on one page":
  `design/K-email-code.html`. No real reference screenshots: the session's network blocks the galleries.
- After the security review: 10 codes a day per mailbox and 20 per client, the 100 of a day split in 70 for new families and 30 for
  coming back, one answer for every code that is not good.
- Open until the test with real emails: the limit of 100 codes a day, and the Sent folder of the sending account, which keeps
  the addresses until it is emptied. The app says that Kinnook does not save the address, so before families outside the
  owner's use it, either the folder is emptied automatically or the note says so.
