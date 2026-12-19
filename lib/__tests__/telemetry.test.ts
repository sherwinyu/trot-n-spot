const mockInvoke = jest.fn().mockResolvedValue({});
const transport = { invoke: mockInvoke };
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => 'anonymous-visit') }));

const original = process.env.EXPO_PUBLIC_TELEMETRY_ENVIRONMENT;
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

afterEach(() => {
  jest.resetModules();
  mockInvoke.mockClear();
  if (original === undefined) delete process.env.EXPO_PUBLIC_TELEMETRY_ENVIRONMENT;
  else process.env.EXPO_PUBLIC_TELEMETRY_ENVIRONMENT = original;
});

function setup(build: string) {
  process.env.EXPO_PUBLIC_TELEMETRY_ENVIRONMENT = build;
  return require('../telemetry') as typeof import('../telemetry');
}

it('requires an explicitly enabled build and visit', async () => {
  const { shareDiagnostics, operationLog } = setup('');
  expect(shareDiagnostics(transport)).toBe(false);
  operationLog('start_walk')('succeeded');
  await tick();
  expect(mockInvoke).not.toHaveBeenCalled();
});

it('drops earlier work across consent changes and cancels pending sends', async () => {
  const { shareDiagnostics, operationLog } = setup('test');
  const disabled = operationLog('start_walk');
  expect(shareDiagnostics(transport)).toBe(true);
  disabled('succeeded');
  const previous = operationLog('end_walk');
  mockInvoke.mockImplementationOnce((_, { signal }) => new Promise(resolve => signal.addEventListener('abort', resolve)));
  operationLog('create_quest')('failed', { code: '23505', message: 'private', stack: 'file://private' });
  await tick();
  expect(shareDiagnostics()).toBe(false);
  shareDiagnostics(transport);
  previous('succeeded');
  await tick();
  expect(mockInvoke).toHaveBeenCalledTimes(1);
  const [endpoint, { signal, body }] = mockInvoke.mock.calls[0];
  expect(endpoint).toBe('trot-telemetry');
  expect(signal.aborted).toBe(true);
  expect(body).toEqual({
    visit: 'anonymous-visit', build: 'test', platform: expect.any(String),
    operation: 'create_quest', outcome: 'failed', cause: 'conflict', duration_ms: expect.any(Number),
  });
});

it('ignores transport errors without retrying or blocking the app', async () => {
  const { shareDiagnostics, operationLog } = setup('test');
  shareDiagnostics(transport);
  mockInvoke.mockRejectedValueOnce(new Error('private'));
  operationLog('replay_complete_quest')('deferred');
  await tick();
  expect(mockInvoke).toHaveBeenCalledTimes(1);
  expect(mockInvoke.mock.calls[0][1].body.cause).toBe('network');
});

it('binds all mutations in a flush to the visit that began it', async () => {
  const { shareDiagnostics, visitLogger } = setup('test');
  const beforeConsent = visitLogger();
  shareDiagnostics(transport);
  const afterConsent = visitLogger();
  shareDiagnostics(transport);
  beforeConsent('replay_create_quest')('synced');
  afterConsent('replay_complete_quest')('synced');
  await tick();
  expect(mockInvoke).not.toHaveBeenCalled();
});
