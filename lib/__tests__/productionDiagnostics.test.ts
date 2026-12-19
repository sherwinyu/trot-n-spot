jest.mock('expo-crypto', () => ({ randomUUID: () => 'anonymous-visit' }));
jest.mock('expo-constants', () => ({}));
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));

const direct = jest.spyOn(global, 'fetch').mockResolvedValue({ status: 204 } as Response);
const originalDev = __DEV__;
const originalEnv = process.env;

function setup(build: string, platform = 'android', token = 'phc_test', region = 'us') {
  Object.assign(global, { __DEV__: false });
  process.env = {
    ...originalEnv, EXPO_PUBLIC_TELEMETRY_ENVIRONMENT: build,
    EXPO_PUBLIC_POSTHOG_TOKEN: token, EXPO_PUBLIC_POSTHOG_REGION: region,
  };
  require('react-native').Platform.OS = platform;
  return require('../telemetry') as typeof import('../telemetry');
}

afterEach(() => {
  Object.assign(global, { __DEV__: originalDev });
  process.env = originalEnv;
  jest.resetModules();
  jest.clearAllMocks();
});
afterAll(() => direct.mockRestore());

it.each([
  ['', 'android', 'phc_test', 'us'], ['test', 'android', 'phc_test', 'us'],
  ['production', 'ios', 'phc_test', 'us'], ['production', 'web', 'phc_test', 'us'],
  ['production', 'android', '', 'us'], ['production', 'android', 'phx_invalid', 'us'],
  ['production', 'android', 'phc_test', 'invalid'],
])(
  'stays silent on unsupported release configuration %s / %s', (build, platform, token, region) => {
    const telemetry = setup(build, platform, token, region);
    expect(telemetry.shareDiagnostics(true)).toBe(false);
    telemetry.currentVisit().log('load_account');
    telemetry.track('app_opened');
    expect(direct).not.toHaveBeenCalled();
  },
);

it('only sends opted-in Android logs, never events, content or pre-login work', () => {
  const telemetry = setup('production');
  const before = telemetry.currentVisit();
  before.log('load_quests');
  expect(telemetry.shareDiagnostics(true)).toBe(true);
  before.log('start_walk');
  telemetry.trackScreen('(tabs)');
  telemetry.track('walk_started');
  telemetry.currentVisit().log('email_sign_in');
  telemetry.currentVisit().log('private' as never);
  telemetry.currentVisit().log('load_account', 'private' as never);
  telemetry.currentVisit().logFailure('add_comment', { code: '23505', message: 'private' });
  telemetry.reportFailure('render', new TypeError('private'));
  expect(direct).toHaveBeenCalledTimes(2);
  for (const [url, init] of direct.mock.calls) {
    expect(url).toBe('https://us.i.posthog.com/i/v1/logs');
    expect(init).toMatchObject({
      method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { Authorization: 'Bearer phc_test', 'Content-Type': 'application/json' },
    });
    expect(init?.body).not.toMatch(/private|phc_test|distinct_id|exception_list/);
  }
  const record = JSON.parse(String(direct.mock.calls[0][1]?.body)).resourceLogs[0].scopeLogs[0].logRecords[0];
  expect(record.body.stringValue).toBe('add_comment failed');
  expect(Object.fromEntries(record.attributes.map(({ key, value }: { key: string; value: Record<string, string> }) =>
    [key, value.stringValue ?? value.intValue]))).toEqual({
    product: 'trot_n_spot', visit_id: 'trot_n_spot:anonymous-visit', environment: 'production',
    platform: 'android', operation: 'add_comment', outcome: 'failed', cause: 'conflict',
    duration_ms: expect.stringMatching(/^\d+$/),
  });
});

it('aborts pending calls on revocation and never transfers work to the next visit', () => {
  const telemetry = setup('production');
  telemetry.shareDiagnostics(true);
  const pending = telemetry.currentVisit();
  pending.log('start_walk');
  telemetry.shareDiagnostics(false);
  expect(direct.mock.calls[0][1]?.signal?.aborted).toBe(true);
  telemetry.shareDiagnostics(true);
  pending.log('end_walk');
  telemetry.resetVisit('session_ended');
  telemetry.currentVisit().log('load_account');
  expect(direct).toHaveBeenCalledTimes(1);
});

it('ignores network failures without blocking the action or retrying', async () => {
  const telemetry = setup('production');
  telemetry.shareDiagnostics(true);
  direct.mockRejectedValueOnce(new Error('unavailable'));
  await expect(telemetry.withOperationLog('start_walk', async () => 42)).resolves.toBe(42);
  expect(direct).toHaveBeenCalledTimes(1);
});
