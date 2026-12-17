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
  const events = () => request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
  return { request, events };
}
