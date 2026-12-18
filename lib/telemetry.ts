import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';

const product = 'trot_n_spot';

function labels() {
  const environment = process.env.EXPO_PUBLIC_POSTHOG_ENVIRONMENT;
  return {
    product,
    platform: Platform.OS,
    environment: environment && ['development', 'preview', 'production', 'test'].includes(environment)
      ? environment : 'unknown',
  };
}

let visit: { id?: string; lastScreen?: string } = {};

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
    logReplay: (operation: ReplayOperation, outcome: 'synced' | 'deferred') => {
      if (owner === visit) diagnostic(operation, outcome, outcome === 'deferred' ? 'network' : undefined);
    },
  };
}

// Only this module constructs properties. Never forward an app object, URL or message.
async function send(path: '/i/v0/e/' | '/i/v1/logs', payload: (id: string, token: string) => object) {
  const token = process.env.EXPO_PUBLIC_POSTHOG_TOKEN?.trim();
  const region = process.env.EXPO_PUBLIC_POSTHOG_REGION;
  if (!token?.startsWith('phc_') || (region !== 'us' && region !== 'eu')) return;

  visit.id ??= `${product}:${randomUUID()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    await fetch(`https://${region}.i.posthog.com${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(path === '/i/v1/logs' ? { Authorization: `Bearer ${token}` } : {}),
      },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
      body: JSON.stringify(payload(visit.id, token)),
    });
  } finally {
    clearTimeout(timer);
  }
}

function capture(event: string, properties: Record<string, unknown>) {
  void send('/i/v0/e/', (id, token) => ({
    api_key: token,
    distinct_id: id,
    event,
    timestamp: new Date().toISOString(),
    properties: {
      ...properties,
      $process_person_profile: false,
      $geoip_disable: true,
      ...labels(),
      app_version: Constants.expoConfig?.version,
    },
  })).catch(() => {});
}

function attributes(fields: Record<string, string>) {
  return Object.entries(fields).map(([key, stringValue]) => ({ key, value: { stringValue } }));
}

const severity = {
  failed: { severityNumber: 17, severityText: 'ERROR' },
  deferred: { severityNumber: 13, severityText: 'WARN' },
  synced: { severityNumber: 9, severityText: 'INFO' },
};

function diagnostic(operation: Operation, outcome: keyof typeof severity, cause?: string) {
  void send('/i/v1/logs', (id) => ({
    resourceLogs: [{
      resource: {
        attributes: attributes({
          'service.name': 'trot-n-spot',
          'service.version': Constants.expoConfig?.version ?? 'unknown',
          platform: Platform.OS,
        }),
      },
      scopeLogs: [{
        scope: { name: 'app' },
        logRecords: [{
          timeUnixNano: `${Date.now()}000000`,
          ...severity[outcome],
          body: { stringValue: `${operation} ${outcome}` },
          attributes: attributes({ ...labels(), operation, outcome, visit_id: id, ...(cause ? { cause } : {}) }),
        }],
      }],
    }],
  })).catch(() => {});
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
  if (name === visit.lastScreen) return;
  visit.lastScreen = name;
  if (name) capture('$screen', { $screen_name: name });
}

type ProductEvent = 'app_opened' | 'session_ready'
  | 'walk_started' | 'walk_ended' | 'pack_created' | 'pack_joined'
  | 'quest_creation_synced' | 'quest_completion_synced'
  | 'quest_created' | 'quest_completed' | 'quest_creation_queued' | 'quest_completion_queued';

export function track(event: ProductEvent, startedAt?: number) {
  const duration_ms = startedAt === undefined ? undefined : Math.max(0, Date.now() - startedAt);
  capture(event, { duration_ms });
}

type ReplayOperation = 'replay_create_quest' | 'replay_complete_quest';
type Operation = ReplayOperation | 'render' | 'create_quest' | 'complete_quest'
  | 'start_walk' | 'end_walk' | 'create_pack' | 'join_pack' | 'load_quests';

function failureCause(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error) {
    switch (error.code) {
      case '42501': return 'permission_denied';
      case '23505': return 'conflict';
      case '23503': return 'missing_reference';
      case 'PGRST116': return 'unexpected_row_count';
    }
  }
  return error instanceof TypeError ? 'TypeError'
    : error instanceof RangeError ? 'RangeError'
    : error instanceof ReferenceError ? 'ReferenceError' : 'Error';
}

export function reportFailure(operation: Operation, error: unknown) {
  const type = failureCause(error);
  diagnostic(operation, 'failed', type);
  capture('$exception', {
    operation,
    $exception_fingerprint: `${product}:${operation}:${type}`,
    $exception_list: [{
      type,
      value: `${operation} failed`,
      mechanism: { handled: true, synthetic: true },
    }],
  });
}
