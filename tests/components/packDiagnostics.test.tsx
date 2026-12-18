import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import PacksScreen from '@/app/(auth)/packs';
import { mockTelemetry } from '@/tests/telemetry';

const mockRpc = jest.fn();
const mockRefresh = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));
jest.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ packs: [], refreshProfile: mockRefresh }) }));
jest.mock('@/providers/NotificationProvider', () => ({ useNotifications: () => ({}) }));
jest.mock('@/lib/notify', () => ({ notify: jest.fn() }));
jest.mock('expo-router', () => ({ useRouter: () => ({}) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'visit' }));

const { logs, events } = mockTelemetry();

it('distinguishes invite rejection, RPC failure and success without logging the invite or pack', async () => {
  mockRpc.mockResolvedValueOnce({ data: { error: 'private rejection' } })
    .mockResolvedValueOnce({ error: { code: '42501', message: 'private error' } })
    .mockRejectedValueOnce(new Error('private network error'))
    .mockResolvedValueOnce({ data: { pack_name: 'private pack' } });
  render(<PacksScreen />);
  fireEvent.changeText(screen.getByPlaceholderText('Enter 6-letter invite code'), 'ABCDEF');
  for (let i = 1; i <= 4; i++) {
    fireEvent.press(screen.getByText('Join Pack'));
    await waitFor(() => expect(logs()).toHaveLength(i));
  }
  expect(logs().map(record => record.body.stringValue)).toEqual([
    'join_pack rejected', 'join_pack failed', 'join_pack failed', 'join_pack succeeded',
  ]);
  expect(events().map(event => event.event)).toEqual(['$exception', 'pack_joined']);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(logs())).not.toMatch(/private|ABCDEF/);
});
