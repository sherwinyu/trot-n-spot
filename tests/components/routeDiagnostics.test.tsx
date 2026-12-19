import { render } from '@testing-library/react-native';
import { ErrorBoundary } from '@/app/(tabs)/_layout';
import { shareDiagnostics } from '@/lib/telemetry';

jest.mock('expo-router', () => ({ ErrorBoundary: () => null }));
jest.mock('@expo/vector-icons', () => ({}));
jest.mock('@/providers/NotificationProvider', () => ({}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'visit' }));
jest.mock('@/lib/telemetry', () => {
  process.env.EXPO_PUBLIC_TELEMETRY_ENVIRONMENT = 'test';
  return jest.requireActual('@/lib/telemetry');
});

it('reports screen errors within the opted-in visit without forwarding the message', () => {
  const invoke = jest.fn().mockResolvedValue({});
  shareDiagnostics({ invoke });
  const retry = jest.fn();
  const screen = render(<ErrorBoundary error={new TypeError('private')} retry={retry} />);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke.mock.calls[0][1].body).toMatchObject({
    operation: 'render', cause: 'TypeError', outcome: 'failed', visit: 'visit',
  });
  expect(JSON.stringify(invoke.mock.calls)).not.toContain('private');
  shareDiagnostics();
  screen.rerender(<ErrorBoundary error={new Error('private')} retry={retry} />);
  expect(invoke).toHaveBeenCalledTimes(1);
});
