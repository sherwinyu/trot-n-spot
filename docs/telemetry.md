# Product analytics and client health

Use **PostHog Cloud** for product funnels, operation latency and error tracking in
one project. [Pricing](https://posthog.com/pricing) lists **1 million analytics
events and 100,000 exceptions per month** free, with one project and one year
of analytics retention. [Logs](https://posthog.com/docs/logs/pricing) include
10 GB/month free with **14 days** of default retention. Without a card, usage
stops at the free limits. For scale, 500 daily visits × 20 events × 30 days = 300,000
events. No collector to run or second vendor to configure.

## Activation (off by default)

1. For an approved test in the shared project, verify the region and IP
   discard policy with its owners; do not change settings for other products.
   Review [data collection](https://posthog.com/docs/privacy/data-collection),
   consent and store disclosures before any real-user rollout.
2. In a local, synthetic-data environment set `EXPO_PUBLIC_POSTHOG_TOKEN` to
   the **public project token** (`phc_…`, never a personal or secret key) and
   `EXPO_PUBLIC_POSTHOG_REGION` to `us` or `eu`. Restart Metro. Expo embeds
   these in the JS bundle; each build/update needs its own configuration.
   Set `EXPO_PUBLIC_POSTHOG_ENVIRONMENT` to `development`, `preview`, `production`
   or `test` to label the build. Missing or invalid labels become `unknown`.
   This label never enables collection.
   Clearing the token or region and rebundling disables collection. No release
   profile enables this by default.
3. Check Activity while opening the app, starting a walk and creating a quest
   with a test account. Inspect the properties before enabling anything else.
   The automated alternative needs no project and makes no PostHog requests:
   `npx jest --runInBand telemetry useCompleteQuest useJourney offline`.

## What to measure

In the shared project, filter **every** funnel step, trend, exception and log
by `product = trot_n_spot`. Keep `platform` and `environment` as separate
filters. Oryoki uses `product = oryoki` across platforms. Treat untagged
history as unknown, never infer the product from a platform or event name.
Visit IDs and error fingerprints start with `trot_n_spot:`; never identify
or alias visits across products. Logs carry these labels as record attributes.

| Question | PostHog view |
| --- | --- |
| Do visits reach the product? | Funnel: `app_opened` → `session_ready` (includes restored sessions) → `$screen` where `$screen_name = feed`. |
| How do people get into packs? | Count `pack_created` and `pack_joined` after successful RPC responses. |
| Are walk controls used? | Trend `walk_started` and `walk_ended` (successful actions, not unique walk rows). |
| Are quests working? | Trend `quest_created` and `quest_completed` for direct successes. Completion includes promoting a photo comment. Creators and finders are different people, not one funnel. |
| What about offline writes? | Count `quest_creation_synced` and `quest_completion_synced` for successful replays. Never count `quest_creation_queued` or `quest_completion_queued` as successes. |
| Are operations slow? | Plot p95 of `duration_ms` on direct quest and walk actions by platform and app version. This is client waiting time, not walk length. |
| What broke? | In Error Tracking group `$exception` by operation and coarse error type. Investigate any `replay_create_quest` or `replay_complete_quest` failures first: a pending write was dropped. |

## Investigating a failure

In PostHog Logs filter service `trot-n-spot` by `operation` and platform.
Use `visit_id` (the event's anonymous distinct ID) to correlate records with
nearby events. Check `service.version` to isolate a release.

- **ERROR**: a handled operation failed. `cause` distinguishes common database
  failures like permission denial, conflicts and missing references, otherwise
  a coarse JS error class. No backend messages or arbitrary error codes.
- **WARN**: replay deferred on connectivity failure; the write stays queued.
- **INFO**: replay synced. Look for a later success for the same operation;
  this is not proof a specific write succeeded because no record IDs are sent.

The same project settings gate [OTLP logs](https://posthog.com/docs/logs/installation/other)
and analytics. These are explicit diagnostics, not a console or HTTP dump.
An offline warning may itself be undeliverable.

## Boundaries

- The [Capture API](https://posthog.com/docs/api/capture) and
  [manual exception schema](https://posthog.com/docs/error-tracking/installation/manual)
  work across Expo native and web without a native plugin or automatic capture.
  One random in-memory distinct ID per app run, reset on sign-out/account change.
  No person profiles or GeoIP enrichment. Count visits, not unique people or
  cross-device retention. Like any direct HTTP destination, PostHog can see the
  network source IP.
- Fixed event and screen names only. No account, pack or quest identifiers,
  invite codes, coordinates, photos, captions, receipts, URLs, raw errors,
  stacks, console logs or session replay. Errors cover the router boundary,
  pack RPC errors, shared Feed and History loads (`load_quests`), walk and
  quest operations, and permanent replay failures.
  This is not native crash reporting, backend tracing or a full exception log.
- Delivery is best effort, with a five-second timeout and no retries or disk
  storage. Events while offline (especially queued signals) may be lost.
  Replay outcomes are captured separately on reconnect. Counts are directional,
  not an audit trail; analytics never holds up or retries an app mutation.
