import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import type { Operation, Outcome, Cause } from '@/supabase/functions/trot-telemetry/payload';

const build = process.env.EXPO_PUBLIC_TELEMETRY_ENVIRONMENT;
export const diagnosticsAvailable = build === 'test' || (
  build === 'production' && !__DEV__ && Platform.OS === 'android'
);

type Transport = Pick<typeof import('@/lib/supabase').supabase.functions, 'invoke'>;
let visit: { id: string; controller: AbortController; transport: Transport } | undefined;

export function shareDiagnostics(transport?: Transport) {
  visit?.controller.abort();
  visit = undefined;
  if (transport && diagnosticsAvailable) {
    visit = { id: randomUUID(), controller: new AbortController(), transport };
  }
  return !!visit;
}

function failureCause(error: unknown): Cause {
  if (error && typeof error === 'object' && 'code' in error) {
    switch (error.code) {
      case '42501': return 'permission_denied';
      case '23505': return 'conflict';
      case '23503': return 'missing_reference';
      case 'PGRST116': return 'unexpected_row_count';
    }
  }
  return 'error';
}

// Bind before awaiting. Never capture work started while opted out, and
// never transfer an old visit's outcome across account or consent changes.
export function visitLogger() {
  const owner = visit;
  return (operation: Operation) => bindOperation(operation, owner);
}

export function operationLog(operation: Operation) {
  return bindOperation(operation, visit);
}

function bindOperation(operation: Operation, owner: typeof visit) {
  const start = Date.now();
  return (outcome: Outcome, error?: unknown) => {
    if (!owner || owner !== visit) return;
    const cause = outcome === 'failed' ? failureCause(error)
      : ['queued', 'deferred'].includes(outcome) ? 'network' : undefined;
    const body = {
      build, platform: Platform.OS, visit: owner.id, operation, outcome, cause,
      duration_ms: Math.max(0, Date.now() - start),
    };
    void Promise.resolve().then(async () => {
      if (owner !== visit) return;
      const controller = new AbortController();
      const cancel = () => controller.abort();
      const timeout = setTimeout(cancel, 8000);
      owner.controller.signal.addEventListener('abort', cancel);
      try {
        await owner.transport.invoke('trot-telemetry', { signal: controller.signal, body });
      } finally {
        clearTimeout(timeout);
        owner.controller.signal.removeEventListener('abort', cancel);
      }
    }).catch(() => {});
  };
}
