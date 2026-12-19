import { useState, useCallback } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useSync } from '@/providers/SyncProvider';
import { syncCompleteQuest } from '@/lib/sync';
import { enqueue, isNetworkError } from '@/lib/offline';
import { operationLog } from '@/lib/telemetry';

export function useCompleteQuest() {
  const { user } = useAuth();
  const { refreshPendingCount } = useSync();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const completeQuest = useCallback(async ({
    questId,
    photoUri,
    journeyId,
  }: {
    questId: string;
    photoUri: string;
    journeyId?: string;
  }): Promise<{ queued: boolean } | null> => {
    if (!user) {
      setError('Must be signed in');
      return null;
    }

    setLoading(true);
    const log = operationLog('complete_quest');
    setError(null);

    try {
      const payload = {
        questId,
        userId: user.id,
        journeyId: journeyId ?? null,
        photoUri,
        completedAt: new Date().toISOString(),
      };

      try {
        await syncCompleteQuest(payload);
        log('succeeded');
        return { queued: false };
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        await enqueue({ id: questId, type: 'complete_quest', payload });
        await refreshPendingCount();
        log('queued');
        return { queued: true };
      }
    } catch (err: any) {
      log('failed', err);
      setError(err.message ?? 'Failed to complete quest');
      return null;
    } finally {
      setLoading(false);
    }
  }, [user, refreshPendingCount]);

  return { completeQuest, loading, error };
}
