import { act, renderHook, waitFor } from '@testing-library/react-native';
import { mockTelemetry } from '@/tests/telemetry';
import { useCreateQuest } from '../useCreateQuest';
import { useQuests } from '../useQuests';

const mockAuth = { user: { id: 'private-user' }, packs: [{ id: 'private-pack' }] };
const mockCreate = jest.fn();
const mockRead = jest.fn();
jest.mock('@/hooks/useAuth', () => ({ useAuth: () => mockAuth }));
jest.mock('@/providers/SyncProvider', () => ({ useSync: () => ({ refreshPendingCount: jest.fn() }) }));
jest.mock('@/lib/location', () => ({ getCurrentLocation: async () => ({ lat: 38.9072, lng: -77.0369 }) }));
jest.mock('@/lib/sync', () => ({ syncCreateQuest: () => mockCreate() }));
jest.mock('@/lib/prefetch', () => ({ prefetchQuestPhotos: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
jest.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({
    select() { return this; }, in() { return this; }, eq() { return this; }, order: mockRead,
  }) },
}));

const { events, logs } = mockTelemetry();

it('distinguishes a fresh feed, an offline refresh and a server error', async () => {
  mockRead.mockResolvedValue({ data: [] });
  const { result } = renderHook(() => useQuests());
  await waitFor(() => expect(result.current.fetchState).toBe('fresh'));
  mockRead.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await act(async () => result.current.refresh());
  expect(result.current.fetchState).toBe('offline');
  mockRead.mockResolvedValueOnce({ error: { code: '42501', message: 'private' } });
  await act(async () => result.current.refresh());
  expect(result.current.fetchState).toBe('error');
  expect(logs().map(record => record.body.stringValue)).toEqual([
    'load_quests succeeded', 'load_quests offline', 'load_quests failed',
  ]);
  expect(events().map(event => event.event)).toEqual(['$exception']);
  expect(JSON.stringify(logs())).not.toContain('private');
});

it('never logs quest contents, IDs, photos or GPS on create, queue or failure', async () => {
  const { result } = renderHook(() => useCreateQuest());
  const input = {
    photoUri: 'file:///private.jpg', packId: 'private-pack', assigneeId: null, description: 'private clue',
  };
  await act(async () => {
    expect((await result.current.createQuest(input))?.queued).toBe(false);
    mockCreate.mockRejectedValueOnce(new Error('Network request failed'));
    expect((await result.current.createQuest(input))?.queued).toBe(true);
    mockCreate.mockRejectedValueOnce(new Error('private failure'));
    expect(await result.current.createQuest(input)).toBeNull();
  });
  expect(logs().map(record => record.body.stringValue)).toEqual([
    'create_quest succeeded', 'create_quest queued', 'create_quest failed',
  ]);
  expect(JSON.stringify(logs())).not.toMatch(/private|file:|38\.9072|77\.0369/);
});
