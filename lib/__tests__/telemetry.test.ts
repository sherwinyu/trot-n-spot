import { randomUUID } from 'expo-crypto';
import { reportFailure, resetVisit, track, trackScreen } from '../telemetry';
import { mockTelemetry } from '@/tests/telemetry';

jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => 'other-visit') }));

const { request, events, logs } = mockTelemetry();

it('sends correlated OTLP diagnostics without the original error or credentials in the body', () => {
  reportFailure('load_quests', { code: '42501', message: 'private@example.com', details: 'secret' });
  expect(request).toHaveBeenCalledWith('https://us.i.posthog.com/i/v1/logs', expect.objectContaining({
    headers: expect.objectContaining({ Authorization: 'Bearer phc_test' }),
    referrerPolicy: 'no-referrer', credentials: 'omit',
  }));
  expect(logs()).toMatchObject([{
    severityText: 'ERROR', severityNumber: 17,
    body: { stringValue: 'load_quests failed' },
    attributes: expect.arrayContaining([
      { key: 'visit_id', value: { stringValue: events()[0].distinct_id } },
      { key: 'cause', value: { stringValue: 'permission_denied' } },
    ]),
  }]);
  expect(String(request.mock.calls.find(([url]) => String(url).endsWith('/logs'))?.[1]?.body))
    .not.toMatch(/private|secret|phc_test/);
});

it('groups sanitized exceptions by operation, not message, within an anonymous visit', () => {
  resetVisit();
  jest.mocked(randomUUID).mockReturnValueOnce('visit-one').mockReturnValueOnce('visit-two');
  process.env.EXPO_PUBLIC_POSTHOG_REGION = 'eu';
  track('app_opened');
  const error = new TypeError('private@example.org file:///secret.jpg');
  error.name = 'custom-sensitive-name';
  reportFailure('render', error);
  resetVisit();
  track('app_opened');

  expect(request).toHaveBeenCalledWith('https://eu.i.posthog.com/i/v0/e/', expect.objectContaining({
    credentials: 'omit', referrerPolicy: 'no-referrer', method: 'POST',
  }));
  const [opened, failure, next] = events();
  expect(opened).toMatchObject({ event: 'app_opened', distinct_id: 'visit-one', timestamp: expect.any(String) });
  expect(failure).toMatchObject({
    api_key: 'phc_test', distinct_id: 'visit-one', event: '$exception',
    properties: {
      $process_person_profile: false, $geoip_disable: true,
      $exception_list: [{ type: 'TypeError', value: 'render failed' }],
      $exception_fingerprint: 'render:TypeError',
    },
  });
  expect(JSON.stringify(failure)).not.toMatch(/private|secret|sensitive|stack/i);
  expect(next.distinct_id).toBe('visit-two');
});

it('deduplicates the same screen only within one visit', () => {
  resetVisit();
  trackScreen('(tabs)');
  trackScreen('(tabs)');
  resetVisit();
  trackScreen('(tabs)');
  expect(events().map(event => event.properties.$screen_name)).toEqual(['feed', 'feed']);
});

it('allows only fixed screen labels and ignores OAuth and unknown routes', () => {
  trackScreen('auth/callback');
  trackScreen('quest/private-id?code=private');
  trackScreen('quest/[id]');
  trackScreen('(tabs)');
  expect(request).toHaveBeenCalledTimes(2);
  expect(events()).toMatchObject([
    { event: '$screen', properties: { $screen_name: 'quest_detail' } },
    { event: '$screen', properties: { $screen_name: 'feed' } },
  ]);
});

it('requires an explicit region and a public project token', () => {
  delete process.env.EXPO_PUBLIC_POSTHOG_TOKEN;
  track('app_opened');
  reportFailure('render', new Error('private'));
  trackScreen('(auth)/login');
  process.env.EXPO_PUBLIC_POSTHOG_TOKEN = 'phx_invalid';
  track('app_opened');
  process.env.EXPO_PUBLIC_POSTHOG_TOKEN = 'phc_test';
  delete process.env.EXPO_PUBLIC_POSTHOG_REGION;
  track('app_opened');
  expect(request).not.toHaveBeenCalled();
});
