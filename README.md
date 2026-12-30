# SlipSignal · Dispatch desk

**Hosted pilot · use fictional orders only.** The recovered dispatch app has a connected account mode and a separate offline rehearsal. It does not replace the later Mac checkout. Each new account owns a blank desk. A shop name is a label, not an invitation to an existing desk. Passwords need 15–128 characters. Use a unique password: email verification and password recovery are not yet included.

### Vercel + Neon

Import this repository from GitHub at the root, production branch `main`, Node 24.x, Vite. The static client and single Node function share one origin. Use only the dedicated SlipSignal database in the intended team. As its owner, apply `database/runtime.sql` to the empty prepared database once, followed by `database/accounts.sql` once. If the schema/runtime group already exist, **do not repeat** the first step. Only for the newly created `slipsignal_web` login, generate the initial usable password through Neon's protected connection dialog. Never use the owner URL in the app.

Set **SLIPSIGNAL_DATABASE_URL** as a sensitive Production-only environment variable (not VITE_). Use the Neon connection string for `slipsignal_web` on `slipsignal`, TLS required. Keep previews isolated. Never paste secrets in Git, issues or logs. Deploy, check `/api/health` for accounts and the build revision, then check the sign-in page. Missing configuration fails closed. No paid AI calls in hosted mode. Use Git-connected deployments: new pushes to main build production; check the revision and health after each change. Do not point previews at production.

### Repeatable account checks

After npm ci, run `bash scripts/accounts-local.sh` with Node 24, Python 3, OpenSSL and PostgreSQL binaries (pg_config or PG_BINDIR, unprivileged Unix user). This creates and drops its own temporary local test cluster, not a Neon branch. Set ACCOUNT_BROWSER=yes with Playwright Python and CHROMIUM_PATH to exercise registration and logout at two widths. Never use a production connection for tests.

### Run on localhost

With Node 24 and npm installed, run from this directory:

```sh
npm ci
npm run demo
```

Open **http://127.0.0.1:4317** on the machine running the command. This defaults to a local SQLite store. For the browser-only demo use the built `dist/SlipSignal.html`. Only the local server shares changes across devices pointed at the same desk. A file or browser-only preview is not a connected shop. Do not enter real shopper data or expose the server publicly. Keep live provider settings out of client builds.

**Try it:** Open order 1048. Check the existing slip: the buyer's recorded request blocks dispatch. Review the suggested changes, explicitly approve, verify the replacement garment and gift wrap, and try both codes. The old slip must stay invalid. Only the latest can be handed over once.

### Follow the build

Open the portable browser version and select **Run demo** to check the original slip on #1048 without releasing anything. **Progress** shows saved desk counts. Opening it or choosing **Refresh** checks the public GitHub branch. It sends only a public commit-list query without cookies or order details. If offline or rate-limited, it labels the last result or bundled checkpoints. The preview does not install code from GitHub. To include its exact Git revision in a preview build, set `VITE_PREVIEW_REV` to the verified full Git commit ID when building.

[Commit history for this branch](https://github.com/MANASVI011/SlipSignal/commits/demo/dispatch-desk/) · [Verification and remaining checks](PROGRESS.md)

### Print rehearsal · order #1048

Use a fresh fictional desk. Print the **REV 01** packing slip first. It must read **HOLD**. Accept the sample size change, then print **REV 02**. Do not use the same slip twice. Reprinting REV 01 must still show M and TEE-SG-M with **VOID**. REV 02 shows L and TEE-SG-L. A printed status is a snapshot, not permission to hand over anything.

Scan the paper codes with a phone QR reader that reads locally. Enter the codes into **Check slip** on the original desk, not a fresh browser demo. The old code must stop. The new one must also stop until you verify TEE-SG-L and confirm gift wrap. Recheck the old code, then hand over the current code once and try it again. The last check must show **Already dispatched**. If you use different independently opened demo sessions, their order IDs may look alike but their codes and state are separate.

### Verify

Use Python 3, Playwright and Chromium for the browser tests. The print check also needs the Poppler command-line utilities. Run these against sample data only.

```sh
npm run check
npm run evaluate
npm --prefix database ci --ignore-scripts
npm --prefix database test
python3 tests/browser.py
# Optional print rehearsal: add Poppler (pdftotext and pdftoppm) to PATH
python3 tests/printed.py
```

The app suite uses SQLite by default. Optional database tests require a **disposable** PostgreSQL instance only. Never point tests at production or a shared database. Browser checks use Python Playwright, Chromium; see the test source for dependencies. The server and browser versions share dispatch rules, but the demo is not a multi-tenant service. There is no permission to treat a demo as a hosted shop.


A buyer changes their order after the parcel has been packed. How does the person at the pickup desk know which printed slip to trust?

SlipSignal is a packing and handover project for small shops. A recorded change puts the parcel on hold. Staff must confirm the request and check the affected items before dispatch.

## What changed in this demo

When you click **New message**, the desk saves a dispatch hold **before** opening the editor. Failed saves, closing the editor and reloading do not clear a confirmed hold. Resume entry to save the message. An accidental start requires a reason; prior requests remain on hold. A replacement slip still requires a human decision.

**Boundary:** This does not monitor an inbox. No service knows about a request that never reaches it. If the first hold is unconfirmed, stop the physical parcel and notify pickup staff. Browser-only demo data is local to its own browser, not a remote device. Use the server to test independent desks. A shared desk key is not staff authentication.

## Why the revision matters

1. Pack a fictional size M order. Keep the first slip.
2. Record a request for L and a correction back to M.
3. Try the first slip. The size matches, but the packing decision is out of date.
4. Verify the final contents. Only the latest slip should work, and only once.

A message nobody has entered cannot block dispatch. A suggestion is not permission to edit an order, and scanning a code is not permission to release it.

## What's in this branch

The following sections cover database tooling only. The web demo does not use these hosted setup commands. Never set a live database URL in the demo.

## PostgreSQL on Neon

Use Node.js 24. The database tools have a separate lockfile so they can be tested independently of the web app. From the repo root:

```sh
npm --prefix database ci --ignore-scripts
npm --prefix database test
```

The default tests are offline. They never provision anything. Use a new, empty development project for the next steps. Never paste secrets into code, browser variables, logs, tickets or command arguments. Never reuse credentials from another shop.

### Verify an existing project

If the project already has a database named `slipsignal`, do **not** create another one.
Select its direct (not pooled) endpoint. Store the owner's connection URL temporarily in
`NEON_SETUP_URL` in a private, server-side environment. Supply the matching hostname only.
Substitute the actual hostname for the example below.

```sh
npm --prefix database run setup -- --verify ep-example.region.aws.neon.tech
```

This command accepts a direct connection to `slipsignal` or `neondb` on the confirmed
host. It checks the target database, writes to a temporary table, reads the revision
back and rolls the transaction back. It never installs business tables or copies old data.

For a separate **new** development project only: if the target database does not exist,
select the direct `neondb` database as an operator with permission to create databases,
then use `--create` instead. Existing targets with a different owner or disabled
connections are refused. The check does not undo database creation. Remove
`NEON_SETUP_URL` when done. The web server must never use it.

### Prepare database permissions

For a new, dedicated project, run [runtime.sql](database/runtime.sql) once as the
owner in the `slipsignal` database. This creates a private schema called `slipsignal`
and a non-login group called `slipsignal_runtime`. It grants schema usage only,
not table access. It refuses to take over pre-existing names. It does not change
the public schema, other databases, or an existing role.

[verify-runtime.sql](database/verify-runtime.sql) should return exactly one row with
five true values. No row, a false flag or an error is not a pass. Do not run setup
again to repair an existing installation. Check the role and permissions first.

### Connect the server

Use a **separate non-owner login** that inherits only `slipsignal_runtime` and has
no administrative rights. The group is not a credential. Grant only the table
operations required by the reviewed app migrations, explicitly under the private
schema. Keep the login's direct or pooled connection URL in the server secret
`DATABASE_URL` or a private `database/.env.local` for local testing. Never use a
client-side variable. Use `sslmode=require` or `sslmode=verify-full` and optional
`channel_binding=require`. TLS certificate checks are enabled explicitly.

```sh
npm --prefix database run check    # Basic connection only, read-only
npm --prefix database run runtime  # Also check the service login and schema privileges
```

Import `openServerPool` from `database/runtime.mjs` once on the server at startup.
It verifies TLS and the effective login at startup and when a new physical
connection joins the pool. It refuses the owner, unexpected memberships, the wrong
database, a login-enabled or administrative permission group, public access to
the app schema and CREATE in other user schemas. No role or table is changed.
This is not a per-statement permission audit. Drain and restart pools after role
or permission changes; an existing connection is not continuously rechecked.
End the pool on shutdown. Never expose it to the browser.

A successful database check does **not** prove staff sign-in, shop separation, schema compatibility or dispatch correctness. Apply and test the actual application migrations on a non-production branch before connecting a real shop. Do not run app tests against a live database.

## What belongs in Git

Keep source, tests, manifests, lockfiles, migrations and reproducible setup instructions. Keep credentials, shop records, private evidence, dependency folders, build outputs and separate QA archives out. The launch workspace is not the app repository. Removing a local review folder is not a deployment step.

[Neon databases](https://neon.com/docs/manage/databases) · [Database roles](https://neon.com/docs/manage/roles)

### Optional: test fresh database connections locally

With the locked database packages installed, use a non-root shell and PostgreSQL 16+
server binaries on PATH, Node 24, Python 3 and OpenSSL with `-addext` support.
Run `bash tests/runtime-local.sh` from the repository root. It uses loopback only,
temporary credentials and a new PostgreSQL cluster. It verifies a normal app login,
rejects eight permission changes and a second connection with excess permissions,
then verifies recovery. It never takes a database URL. This is not a hosted test.
