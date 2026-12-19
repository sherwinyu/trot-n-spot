# Android production diagnostics

Version code 3 has no update runtime or channel. Release a new signed Android
App Bundle from reviewed main, not a preview OTA or the v3 backport.

## Boundaries

- Profile → Share diagnostics starts a random in-memory visit. It defaults off,
  stops on opt-out, account change, sign-out or restart, and cannot capture
  earlier activity. Pre-login failures and successful logout aren't reported.
  Revocation aborts pending client calls. The relay cancels work if the gateway
  propagates the disconnect. Already transmitted requests cannot be recalled.
- Walk, pack, quest, conversation, receipt upload, reminder, render, queue
  replay and account operations send only fixed
  outcomes, cause categories and elapsed time. Delivery is best effort;
  network failures may be lost. No retries, offline telemetry queue or replay
  of diagnostic data. The existing quest mutation queue is unchanged.
- The client uses the app's signed-in Supabase connection. As with other app
  requests, Supabase sees client connection metadata and verifies the session.
  Review gateway access-log retention and store disclosures before rollout.
- The function constructs fresh [OTLP log](https://posthog.com/docs/logs/installation/other)
  request. The production entry point hard-disables optional analytics.
  PostHog sees the relay's egress IP, not the device's. Do not forward client
  headers or use a transparent proxy. Disabling GeoIP on events alone is not
  a transport privacy control. Do not modify the shared project's settings.

## Trot-only quota

Before contacting PostHog, reserve one operation using the authenticated
caller's JWT. An atomic database check allows **120 operations per account**
and **3,000 across the app per UTC day**, including failed delivery attempts.
Changing visit IDs never resets a budget. Each operation sends at most one
log. Over 31 UTC days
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
   and schema support the current client, including quest photo comments.
   Check the assigned Google Play submission account, package and track.
2. Confirm Supabase Cron is available on the Trot project. Apply only
   `20261219035000_trot_diagnostics_quota.sql` after comparing hosted history.
   Stop on schema drift; don't blindly push unrelated migrations.
   Verify the active `trot-diagnostics-expiry` job in `cron.job`, UTC scheduling
   and successful execution. **Do not enable** if Cron is absent or unhealthy.
3. Deploy only `trot-telemetry` to the existing Trot n Spot Supabase project.
   Keep gateway JWT checks on. Configure `TROT_TELEMETRY_ENVIRONMENT=production`
   and `TROT_POSTHOG_TOKEN` (US project 825267 public ingestion token) on the
   server. No product events, even if a stale event flag exists.
4. Set `EXPO_PUBLIC_TELEMETRY_ENVIRONMENT=production` in the project's EAS
   production environment only. Do not add a PostHog token to the client.
   On a clean reviewed checkout run `eas build -p android --profile production`.
   Confirm the auto-incremented version code is new in Play, and preserve the
   bump for the next local-version build. No OTA or iOS change.
5. On the approved production build, check that a signed-in test visit is
   silent by default. Opt in and start a walk. In project 825267 Logs, verify
   service `trot-n-spot`, `product=trot_n_spot`, `platform=android`,
   `environment=production`, `start_walk succeeded`, and a random
   `trot_n_spot:` visit. Inspect the actual stored fields for identifiers
   and IPs. Opt out and end the walk; verify no further records for that visit.
   Stop rollout on unexpected fields, missing receipt, events or excess usage.
6. Distinguish Play testing, submission for production review and actual
   availability. The default EAS Submit Android track is not production.

## Rollback

Disable the relay or remove its token first, then confirm export has stopped.
Halt any active Play rollout. A new binary needs a higher version code.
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
