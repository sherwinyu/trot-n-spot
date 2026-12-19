// One small, closed vocabulary shared by the app and the relay. Never forward
// the inbound request, its headers, or user-provided strings to PostHog.
const operations = [
  'load_account', 'load_walk', 'load_quests', 'leave_pack', 'sign_out',
  'start_walk', 'end_walk', 'create_pack', 'join_pack', 'create_quest',
  'complete_quest', 'replay_create_quest', 'replay_complete_quest',
  'sync_reminders', 'render', 'upload_receipt', 'update_quest', 'delete_quest',
  'load_quest_activity', 'add_comment', 'delete_comment', 'toggle_reaction',
] as const;
export type Operation = typeof operations[number];
const successEvents: Partial<Record<Operation, string>> = {
  start_walk: 'walk_started',
  end_walk: 'walk_ended',
  create_pack: 'pack_created',
  join_pack: 'pack_joined',
  create_quest: 'quest_created',
  complete_quest: 'quest_completed',
  replay_create_quest: 'quest_creation_synced',
  replay_complete_quest: 'quest_completion_synced',
};
const outcomes = ['succeeded', 'failed', 'queued', 'synced', 'deferred', 'rejected', 'offline'] as const;
const causes = [
  'network', 'permission_denied', 'conflict', 'missing_reference', 'unexpected_row_count',
  'TypeError', 'RangeError', 'ReferenceError', 'Error',
] as const;

export type Outcome = typeof outcomes[number];
export type Cause = typeof causes[number];

function attributes(values: Record<string, string>) {
  return Object.entries(values).map(([key, stringValue]) => ({ key, value: { stringValue } }));
}

export function payloads(input: unknown, environment: string) {
  if (!input || typeof input !== 'object') return null;
  const { visit, platform, operation, outcome, cause, duration_ms, build } = input as Record<string, unknown>;
  if (environment !== 'production' && environment !== 'test') return null;
  if (build !== environment || (platform !== 'android' && !(platform === 'web' && environment === 'test'))) return null;
  if (typeof visit !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(visit)) return null;
  if (!operations.some(value => value === operation) || typeof operation !== 'string') return null;
  if (!outcomes.some(value => value === outcome) || typeof outcome !== 'string') return null;
  if (cause !== undefined && (!causes.some(value => value === cause) || typeof cause !== 'string')) return null;
  if (typeof duration_ms !== 'number' || !Number.isSafeInteger(duration_ms) || duration_ms < 0 || duration_ms > 3600000) return null;

  const labels = { product: 'trot_n_spot', environment, platform };
  const id = `trot_n_spot:${visit}`;
  const severity = outcome === 'failed' ? 'ERROR'
    : (outcome === 'succeeded' || outcome === 'synced') ? 'INFO' : 'WARN';
  const log = {
    resourceLogs: [{
      resource: { attributes: attributes({ 'service.name': 'trot-n-spot', platform }) },
      scopeLogs: [{
        scope: { name: 'app' },
        logRecords: [{
          timeUnixNano: `${Date.now()}000000`,
          severityNumber: { ERROR: 17, INFO: 9, WARN: 13 }[severity],
          severityText: severity,
          body: { stringValue: `${operation} ${outcome}` },
          attributes: [
            ...attributes({ ...labels, visit_id: id, operation, outcome, ...(cause ? { cause } : {}) }),
            { key: 'duration_ms', value: { intValue: String(duration_ms) } },
          ],
        }],
      }],
    }],
  };

  const event = outcome === 'queued'
    ? (operation === 'create_quest' ? 'quest_creation_queued' : operation === 'complete_quest' ? 'quest_completion_queued' : null)
    : outcome === (operation.startsWith('replay_') ? 'synced' : 'succeeded')
      ? successEvents[operation as Operation] : null;
  return {
    log,
    event: event ? {
      event, distinct_id: id,
      properties: { ...labels, duration_ms, $geoip_disable: true, $process_person_profile: false },
    } : null,
  };
}
