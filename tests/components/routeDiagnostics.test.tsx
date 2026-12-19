import { render } from '@testing-library/react-native';
import { ErrorBoundary } from '@/app/(tabs)/_layout';
import { shareDiagnostics } from '@/lib/telemetry';
import { mockTelemetry } from '@/tests/telemetry';

jest.mock('expo-router', () => ({ ErrorBoundary: () => null }));
jest.mock('@expo/vector-icons', () => ({}));
jest.mock('@/providers/NotificationProvider', () => ({}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'visit' }));
jest.mock('@/lib/telemetry', () => {
  process.env.EXPO_PUBLIC_TELEMETRY_ENVIRONMENT = 'test';
  process.env.EXPO_PUBLIC_POSTHOG_TOKEN = 'phc_test';
  process.env.EXPO_PUBLIC_POSTHOG_REGION = 'us';
  return jest.requireActual('@/lib/telemetry');
});

const { logs, events } = mockTelemetry();

it('reports screen errors within the opted-in visit without forwarding the message', () => {
  shareDiagnostics(true);
  const retry = jest.fn();
  const screen = render(<ErrorBoundary error={new TypeError('private')} retry={retry} />);
  expect(logs()).toHaveLength(1);
  expect(logs()[0].body.stringValue).toBe('render failed');
  expect(JSON.stringify(logs())).not.toContain('private');
  expect(events()).toEqual([]);
  shareDiagnostics(false);
  screen.rerender(<ErrorBoundary error={new Error('private')} retry={retry} />);
  expect(logs()).toHaveLength(1);
});
