import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';

let visit: { id?: string } = {};

export function resetVisit() {
  visit = {};
}

// Bind asynchronous work before its first await, even before the first event.
export function currentVisit() {
  const owner = visit;
  return {
    track: (event: ProductEvent, startedAt?: number) => {
      if (owner === visit) track(event, startedAt);
    },
    reportFailure: (operation: Operation, error: unknown) => {
      if (owner === visit) reportFailure(operation, error);
    },
  };
}

// Only this module constructs properties. Never forward an app object, URL or message.
async function capture(event: string, properties: Record<string, unknown>) {
  const token = process.env.EXPO_PUBLIC_POSTHOG_TOKEN?.trim();
  const region = process.env.EXPO_PUBLIC_POSTHOG_REGION;
  if (!token?.startsWith('phc_') || (region !== 'us' && region !== 'eu')) return;

  visit.id ??= randomUUID();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    await fetch(`https://${region}.i.posthog.com/i/v0/e/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
      body: JSON.stringify({
        api_key: token,
        distinct_id: visit.id,
        event,
        timestamp: new Date().toISOString(),
        properties: {
          $process_person_profile: false,
          $geoip_disable: true,
          platform: Platform.OS,
          app_version: Constants.expoConfig?.version,
          ...properties,
        },
      }),
    });
  } finally {
    clearTimeout(timer);
  }
}

const screens = new Map([
  ['(auth)/login', 'login'],
  ['(auth)/packs', 'packs'],
  ['(tabs)', 'feed'],
  ['(tabs)/create', 'create'],
  ['(tabs)/history', 'history'],
  ['(tabs)/groceries', 'groceries'],
  ['(tabs)/profile', 'profile'],
  ['quest/[id]', 'quest_detail'],
]);

export function trackScreen(route: string) {
  const name = screens.get(route);
  if (name) void capture('$screen', { $screen_name: name }).catch(() => {});
}

type ProductEvent = 'app_opened' | 'session_ready'
  | 'walk_started' | 'walk_ended' | 'pack_created' | 'pack_joined'
  | 'quest_creation_synced' | 'quest_completion_synced'
  | 'quest_created' | 'quest_completed' | 'quest_creation_queued' | 'quest_completion_queued';

export function track(event: ProductEvent, startedAt?: number) {
  const duration_ms = startedAt === undefined ? undefined : Math.max(0, Date.now() - startedAt);
  void capture(event, { duration_ms }).catch(() => {});
}

type Operation = 'render' | 'create_quest' | 'complete_quest'
  | 'start_walk' | 'end_walk' | 'create_pack' | 'join_pack' | 'load_quests'
  | 'replay_create_quest' | 'replay_complete_quest';

export function reportFailure(operation: Operation, error: unknown) {
  const type = error instanceof TypeError ? 'TypeError'
    : error instanceof RangeError ? 'RangeError'
    : error instanceof ReferenceError ? 'ReferenceError' : 'Error';
  void capture('$exception', {
    operation,
    $exception_fingerprint: `${operation}:${type}`,
    $exception_list: [{
      type,
      value: `${operation} failed`,
      mechanism: { handled: true, synthetic: true },
    }],
  }).catch(() => {});
}
