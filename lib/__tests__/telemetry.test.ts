import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { currentVisit, reportFailure, resetVisit, track, trackScreen } from '../telemetry';
import { mockTelemetry } from '@/tests/telemetry';

jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => 'other-visit') }));

const { request, events, logs } = mockTelemetry();

afterEach(() => { delete process.env.EXPO_PUBLIC_POSTHOG_ENVIRONMENT; });

it('logs timed outcomes without analytics or cross-visit attribution', () => {
  resetVisit();
  const pending = currentVisit();
  pending.log('load_quests');
  pending.logFailure('add_comment', { code: 'private-code', message: 'private text' });
  resetVisit();
  pending.log('create_quest', 'queued');
  pending.logFailure('add_comment', new Error());

  expect(events()).toEqual([]);
  expect(logs()).toMatchObject([
    {
      severityText: 'INFO', severityNumber: 9, body: { stringValue: 'load_quests succeeded' },
      attributes: expect.arrayContaining([
        { key: 'product', value: { stringValue: 'trot_n_spot' } },
        { key: 'visit_id', value: { stringValue: 'trot_n_spot:other-visit' } },
        { key: 'duration_ms', value: { intValue: expect.stringMatching(/^\d+$/) } },
      ]),
    },
    {
      severityText: 'ERROR', body: { stringValue: 'add_comment failed' },
      attributes: expect.arrayContaining([{ key: 'cause', value: { stringValue: 'Error' } }]),
    },
  ]);
  expect(JSON.stringify(logs())).not.toContain('private');
});

it('labels events, screens, exceptions and logs consistently in the shared project', () => {
  process.env.EXPO_PUBLIC_POSTHOG_ENVIRONMENT = 'preview';
  const labels = { product: 'trot_n_spot', platform: Platform.OS, environment: 'preview' };
  resetVisit();
  track('walk_started');
  trackScreen('(tabs)');
  reportFailure('render', new Error('private'));
  expect(events()).toMatchObject([
    { event: 'walk_started', properties: labels },
    { event: '$screen', properties: labels },
    { event: '$exception', properties: labels },
  ]);
  expect(logs()[0].attributes).toEqual(expect.arrayContaining(
    Object.entries(labels).map(([key, stringValue]) => ({ key, value: { stringValue } }))
  ));
});

it('does not forward arbitrary environment labels or assume production', () => {
  process.env.EXPO_PUBLIC_POSTHOG_ENVIRONMENT = 'private@example.com';
  reportFailure('load_quests', new Error());
  expect(events()[0].properties.environment).toBe('unknown');
  expect(JSON.stringify(request.mock.calls)).not.toContain('private@example.com');
});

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
  expect(opened).toMatchObject({ event: 'app_opened', distinct_id: 'trot_n_spot:visit-one', timestamp: expect.any(String) });
  expect(failure).toMatchObject({
    api_key: 'phc_test', distinct_id: 'trot_n_spot:visit-one', event: '$exception',
    properties: {
      $process_person_profile: false, $geoip_disable: true,
      $exception_list: [{ type: 'TypeError', value: 'render failed' }],
      $exception_fingerprint: 'trot_n_spot:render:TypeError',
    },
  });
  expect(JSON.stringify(failure)).not.toMatch(/private|secret|sensitive|stack/i);
  expect(next.distinct_id).toBe('trot_n_spot:visit-two');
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
  currentVisit().log('load_quests');
  currentVisit().logFailure('add_comment', new Error());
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
