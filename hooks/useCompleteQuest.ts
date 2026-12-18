import { useState, useCallback } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useSync } from '@/providers/SyncProvider';
import { syncCompleteQuest } from '@/lib/sync';
import { enqueue, isNetworkError } from '@/lib/offline';
import * as Crypto from 'expo-crypto';
import { promotePhotoComment } from '@/lib/questPhotoComments';
import { currentVisit } from '@/lib/telemetry';

export function useCompleteQuest() {
  const { user } = useAuth();
  const { refreshPendingCount } = useSync();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const completeQuest = useCallback(async ({
    questId,
    photoUri,
    journeyId,
    commentId = Crypto.randomUUID(),
    body,
  }: {
    questId: string;
    photoUri: string;
    journeyId?: string;
    commentId?: string;
    body?: string;
  }): Promise<{ queued: boolean } | null> => {
    if (!user) {
      setError('Must be signed in');
      return null;
    }

    setLoading(true);
    setError(null);

    const { log, reportFailure, track, startedAt } = currentVisit();
    try {
      const payload = {
        questId,
        userId: user.id,
        journeyId: journeyId ?? null,
        photoUri,
        completedAt: new Date().toISOString(),
        commentId,
        body,
      };

      try {
        await syncCompleteQuest(payload);
        log('complete_quest');
        track('quest_completed', startedAt);
        return { queued: false };
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        await enqueue({ id: questId, type: 'complete_quest', payload });
        await refreshPendingCount();
        log('complete_quest', 'queued');
        track('quest_completion_queued', startedAt);
        return { queued: true };
      }
    } catch (err: any) {
      reportFailure('complete_quest', err);
      setError(err.message ?? 'Failed to complete quest');
      return null;
    } finally {
      setLoading(false);
    }
  }, [user, refreshPendingCount]);

  const completeFromComment = useCallback(async (questId: string, commentId: string, journeyId?: string) => {
    if (!user) return null;
    setLoading(true);
    setError(null);
    const { log, reportFailure, track, startedAt } = currentVisit();
    try {
      await promotePhotoComment(questId, commentId, journeyId);
      log('complete_quest');
      track('quest_completed', startedAt);
      return { queued: false };
    } catch (err: any) {
      const offline = isNetworkError(err);
      if (offline) log('complete_quest', 'offline');
      else reportFailure('complete_quest', err);
      setError(offline ? "You're offline — reconnect to complete with this photo." : err.message ?? 'Could not complete quest');
      return null;
    } finally {
      setLoading(false);
    }
  }, [user]);

  return { completeQuest, completeFromComment, loading, error };
}
