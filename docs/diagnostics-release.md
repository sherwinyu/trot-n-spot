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

## Release gate (not part of a test run)

1. Confirm consent copy, store disclosures, free capacity, Supabase deployment
   access and Android signing/distribution access. Verify that hosted auth
   and schema still support the v3 client. Don't ship outside this scope.
2. Deploy only `trot-telemetry` to the existing Trot n Spot Supabase project.
   Keep gateway JWT checks on. Configure `TROT_TELEMETRY_ENVIRONMENT=production`
   and `TROT_POSTHOG_TOKEN` (US project 825267 public ingestion token) on the
   server. Leave `TROT_PRODUCT_EVENTS` unset: logs only. That separate flag
   requires its own analytics approval, not a logging rollout.
3. Build the next Android version code using the existing production profile
   with `EXPO_PUBLIC_TELEMETRY_ENVIRONMENT=production`. No PostHog token
   or SDK is needed in the app. No OTA, schema migration or iOS change.
4. On the approved production build, check that a signed-in test visit is
   silent by default. Opt in and start a walk. In project 825267 Logs, verify
   service `trot-n-spot`, `product=trot_n_spot`, `platform=android`,
   `environment=production`, `start_walk succeeded`, and a random
   `trot_n_spot:` visit. Inspect the actual stored fields for identifiers
   and IPs. Opt out and end the walk; verify no further records for that visit.
   Stop rollout on unexpected fields, missing receipt, events or excess usage.
5. To stop ingestion without an app update, remove the function's token
   or disable the function. Removing the build flag also hides the switch on
   subsequent builds.

## Local verification only

Run TypeScript and Jest per AGENTS.md, then
`deno test supabase/functions/trot-telemetry/relay_test.ts` (no network
permissions). With the mock Supabase setup in e2e/README.md, run
`EXPO_PUBLIC_TELEMETRY_ENVIRONMENT=test node e2e/run-e2e.js` for two
browser visits with intercepted function requests. These checks are not
proof of production ingestion.
