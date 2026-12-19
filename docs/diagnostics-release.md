# Android 1.0.0 diagnostic backport

This release line targets the Android store build at `c990224` plus the version
code correction to 3 (`5c00342`). That binary has no update runtime or channel.
Changing hosted variables or publishing an update cannot add logging to it.
Use this branch, not main, for a new signed Android build after approval.

## Boundaries

- Profile → Share diagnostics starts a random in-memory visit. It defaults off,
  stops on opt-out, account change, sign-out or restart, and cannot capture
  earlier activity. Pre-login failures and successful logout aren't reported.
- Walk, pack, quest, queue replay and account operations send only fixed
  outcomes, cause categories and elapsed time. Delivery is best effort;
  network failures may be lost. No retries, offline telemetry queue or replay
  of diagnostic data. The existing quest mutation queue is unchanged.
- The client uses the app's signed-in Supabase connection. As with other app
  requests, Supabase sees client connection metadata and verifies the session.
  Review gateway access-log retention and store disclosures before rollout.
- The function constructs fresh [OTLP log](https://posthog.com/docs/logs/installation/other)
  and optional [capture](https://posthog.com/docs/api/capture) requests.
  PostHog sees the relay's egress IP, not the device's. Do not forward client
  headers or use a transparent proxy. Disabling GeoIP on events alone is not
  a transport privacy control. Do not modify the shared project's settings.

## Trot-only quota

Before contacting PostHog, reserve one operation using the authenticated
caller's JWT. An atomic database check allows **120 operations per account**
and **3,000 across the app per UTC day**, including failed delivery attempts.
Changing visit IDs never resets a budget. Each operation sends one log and,
only if separately enabled, at most one product event. Over 31 UTC days
that allows at most 93,000 logs. The longest current fields fit in a 1 KiB
JSON log body (under 91 MiB total). This is not a billing estimate: verify
shared byte headroom and Supabase invocation allowances. This limit does
not cap inbound traffic. Direct RPC calls can spend the caller's allowance
but cannot generate exports or reserve for any other account.

Only a date, daily account digest or total bucket, and count are stored in
the private schema. No counter or digest reaches PostHog. At UTC midnight
the old budget expires. The first reservation of a new day removes stale rows;
the daily 00:05 UTC job cleans up even when idle. A denied reservation (429)
or unavailable counter (503) stops both exports, not the user's operation.

## Release gate (not part of a test run)

1. Confirm consent copy, store disclosures, free capacity, Supabase deployment
   access and Android signing/distribution access. Verify that hosted auth
   and schema still support the v3 client. Don't ship outside this scope.
2. Confirm Supabase Cron is available on the Trot project. Apply only
   `20261219035000_trot_diagnostics_quota.sql` from this branch's migrations;
   do not reconcile unrelated hosted migrations from this older checkout.
   Verify the active `trot-diagnostics-expiry` job in `cron.job`, UTC scheduling
   and successful execution. **Do not enable** if Cron is absent or unhealthy.
3. Deploy only `trot-telemetry` to the existing Trot n Spot Supabase project.
   Keep gateway JWT checks on. Configure `TROT_TELEMETRY_ENVIRONMENT=production`
   and `TROT_POSTHOG_TOKEN` (US project 825267 public ingestion token) on the
   server. Leave `TROT_PRODUCT_EVENTS` unset: logs only. That separate flag
   requires its own analytics approval, not a logging rollout.
4. Build the next Android version code using the existing production profile
   with `EXPO_PUBLIC_TELEMETRY_ENVIRONMENT=production`. No PostHog token
   or SDK is needed in the app. No OTA or iOS change.
5. On the approved production build, check that a signed-in test visit is
   silent by default. Opt in and start a walk. In project 825267 Logs, verify
   service `trot-n-spot`, `product=trot_n_spot`, `platform=android`,
   `environment=production`, `start_walk succeeded`, and a random
   `trot_n_spot:` visit. Inspect the actual stored fields for identifiers
   and IPs. Opt out and end the walk; verify no further records for that visit.
   Stop rollout on unexpected fields, missing receipt, events or excess usage.

## Rollback

Disable the relay or remove its token first, then confirm export has stopped.
Run `supabase/rollback/20261219035000_trot_diagnostics_quota.sql` to remove
only the named job, RPC, cleanup function, counters and private schema.
Verify that the job and RPC are absent. Leave Cron and shared PostHog settings
alone. Removing the app build flag hides the switch on subsequent builds.

## Local verification only

Run TypeScript and Jest per AGENTS.md, `scripts/db-test.sh` on a disposable
local Postgres for quota, permission, expiry and application checks, then
`deno test supabase/functions/trot-telemetry/relay_test.ts` (no network
permissions). With the mock Supabase setup in e2e/README.md, run
`EXPO_PUBLIC_TELEMETRY_ENVIRONMENT=test node e2e/run-e2e.js` for two
browser visits with every diagnostic request returning 429. Walk, quest,
pack and account actions must still work. These checks are not proof of
production ingestion.
