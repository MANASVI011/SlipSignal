# SlipSignal

A buyer changes their order after the parcel has been packed. How does the person at the pickup desk know which printed slip to trust?

SlipSignal is a packing and handover project for small shops. A recorded change puts the parcel on hold. Staff must confirm the request and check the affected items before dispatch.

## Why the revision matters

1. Pack a fictional size M order. Keep the first slip.
2. Record a request for L and a correction back to M.
3. Try the first slip. The size matches, but the packing decision is out of date.
4. Verify the final contents. Only the latest slip should work, and only once.

A message nobody has entered cannot block dispatch. A suggestion is not permission to edit an order, and scanning a code is not permission to release it.

## What's in this branch

This is the database setup and verification package, not the complete application or a hosted release. It does not contain a staff login screen or an approved order schema. Do not point a live shop at it.

## PostgreSQL on Neon

Use Node.js 24. The database tools have a separate lockfile so they can be tested independently of the web app. From the repo root:

```sh
npm --prefix database ci --ignore-scripts
npm --prefix database test
```

The default tests are offline. They never provision anything. Use a new, empty development project for the next steps. Never paste secrets into code, browser variables, logs, tickets or command arguments. Never reuse credentials from another shop.

### Provision once

Skip creation if a dedicated database already exists. Otherwise select the development branch's **direct** endpoint and the default database, neondb. Use a role permitted to create databases. Put its connection string in the temporary operator secret NEON_SETUP_URL, not in the application environment. Supply the hostname alone to confirm the destination. Replace the fictional hostname below.

```sh
npm --prefix database run setup -- --create ep-example.region.aws.neon.tech
```

This creates exactly one database named slipsignal. It never drops or resets an existing database. An existing database must be available and owned by the same role or the command stops. After creation a temporary table is written and checked inside a transaction that is rolled back. No shop records are read. A failed check does not undo database creation. To repeat the test without creating a database:

```sh
npm --prefix database run setup -- --verify ep-example.region.aws.neon.tech
```

Remove the operator secret after setup. The setup command does not create a Neon account, select a plan, copy an old database or install guessed application tables.

### Connect the server

Use a dedicated runtime role and grant it only the app permissions the reviewed migrations need. Store its pooled or direct connection to slipsignal in the server secret DATABASE_URL. For local development, a private database/.env.local file is an alternative. Do not use a VITE_ or NEXT_PUBLIC_ variable. Use a standard Neon URL with sslmode=verify-full or sslmode=require and optional channel_binding=require. Server settings explicitly enable certificate checks.

```sh
npm --prefix database run check
```

The check opens a read-only transaction, checks the encrypted connection and disconnects. The server-side module database/pool.mjs exports serverPool() for application integration. Create one pool per server process, not one per request; close it on shutdown. Never import the administrative setup module from the running server.

A successful database check does **not** prove staff sign-in, shop separation, schema compatibility or dispatch correctness. Apply and test the actual application migrations on a non-production branch before connecting a real shop. Do not run app tests against a live database.

## What belongs in Git

Keep source, tests, manifests, lockfiles, migrations and reproducible setup instructions. Keep credentials, shop records, private evidence, dependency folders, build outputs and separate QA archives out. The launch workspace is not the app repository. Removing a local review folder is not a deployment step.

[Neon databases](https://neon.com/docs/manage/databases) · [Database roles](https://neon.com/docs/manage/roles)
