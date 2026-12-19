# Android diagnostics release

Production sends [OTLP Logs](https://posthog.com/docs/logs/installation/other)
directly to PostHog only after a signed-in user enables **Profile → Share
diagnostics**. Consent and the random visit ID are in memory. Switching off,
changing accounts or signing out cancels pending requests and discards the visit.
This cannot recall logs already received. No analytics or exception events,
relay, server counters, migration or Supabase deployment are needed.

PostHog sees the source IP. The app sends only app version, service, labels,
anonymous visit ID, fixed operation/outcome, severity, timestamp, optional
elapsed time and coarse error category. See [telemetry](telemetry.md).
Delivery is best effort: five seconds, no retries. There is no per-app quota:
usage counts against the same allowance as Oryoki.

## Release gates

1. Check free Logs and Android build capacity, consent and Play Data safety
   disclosures (including IP), signing credentials, package, submission access
   and track. Confirm current app/backend compatibility before distribution.
   Do not change shared project settings. Do not submit the relay-based v4.
2. In Trot n Spot's EAS **production** environment only, configure
   `EXPO_PUBLIC_TELEMETRY_ENVIRONMENT=production`, `EXPO_PUBLIC_POSTHOG_REGION=us`
   and `EXPO_PUBLIC_POSTHOG_TOKEN` with project 825267's public project token
   (`phc_…`). Expo embeds it in the client. Never use a personal API key.
3. On the reviewed checkout run `eas build -p android --profile production`
   without auto-submit. Check the signature, package and new version code;
   preserve the local version bump. Signing is not submission or availability.
4. On the production build, verify a signed-in test visit starts silent.
   Opt in, start a walk and verify **Logs** in project 825267: service
   `trot-n-spot`, `product=trot_n_spot`, `platform=android`,
   `environment=production`, `start_walk succeeded` and a random
   `trot_n_spot:` visit. Inspect the stored fields. Opt out and end the walk;
   verify no subsequent log for that visit. Stop rollout on missing receipt,
   unexpected fields, events or excess usage.

## Rollback

Halt the Play rollout. Remove the telemetry environment and token from the
production build configuration and ship a reviewed replacement with a higher
version code. Changing EAS variables alone does not stop installed versions;
there is no remote kill switch. Do not rotate the shared token.

## Local verification

Run TypeScript and Jest per AGENTS.md. With the local mock setup in e2e/README.md,
run `EXPO_PUBLIC_TELEMETRY_ENVIRONMENT=test node e2e/run-e2e.js`. The test uses
a dummy token and intercepts PostHog with 429 responses. Two users can still
complete walk, quest, pack and account actions. This is not production receipt.
