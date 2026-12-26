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
- Not `sessions`, `invites`, `rate_limits` and the calendar links (`members.ics_token_hash`, `ics_token_lineage`): a restore must
  not bring back an access that was revoked.

## Once, before the first deploy

1. `npx wrangler kv namespace create BACKUPS`, and the same with `--env preview` for the preview.
2. Put the two ids in `wrangler.jsonc`, in place of the all-zero ones.

## Check that it works

```sh
npx wrangler login                        # once, or export the token of deploy.md
npm run backup:list -- --from remote      # the last date must be today or yesterday
```

This is the check to trust: do it once a month. There is no alert. The other signs, in the Cloudflare dashboard:

| Where | What it shows |
| --- | --- |
| Worker, Settings, Trigger Events, View events | The latest runs, failed ones included |
| Worker, Logs (a few days) | `backup saved: <key>, <rows> rows, <bytes> bytes`, or `backup failed: <error>`. No personal data |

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
| D1 queries of a run | 1,000 (50 in older versions of the page); a batch counts as one | 2 batches, 20 statements |
| D1 string | 2 MB | Tables are read in pieces of 0.5 MB |
| Cron triggers of the account | 5 | 2, one per environment |

SQLite writes the JSON, outside the CPU time of the Worker, which only joins the pieces. The same work takes about 2 ms per MB in
Node on a development machine; it has not been measured on Cloudflare. Count on 2 MB, about 10,000 rows or 3,000 shared
expenses, and look at the size in the log. When it goes past that, or runs start to fail, the job needs to be split or the plan changed.

## Restore

For a mistake of the last 7 days, D1 Time Travel is quicker and loses less: `npx wrangler d1 time-travel --help`. It goes back
in the same database, sessions and links included. Use a backup when the database is gone or the mistake is older.

A backup is only restored into an **empty** database that has the migrations; the command refuses any other and changes nothing.
Run everything from the repository root, on the version of Kinnook in use, or a newer one. `--from` is where the backup is,
`--to` the database to fill. For the preview add `--env preview` to the `backup:` and `wrangler` commands, and see `deploy.md` for its deploy.

1. `npm run backup:list -- --from remote`, and choose a date.
2. `npx wrangler d1 create kinnook-2` (any new name). Put its name and id in `wrangler.jsonc`, in place of the old ones.
   Keep the old database until the end.
3. `npx wrangler d1 migrations apply DB --remote`
4. `npm run backup:restore -- <YYYY-MM-DD> --from remote --to remote`. It prints the rows of each table, after checking that they
   are all there. All the rows are written or none.
5. `npm run deploy` (`deploy.md`): from here on the app uses the new database. Commit the new id.
6. Every device is logged out. Open `/recupero` with the recovery secret and send each member a link.
7. Each member creates the calendar link again and connects their calendar to it.
8. Whatever was done after the backup is missing. Above all **remove again who was removed after it**: they are back among the
   members, though with no way in.

To look into a backup without touching what is online, restore it on your computer: `--from remote --to local`, after the first two
commands of the rehearsal below. Delete `.wrangler/state` afterwards: it has the data of the family.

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
npm run dev                        # everything is there; enter with /recupero
```

### 2026-12-26, local D1 and local KV, invented data

- Job: `{"outcome":"ok"}`, log `backup saved: backup-2026-12-26.json, 87 rows, 14254 bytes`.
- Restore refused into the database still full ("not empty"), and into the new one before the migrations ("Tables are missing").
- Restore into the empty one: 1 family, 3 members, 20 items, 1 weekly event with 2 members, 12 expenses with 36 shares, 4 recipes
  with 8 ingredients.
- `GET /me`, `/items`, `/events`, `/expenses`, `/balances` (transfers included) and `/recipes` answered exactly as before the loss.
- The old session got 401 and the old calendar link 404; a link from `/recovery` let the member in, and a new calendar link worked.

Still to be rehearsed on Cloudflare, once there is access: the cron trigger itself, its CPU time, and `--remote`.
