# SlipSignal

A buyer changes their order after the parcel is packed. How does the person at the pickup desk know which printed slip to trust?

SlipSignal is a packing and handover project for small shops. Its core rule is simple: a recorded change puts the parcel on hold. Staff must confirm the request and check the affected items before dispatch.

## Try the idea

1. Pack a fictional order in size M and keep the original slip.
2. Record a buyer's change to L, then a correction back to M.
3. Try the first slip. The size matches, but the packing decision is out of date.
4. Verify the final contents. Only the latest slip should work, and only once.

A message nobody has entered cannot block dispatch. A model suggestion is not permission to edit an order, and scanning a code is not permission to release it.

## Repository status

This branch contains the repository safeguards and an independent PostgreSQL connection check. The complete app source has not been imported. This is not a hosted service or a production release.

## Verify a Neon database

Run the connection check on the server side, not from a browser. It opens a read-only transaction, checks TLS and the current PostgreSQL session, then disconnects. It does not create tables, configure app login or migrate data.

Use Node.js 24 and the server project's locked `pg` package. For a standalone check before the application is imported, run `npm install --no-save --package-lock=false pg@8.23.1` in a disposable copy. The offline tests do not need a password or a database.

```sh
node --test tests/neon-preflight.test.mjs
```

Put the Neon URL for a dedicated development database in a **server-only** environment variable called `DATABASE_URL`. Never type the URL into the command itself. The check accepts a standard Neon endpoint with `sslmode=verify-full` or `sslmode=require`, and optional `channel_binding=require`. It always requests certificate verification. For local use only, a private, untracked `.env.local` file is an alternative.

```sh
node --env-file-if-exists=.env.local scripts/check-neon.mjs
```

A passing live check confirms database access for that environment only. Use a disposable test database for write tests, never the app's live database. Staff sign-in and shop isolation must be tested in the application separately.

## What belongs in Git

Keep source, tests, dependency manifests and lockfiles, database migrations, build configuration and reproducible setup instructions together. Use fictional examples. Keep shop records, private receipts, credentials and database connection strings outside Git. Do not commit dependency folders, build outputs or local archives.
