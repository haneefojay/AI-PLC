# F12 local readiness • 28 December 2026

Hosted beta remains closed. These results cover a local production web build with
synthetic engineering data, disposable accounts and local mail. No external testers,
real PLCs, paid AI or live error reporting were used.

## Account and onboarding checks

- A new user reviewed the dated local drafts, accepted them and reached the intended
  Projects URL. A version mismatch prevented submission. A conflict during submission
  refreshed the review without repeating the write. Server tests cover history, renewal,
  protected HTTP and WebSocket requests, staff concealment and access to data controls.
- The three steps describe a project, verification and the report. Skip and Finish store
  one browser preference, shared by accounts in that browser. Replay is always available
  on Projects. The tour submits no work. Storage restrictions can make it appear again.
- Settings showed usage and limits beside privacy history. Chromium downloaded a ZIP
  containing acceptance history. Mock responses exercised fresh proof and Retry-After.
  Self-deletion invalidated the session. Explicit confirmation from the Mailpit link
  cancelled the request. After a new login, an administrator scheduled deletion and the
  customer session stopped working. No wait for a real seven-day expiry was involved.
- Production API startup requires an approved pair with two new dates. Follow the
  [release steps](../guides/operations.md#browser-errors-and-policy-changes).
  The public browser error DSN stayed empty. Transport tests use a stub and check that
  messages, stacks, credentials and referrers are excluded.

## Accessibility and browsers

The production route suite ran axe with WCAG 2 A/AA, 2.1 A/AA and 2.2 AA tags.
It checked the 25 routes below at 1440 px light and 1024 px dark, plus the stale policy
review. All 26 tests passed. The separate live staff test passed for 12 console views
at both widths in both themes. The console uses one catch-all route. The suite also
checks staff permissions, session loss and the audit trail.

The first pass flagged inconsistent visible and accessible labels, keyboard scrolling
and link styling. Fixes include stage numbers, ladder comments and pins, organisation
and account controls, focusable overflow regions and persistent link underlines.
The updated ladder snapshots preserve the SVG geometry and values.

The keyboard walkthrough passed in Chromium, Firefox and WebKit on Linux with the
account response delayed by 450 ms. It covered skip navigation, Next, skip, replay
focus, Cancel as the safe default, Escape, focus return and the privacy page at 390 px.
A separate Chromium pass checked the policy tab order and visible focus in captured
views of Projects, Settings and the deletion dialog. These checks used scripted input
and visual inspection. Full manual keyboard coverage across all workflows, physical
Safari and assistive technology remain unverified. A delayed response is only one
slow-network case. Automated results alone cannot establish WCAG conformance.

## Production budgets

Five cache-disabled document loads per route in Chromium against the local production
server, one worker, mocked API responses. LCP is the median buffered paint after fonts
and network idle. Initial JavaScript is the sum of individually gzipped unique external
bootstrap scripts and script preloads in the HTML. It excludes unused legacy nomodule
scripts, later dynamic imports and speculative navigation. These are reproducible local
budgets. They do not estimate hosted latency or field percentiles.

All 25 routes passed. The limit is 2,500 ms and 350 KiB per route, with 500 KiB for
project and run workspaces only. Sizes below round up to the next KiB.

| Route | Median LCP (ms) | Initial JS (KiB gzip) |
| --- | ---: | ---: |
| `/` | 996 | 276 |
| `/sign-in` | 712 | 267 |
| `/sign-up` | 784 | 267 |
| `/forgot-password` | 236 | 266 |
| `/reset-password` | 1216 | 269 |
| `/verify-email` | 792 | 269 |
| `/invitations/accept` | 1044 | 269 |
| `/deletion/cancel` | 1096 | 269 |
| `/mfa-reset` | 828 | 269 |
| `/mfa-reset/cancel` | 1172 | 269 |
| `/terms` | 216 | 245 |
| `/privacy` | 224 | 245 |
| `/projects` | 1208 | 272 |
| `/settings` | 712 | 285 |
| `/settings/organization` | 876 | 284 |
| `/plants` | 904 | 271 |
| `/plants/[plant]` | 1084 | 303 |
| `/playground` | 1052 | 295 |
| `/benchmark` | 1224 | 285 |
| `/targets` | 904 | 270 |
| `/deployments` | 648 | 288 |
| `/projects/[project]` | 1608 | 413 |
| `/projects/[project]/runs/[run]` | 2344 | 413 |
| `/reports/[run]` | 1536 | 333 |
| `/admin/staff` | 1040 | 242 |

## Regression results

The full local Python run passed 2,087 tests. One simulator case
(`test_reading_internal_values_never_changes_the_run[partial]`) measured one late step
against an expectation of zero. The 124 integration tests were outside that selection.
A follow-up `make check` with the Python selection set to the driver, account data,
administration and health files passed all 50, including all 27 driver tests. The timing
assertion was unchanged. The whole Python suite was not repeated. Lint, formatting,
module boundaries, type checks and both contract checks passed. Web unit tests finished
with 1,015 passes and two skips. A separate Chromium regression pass covered 61 tests
including sign-in, hydration, benchmark downloads, staff actions and ladder printing.
Live sign-up, email verification and password reset also passed.

## Reproduction

From the repository root install the locked dependencies and browser engines. Run
the production build first, then reuse it for each separate suite.

```sh
pnpm --filter @aiplc/web exec playwright install --with-deps chromium firefox webkit
pnpm --filter @aiplc/web build
export E2E_SKIP_BUILD=1
pnpm --filter @aiplc/web exec playwright test readiness.spec.ts
F12_BROWSERS=1 pnpm --filter @aiplc/web exec playwright test browsers.spec.ts --workers=1
F12_BUDGETS=1 pnpm --filter @aiplc/web exec playwright test performance.spec.ts --workers=1 --retries=0
```

Use the isolated live CI steps for `admin-console.p13.spec.ts` and `account.p12.spec.ts`.
They need the disposable development seed, staff authenticators, local API, worker and
Mailpit. They change platform state, revoke sessions and request deletion. Keep them
away from shared services.

P12 still needs the [B12 review](b12-local.md), resolution of critical image findings,
hosting and spending approval, final security and licence clearance, approved policy
texts, staged operations checks and an invited tester trial.
