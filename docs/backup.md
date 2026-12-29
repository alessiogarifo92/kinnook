# Backup and restore

Every night at 02:17 UTC (03:17 Italian time in winter, 04:17 in summer) a cron trigger of the Worker copies the database to
the private Workers KV namespace `BACKUPS`: one key per day, `backup-YYYY-MM-DD.json`, the latest 30 kept. No address of the
app starts or serves a backup; only who can enter the Cloudflare account can read one. Nothing is deployed yet, so the
schedule has only been run on a local copy.

A backup has the names, expenses and calendar of the family. Never put one in the repository, in an issue or in a workflow artifact.

## What is in a backup

- The tables in `BACKUP_TABLES` (`worker/lib/backup-format.ts`), with all their columns, also those added later, and the
  `rowid` of every row: balances, transfers, the cents left over in an equal split and the lists follow the order of arrival.
  A test fails when a new table is neither there nor in `EXCLUDED_TABLES`.
- Not `sessions`, `invites`, `rate_limits`, `email_codes` and the calendar links (`members.ics_token_hash`, `ics_token_lineage`): a restore must
  not bring back an access that was revoked.
- The recovery emails (`recovery_emails`), as hashes, so that who created a family can get back in alone. They work only with the
  same `EMAIL_HASH_SECRET`: a database restored under another one knows no address. **They also bring back the way in of a
  creator who was removed after the backup**, until they are removed again: "Let the family back in", step 2. With families other than your own you cannot
  know who that is: then delete the rows of `recovery_emails` first, and let everybody back in with links.
- The name of the last migration of the database: see "An older backup".

What the family deletes stays in the backups for 30 more days, and 7 in D1 Time Travel. When no family is left the job writes
nothing and so deletes nothing: the last backups stay until somebody deletes them with
`npx wrangler kv key delete backup-YYYY-MM-DD.json --binding BACKUPS --remote`.

## Once, before the first deploy

1. `npx wrangler kv namespace create BACKUPS`, and the same with `--env preview` for the preview.
2. Put the two ids in `wrangler.jsonc`, in place of the all-zero ones.

## Check that it works

```sh
npx wrangler login                        # once, or export the token of deploy.md
npm run backup:list -- --from remote      # date, rows, size, last migration
```

This is the check to trust: do it every two weeks, well before the 30 backups have all been replaced. The last date must be
today or yesterday, and rows and size must not have dropped without a reason (the shopping list loses its old rows by itself).
There is no alert. The other signs, in the Cloudflare dashboard:

| Where | What it shows |
| --- | --- |
| Worker, Settings, Trigger Events, View events | The latest runs, failed ones included |
| Worker, Logs (a few days) | `backup saved: <key>, <rows> rows, <bytes> bytes`, or `backup failed: <error>`. `old backups not deleted` alone is harmless: the next run tries again. No personal data |

`backup skipped: there is no family` means that the database is empty: then no backup is written, so that the good ones are not
pushed out. Old backups are deleted only after a new one is saved: if the job stops, the last ones stay.
A run stopped for using too much CPU writes no line of its own: it only shows in the events, and as a missing date.

## How much fits

Limits read on 2026-12-26 in the Cloudflare documentation, free plan:

| Limit | Value | Here |
| --- | --- | --- |
| CPU of a cron run | 10 ms | The first one to be reached, see below |
| KV value | 25 MiB | The largest possible backup |
| KV storage of the account | 1 GB | 30 backups of up to about 33 MB |
| KV writes, deletions and lists | 1,000 of each a day | One of each a day |
| D1 queries of a run | 1,000 (50 in older versions of the page); a batch counts as one | 2 batches, 23 statements |
| D1 rows written a day | 100,000, indexes included | Only a restore: 2 to 4 for each row, so about 30,000 rows a day |
| D1 string | 2 MB | Tables are read in pieces of 0.5 MB |
| Cron triggers of the account | 5 | 2, one per environment |

SQLite writes the JSON, outside the CPU time of the Worker, which only joins the pieces. The same work takes about 2 ms per MB in
Node on a development machine; it has not been measured on Cloudflare. Count on 2 MB, about 10,000 rows or 3,000 shared
expenses, and look at the size in the log. When it goes past that, or runs start to fail, the job needs to be split or the plan changed.

## Go back up to 7 days: D1 Time Travel

For a recent mistake this is quicker than a backup and loses less. It goes back in the same database, **and brings back every
access of that moment**: members removed since, devices logged out, invites already used or cancelled, old calendar links, and
the recovery email of a creator removed since, which step 2 does not delete.
The clean-up is part of it, not an option.

These commands are about production. For the preview put `CLOUDFLARE_ENV=preview` before **every** one of them, as in `deploy.md`,
and in step 1 write `kinnook-preview`.

1. Have the command of step 2 ready, then go back. The time is in UTC:
   ```sh
   npx wrangler d1 time-travel restore kinnook --timestamp 2026-12-26T10:00:00Z
   ```
   Write the `database_name` of `wrangler.jsonc`, not `DB`: the command repeats what you wrote when it asks for confirmation, and
   `DB` would not say which one it is. Go on **only if it says `restored back to bookmark`**; after an error, try again first.
   After a "no" nothing has changed, and step 2 would log out the whole family for nothing: so never join the two with `&&`,
   since wrangler reports success also after a "no". Note the last bookmark it prints: it undoes the step.
2. At once, because until then the old accesses work:
   ```sh
   npm run backup:revoke-access -- --to remote
   ```
   It must say that no device, invite or calendar link has access to the remote database **of production** any more. If it does
   not, run it again until it does.
3. If a migration was applied after that moment: `npm run deploy`, which applies it again.
4. Go on with "Let the family back in".

## Restore a backup

When the database is gone or the mistake is older. A backup is only restored into an **empty** database with the same migrations
as the backup; the command refuses any other and changes nothing. Run everything from the repository root, on the version of
Kinnook in use. `--from` is where the backup is, `--to` the database to fill. For the preview put `CLOUDFLARE_ENV=preview` before every
command, as in `deploy.md`; every `backup:` command says which environment it worked on.

1. `npm run backup:list -- --from remote`, and choose a date. If its migration is not the last one in `migrations/`, read
   "An older backup" first.
2. `npx wrangler d1 create kinnook-2` (any new name). Put its name and id in `wrangler.jsonc`, in place of the old ones.
   Keep the old database until the end.
3. `npx wrangler d1 migrations apply DB --remote`
4. `npm run backup:restore -- <YYYY-MM-DD> --from remote --to remote`. It prints the rows of each table, after checking that they
   are all there. On a local database all the rows are written or none. Wrangler says the same of a remote one, but nobody has
   tried yet: rehearse it on the preview. After an error or an interruption, start again from a new database.
5. `npm run deploy` (`deploy.md`): from here on the app uses the new database. Commit the new id.
6. Go on with "Let the family back in".
7. When everybody is in and the data is right, delete the old database, which still has all the data:
   `npx wrangler d1 delete <old name>`. It cannot be undone.

While it loads, the rows are in the clear in `restore.sql`, in a `kinnook-restore-...` folder of the temporary folder of the
computer. It is deleted at the end, after an error and after Ctrl-C; if the computer or the process is killed, delete it by hand.

### An older backup

A later migration can move or change data, so it has to run on the restored rows: a backup is loaded **before** the migrations
that came after it. The command names the last migration of both. Then:

1. Move the files of `migrations/` that come after the migration of the backup out of the folder.
2. Do steps 3 and 4.
3. Put the files back (`git status` shows no change in `migrations/`) and repeat step 3: the rest runs on the data.

If it answers that a table is unknown, that table no longer exists in this version: do steps 3 and 4 from a checkout of the version of that
time, with the new id in its `wrangler.jsonc`, then go back to the current one.

## Let the family back in

No device has access now, by design; who created a family can already come back with a code by email. The order matters: removing a member cancels all the invites not used yet.

1. Open `/recupero/installazione` with the recovery secret and let **only yourself** in.
2. **Remove again who was removed after that moment**: they are back among the members, and who had
   created the family can enter with a code by email until you do.
3. From `/recupero/installazione`, send each of the others a link.
4. Each member creates the calendar link again and connects their calendar to it.
5. Whatever was done after that moment is missing: tell the family, so that they add it again.

## Only look into a backup

Without touching what is online, restore it on your computer: `--from remote --to local`, after the first two commands of the
rehearsal below. Delete `.wrangler/state` afterwards: it has the data of the family.

## Rehearsal

The steps, all on one computer. They **delete the local test data**.

```sh
rm -rf .wrangler/state/v3/d1       # an empty database; the local backups are in another folder
npm run db:migrate
npm run dev                        # create a family and add something in every section
curl "http://localhost:5173/cdn-cgi/local/scheduled?format=json"     # in another terminal: runs the job, only in development
```

Stop `npm run dev`, then lose the database and get it back:

```sh
npm run backup:list -- --from local
rm -rf .wrangler/state/v3/d1
npm run db:migrate
npm run backup:restore -- <YYYY-MM-DD> --from local --to local
npm run dev                        # everything is there; enter with /recupero/installazione
```

### 2026-12-26, local D1 and local KV, invented data

- Job: `{"outcome":"ok"}`, log `backup saved: backup-2026-12-26.json, 87 rows, 14254 bytes`.
- Restore refused into the database still full ("not empty"), and into the new one before the migrations ("Tables are missing").
- Restore into the empty one: 1 family, 3 members, 20 items, 1 weekly event with 2 members, 12 expenses with 36 shares, 4 recipes
  with 8 ingredients.
- `GET /me`, `/items`, `/events`, `/expenses`, `/balances` (transfers included) and `/recipes` answered exactly as before the loss.
- The old session got 401 and the old calendar link 404; a link from `/recovery` let the member in, and a new calendar link worked.

Same day, after the review, on the version with migration 0006:

- Time Travel exists only on Cloudflare, so it was imitated by putting back an earlier copy of the local database. A removed member's cookie,
  their calendar link and a cancelled invite worked again (200); after `backup:revoke-access` they were refused (401, 404, 404).
- A backup made at migration 0005 was refused by a database at 0006 ("The backup is older than the database"). Loaded as in
  "An older backup", its expense got `version` 1 from migration 0006.
- Ctrl-C while the rows were loading left no file in the temporary folder.

Still to be rehearsed on Cloudflare, once there is access: the cron trigger itself, its CPU time, Time Travel, and
`--remote`, all or none included.
