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

Repository setup only. The full application source has not been imported into this branch. This is not a hosted service or a production release.

## What belongs in Git

Keep source, tests, dependency manifests and lockfiles, database migrations, build configuration and reproducible setup instructions together. Use fictional examples. Keep shop records, private receipts, credentials and database connection strings outside Git. Do not commit dependency folders, build outputs or local archives.
