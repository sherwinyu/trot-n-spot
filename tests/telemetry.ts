// Observe real capture payloads at the network boundary, never a live project.
export function mockTelemetry() {
  const request = jest.spyOn(global, 'fetch');
  beforeEach(() => {
    process.env.EXPO_PUBLIC_POSTHOG_REGION = 'us';
    process.env.EXPO_PUBLIC_POSTHOG_TOKEN = 'phc_test';
    request.mockClear().mockResolvedValue({ ok: true } as Response);
  });
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_POSTHOG_TOKEN;
    delete process.env.EXPO_PUBLIC_POSTHOG_REGION;
  });
  afterAll(() => request.mockRestore());
  const bodies = (path: string) => request.mock.calls
    .filter(([url]) => String(url).endsWith(path))
    .map(([, init]) => JSON.parse(String(init?.body)));
  const events = () => bodies('/i/v0/e/');
  const logs = () => bodies('/i/v1/logs').map(body =>
    body.resourceLogs[0].scopeLogs[0].logRecords[0]);
  return { request, events, logs };
}
