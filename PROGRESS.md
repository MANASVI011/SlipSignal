# SlipSignal · Pilot progress

This log records this branch only. The earlier desktop phase numbers describe a different checkout; a passing demo is not evidence for everything in that checkout.

- [x] **01 · Runnable pilot** — portable and local-server builds, SQLite and disposable PostgreSQL. Check [the source checkpoint](https://github.com/MANASVI011/SlipSignal/commit/76f3f5ee3e2b61f9b52637656db545418197d065).
- [x] **02 · Hold before writing** — opening a message requires a saved hold; if a later write fails, other dispatch desks cannot hand over the parcel. Check [the hold and its tests](https://github.com/MANASVI011/SlipSignal/commit/a213162a94cce4dc369a022ca83007f4505f5d51).
- [x] **03 · Demonstration and progress** — run the original slip through the real checker, inspect desk totals, and refresh the GitHub history. Browser tests simulate changes in the history and loss of network access. The public branch log, not the browser cache, is the source of truth.
- [x] **04 · Printed slip rehearsal** — after a size change, the old slip could print the replacement SKU. The receipt now uses its own revision and labels hold, packing, void and sent states. In two independent browser sessions, the PDF rehearsal rendered and decoded five 4 × 6 inch sample labels, checked that a superseded code and an unfinished parcel stop dispatch, and confirmed one successful handover only. [Previous checkpoint](https://github.com/MANASVI011/SlipSignal/commit/cf43adf0702175e0ffbd384cbc864da5dbe968aa).

- [x] **05 · Account and hosting code** — sign up, sign in, sign out, seven-day sessions, shop isolation, per-shop orders, restricted PostgreSQL permissions, stale-tab checks and a hosted health route. The isolated SQL and browser tests are separate from the live deployment. A push alone does not prove deployment.

## What counts as a pass

Run the checks in the README. This checkpoint passed 26 tests (including disposable PostgreSQL), type checking, both builds and 7 browser scenarios. In addition, the print rehearsal reads QR codes from rendered PDF pages, not from the source component. A phone and paper are still required. The bundled parser is not a live LLM.

- [ ] **11C · Physical proof.** On a shared test server, use a fictional order. Print the first slip. Change the size, approve, print a replacement and check each packed item. Scan the two papers with a second device and enter their codes on the same desk. The first must stop, the replacement must work once, and a second attempt must stop. Keep the result and any screenshots private.
- [ ] **12A · Candidate comparison.** Verify the later desktop checkout against this code, record its revision, replay the full journey and collect the physical results before closing the candidate.
- [ ] **Production readiness.** Verify staff authentication and shop isolation, real inbox coverage, a final dispatch stop, recovery after connection loss, and the intended hosted database and privacy settings. The browser preview has no live database or inbox.

A message never recorded on the desk cannot stop a pickup automatically. Set the parcel aside and tell dispatch directly if the first hold fails.
