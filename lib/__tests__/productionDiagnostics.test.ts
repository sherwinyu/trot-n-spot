jest.mock('expo-crypto', () => ({ randomUUID: () => 'anonymous-visit' }));
jest.mock('expo-constants', () => ({}));
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));

const invoke = jest.fn().mockResolvedValue({});
const direct = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('unexpected direct request'));
const originalDev = __DEV__;
const originalEnv = process.env;

function setup(build: string, platform = 'android') {
  Object.assign(global, { __DEV__: false });
  process.env = {
    ...originalEnv, EXPO_PUBLIC_TELEMETRY_ENVIRONMENT: build,
    EXPO_PUBLIC_POSTHOG_TOKEN: 'phc_test', EXPO_PUBLIC_POSTHOG_REGION: 'us',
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

it.each([['', 'android'], ['test', 'android'], ['production', 'ios']])(
  'stays silent on unsupported release build %s / %s', (build, platform) => {
    const telemetry = setup(build, platform);
    expect(telemetry.shareDiagnostics({ invoke })).toBe(false);
    telemetry.currentVisit().log('load_account');
    telemetry.track('app_opened');
    expect(invoke).not.toHaveBeenCalled();
    expect(direct).not.toHaveBeenCalled();
  },
);

it('only relays opted-in Android operations, never events, content or pre-login work', () => {
  const telemetry = setup('production');
  const before = telemetry.currentVisit();
  before.log('load_quests');
  expect(telemetry.shareDiagnostics({ invoke })).toBe(true);
  before.log('start_walk');
  telemetry.trackScreen('(tabs)');
  telemetry.track('walk_started');
  telemetry.currentVisit().log('email_sign_in');
  telemetry.currentVisit().logFailure('add_comment', { code: '23505', message: 'private' });
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke.mock.calls[0][0]).toBe('trot-telemetry');
  expect(invoke.mock.calls[0][1].body).toEqual({
    visit: 'anonymous-visit', build: 'production', platform: 'android', operation: 'add_comment',
    outcome: 'failed', cause: 'conflict', duration_ms: expect.any(Number),
  });
  expect(direct).not.toHaveBeenCalled();
});

it('aborts pending calls on revocation and never transfers work to the next visit', () => {
  const telemetry = setup('production');
  telemetry.shareDiagnostics({ invoke });
  const pending = telemetry.currentVisit();
  pending.log('start_walk');
  telemetry.shareDiagnostics();
  expect(invoke.mock.calls[0][1].signal.aborted).toBe(true);
  telemetry.shareDiagnostics({ invoke });
  pending.log('end_walk');
  telemetry.resetVisit('session_ended');
  telemetry.currentVisit().log('load_account');
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(direct).not.toHaveBeenCalled();
});

it('ignores relay failures without blocking the action or retrying', async () => {
  const telemetry = setup('production');
  telemetry.shareDiagnostics({ invoke });
  invoke.mockRejectedValueOnce(new Error('unavailable'));
  await expect(telemetry.withOperationLog('start_walk', async () => 42)).resolves.toBe(42);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(direct).not.toHaveBeenCalled();
});
