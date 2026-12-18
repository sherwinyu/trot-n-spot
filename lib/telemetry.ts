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

export function resetVisit(reason?: 'session_ended') {
  if (reason === 'session_ended') diagnostic('session', 'ended');
  visit = {};
}

// Bind asynchronous work before its first await, even before the first event.
export function currentVisit() {
  const owner = visit;
  const startedAt = Date.now();
  return {
    startedAt,
    track: (event: ProductEvent, startedAt?: number) => {
      if (owner === visit) track(event, startedAt);
    },
    log: (operation: Operation, outcome: LogOutcome = 'succeeded') => {
      if (owner !== visit) return;
      const cause = outcome === 'queued' || outcome === 'offline' ? 'network' : undefined;
      diagnostic(operation, outcome, cause, startedAt);
    },
    logFailure: (operation: Operation, error: unknown) => {
      if (owner === visit) diagnostic(operation, 'failed', failureCause(error), startedAt);
    },
    reportFailure: (operation: ExceptionOperation, error: unknown, since = startedAt) => {
      if (owner === visit) reportFailure(operation, error, since);
    },
    logReplay: (operation: ReplayOperation, outcome: 'synced' | 'deferred', since: number) => {
      if (owner === visit) diagnostic(operation, outcome, outcome === 'deferred' ? 'network' : undefined, since);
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

const info = { severityNumber: 9, severityText: 'INFO' };
const warn = { severityNumber: 13, severityText: 'WARN' };
const severity = {
  failed: { severityNumber: 17, severityText: 'ERROR' },
  deferred: warn,
  queued: warn,
  offline: warn,
  rejected: warn,
  synced: info,
  empty: info,
  ended: info,
  cancelled: info,
  succeeded: info,
};

type LogOutcome = Exclude<keyof typeof severity, 'failed' | 'deferred' | 'synced' | 'ended'>;

function diagnostic(operation: Operation | 'session', outcome: keyof typeof severity, cause?: string, startedAt?: number) {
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
          attributes: [
            ...attributes({ ...labels(), operation, outcome, visit_id: id, ...(cause ? { cause } : {}) }),
            ...(startedAt === undefined ? [] : [
              { key: 'duration_ms', value: { intValue: String(Math.max(0, Date.now() - startedAt)) } },
            ]),
          ],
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
type ExceptionOperation = ReplayOperation | 'render' | 'create_quest' | 'complete_quest'
  | 'start_walk' | 'end_walk' | 'create_pack' | 'join_pack' | 'load_quests';
type Operation = ExceptionOperation | 'load_walk' | 'sync_reminders' | 'leave_pack'
  | 'load_session' | 'load_account' | 'sign_out' | 'upload_receipt'
  | 'google_redirect' | 'google_browser' | 'google_exchange' | 'email_sign_in' | 'email_sign_up'
  | 'update_quest' | 'delete_quest' | 'load_quest_activity' | 'add_comment' | 'delete_comment' | 'toggle_reaction';

// Use only for actions where a resolved promise always means success.
export async function withOperationLog<T>(
  operation: Operation,
  action: () => Promise<T>,
  isOffline?: (error: unknown) => boolean,
): Promise<T> {
  const { log, logFailure } = currentVisit();
  try {
    const result = await action();
    log(operation);
    return result;
  } catch (error) {
    if (isOffline?.(error)) log(operation, 'offline');
    else logFailure(operation, error);
    throw error;
  }
}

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

export function reportFailure(operation: ExceptionOperation, error: unknown, startedAt?: number) {
  const type = failureCause(error);
  diagnostic(operation, 'failed', type, startedAt);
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
