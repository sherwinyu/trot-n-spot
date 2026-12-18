const mockSync = jest.fn();
const mockPromote = jest.fn();
const mockEnqueue = jest.fn();
const mockRefresh = jest.fn();
const user = { id: 'me' };
jest.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user }) }));
jest.mock('@/providers/SyncProvider', () => ({ useSync: () => ({ refreshPendingCount: mockRefresh }) }));
jest.mock('@/lib/sync', () => ({ syncCompleteQuest: (...args: unknown[]) => mockSync(...args) }));
jest.mock('@/lib/questPhotoComments', () => ({ promotePhotoComment: (...args: unknown[]) => mockPromote(...args) }));
jest.mock('@/lib/offline', () => ({ ...jest.requireActual('@/lib/offline'), enqueue: (...args: unknown[]) => mockEnqueue(...args) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'generated-id' }));
import { act, renderHook } from '@testing-library/react-native';
import { useCompleteQuest } from '../useCompleteQuest';
import { mockTelemetry } from '@/tests/telemetry';
import { resetVisit } from '@/lib/telemetry';

beforeEach(() => jest.resetAllMocks());
const { request, events, logs } = mockTelemetry();

it('does not attribute an in-flight quest to the next visit', async () => {
  mockSync.mockImplementationOnce(async () => resetVisit());
  const { result } = renderHook(() => useCompleteQuest());
  await act(async () => {
    expect(await result.current.completeQuest({ questId: 'q1', photoUri: 'file://photo' }))
      .toEqual({ queued: false });
  });
  expect(request).not.toHaveBeenCalled();
});

it('records a completed quest without its contents even when telemetry is down', async () => {
  request.mockRejectedValue(new Error('Failed to fetch'));
  const { result } = renderHook(() => useCompleteQuest());
  await act(async () => {
    expect(await result.current.completeQuest({
      questId: 'private-id', photoUri: 'file://private', body: 'private caption',
    })).toEqual({ queued: false });
  });
  const [payload] = events();
  expect(payload).toMatchObject({
    event: 'quest_completed', properties: { duration_ms: expect.any(Number) },
  });
  expect(JSON.stringify(payload)).not.toContain('private');
  expect(logs()).toMatchObject([{ severityText: 'INFO', body: { stringValue: 'complete_quest succeeded' } }]);
  expect(JSON.stringify(logs())).not.toContain('private');
  expect(mockEnqueue).not.toHaveBeenCalled();
});

it('queues new completion photos with their caption and stable comment id', async () => {
  mockSync.mockRejectedValue(new Error('Network request failed'));
  const { result } = renderHook(() => useCompleteQuest());
  let outcome;
  await act(async () => {
    outcome = await result.current.completeQuest({ questId: 'q1', photoUri: 'file://photo', commentId: 'draft', body: 'Found it' });
  });
  expect(outcome).toEqual({ queued: true });
  expect(mockEnqueue).toHaveBeenCalledWith({ id: 'q1', type: 'complete_quest', payload: expect.objectContaining({ commentId: 'draft', body: 'Found it', userId: 'me' }) });
  expect(mockRefresh).toHaveBeenCalled();
  expect(events()).toMatchObject([{ event: 'quest_completion_queued' }]);
  expect(logs()).toMatchObject([{ severityText: 'WARN', body: { stringValue: 'complete_quest queued' } }]);
});

it('does not claim an offline promotion has completed or queue another photo upload', async () => {
  mockPromote.mockRejectedValue(new Error('Network request failed'));
  const { result } = renderHook(() => useCompleteQuest());
  let outcome;
  await act(async () => { outcome = await result.current.completeFromComment('q1', 'c1'); });
  expect(outcome).toBeNull();
  expect(result.current.error).toMatch(/reconnect/);
  expect(mockEnqueue).not.toHaveBeenCalled();
  expect(events()).toEqual([]);
  expect(logs()).toMatchObject([{ severityText: 'WARN', body: { stringValue: 'complete_quest offline' } }]);
});

it('reports a rejected completion without copying the backend message', async () => {
  mockPromote.mockRejectedValue(new Error('private rejection'));
  const { result } = renderHook(() => useCompleteQuest());
  await act(async () => { await result.current.completeFromComment('q1', 'c1'); });
  expect(result.current.error).toBe('private rejection');
  expect(events()).toMatchObject([{ event: '$exception', properties: { operation: 'complete_quest' } }]);
  expect(JSON.stringify(events())).not.toContain('private');
  expect(logs()).toMatchObject([{ severityText: 'ERROR', body: { stringValue: 'complete_quest failed' } }]);
  expect(JSON.stringify(logs())).not.toContain('private');
});
