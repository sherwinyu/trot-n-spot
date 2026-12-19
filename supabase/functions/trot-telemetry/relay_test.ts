import { strict as assert } from 'node:assert';
import { handle } from './relay.ts';

const config = {
  url: 'https://example.invalid', anonKey: 'fake', environment: 'production',
  token: 'phc_example', events: false,
};
const visit = 'abcabcab-abca-4000-8000-000000000000';

async function exercise(fields = {}, options = {}, authStatus = 200, upstream = 200, quota: unknown = true) {
  const body = JSON.stringify({
    build: 'production', platform: 'android', operation: 'start_walk',
    outcome: 'succeeded', visit, duration_ms: 82, ...fields,
  });
  const request = new Request('https://example.invalid/?secret=private', {
    method: 'POST', body,
    headers: {
      authorization: 'Bearer private', 'x-forwarded-for': '192.0.2.1',
      cookie: 'session=private', 'user-agent': 'private',
    },
  });
  const sent: { url: string; headers: HeadersInit | undefined; body: string }[] = [];
  const response = await handle(request, { ...config, ...options }, async (url, init) => {
    if (url === config.url + '/auth/v1/user') return new Response(null, { status: authStatus });
    if (url === config.url + '/rest/v1/rpc/reserve_trot_diagnostic') {
      assert.equal(init?.body, '{}');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer private');
      if (quota === 'timeout') throw new Error('timeout');
      if (quota === 'missing') return new Response(null, { status: 404 });
      return Response.json(quota);
    }
    assert.equal(init?.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.referrerPolicy, 'no-referrer');
    sent.push({ url: String(url), headers: init.headers, body: String(init.body) });
    return new Response(null, { status: upstream });
  });
  return { status: response.status, sent };
}

Deno.test('disconnect during quota reservation prevents both exports', async () => {
  const controller = new AbortController();
  const request = new Request(config.url, {
    method: 'POST', signal: controller.signal, headers: { authorization: 'Bearer test' },
    body: JSON.stringify({
      build: 'production', platform: 'android', operation: 'start_walk',
      outcome: 'succeeded', visit, duration_ms: 10,
    }),
  });
  const calls: string[] = [];
  const response = await handle(request, { ...config, events: true }, async (url, init) => {
    calls.push(String(url));
    if (calls.length === 1) return new Response(null);
    controller.abort();
    assert.equal(init?.signal?.aborted, true);
    return Response.json(true);
  });
  assert.equal(response.status, 499);
  assert.deepEqual(calls, [config.url + '/auth/v1/user', config.url + '/rest/v1/rpc/reserve_trot_diagnostic']);
});

Deno.test('current app operations export fixed logs only, never pre-login activity', async () => {
  for (const operation of ['upload_receipt', 'add_comment', 'load_quest_activity', 'toggle_reaction', 'sync_reminders']) {
    const { status, sent } = await exercise({ operation, outcome: 'offline', cause: 'network' });
    assert.equal(status, 204);
    assert.equal(sent.length, 1);
    assert.match(sent[0].body, /offline/);
  }
  assert.deepEqual(await exercise({ operation: 'email_sign_in' }), { status: 400, sent: [] });
});

Deno.test('a full or unavailable budget suppresses both logs and optional events', async () => {
  for (const quota of [false, null, 'true', 'timeout', 'missing']) {
    const result = await exercise({}, { events: true }, 200, 200, quota);
    assert.deepEqual(result, { status: quota === false ? 429 : 503, sent: [] });
  }
});

Deno.test('longest diagnostic fields fit the 1 KiB log budget', async () => {
  const { status, sent } = await exercise({
    operation: 'replay_complete_quest', outcome: 'succeeded',
    cause: 'unexpected_row_count', duration_ms: 3600000,
  });
  assert.equal(status, 204);
  assert.equal(sent.length, 1);
  assert.ok(new TextEncoder().encode(sent[0].body).length <= 1024);
});

Deno.test('logging only by default, even for a product milestone', async () => {
  const { sent, status } = await exercise();
  assert.equal(status, 204);
  assert.deepEqual(sent.map(request => request.url), ['https://us.i.posthog.com/i/v1/logs']);
});

Deno.test('both paths rebuild requests without incoming headers, content or identifiers', async () => {
  const { sent, status } = await exercise({
    user_id: 'private', location: 88.1234, message: 'private', photo: 'file://private',
    properties: { $ip: '192.0.2.1' }, product: 'oryoki', stack: 'private',
  }, { events: true });
  assert.equal(status, 204);
  assert.equal(sent.length, 2);
  assert.doesNotMatch(JSON.stringify(sent), /private|192\.0\.2\.1|oryoki|88\.1234|\$ip/);
  assert.deepEqual(sent[0].headers, { 'Content-Type': 'application/json', Authorization: 'Bearer phc_example' });
  assert.deepEqual(sent[1].headers, { 'Content-Type': 'application/json' });
  assert.equal(sent[1].url, 'https://us.i.posthog.com/i/v0/e/');
  const record = JSON.parse(sent[0].body).resourceLogs[0].scopeLogs[0].logRecords[0];
  const event = JSON.parse(sent[1].body);
  assert.equal(record.body.stringValue, 'start_walk succeeded');
  assert.equal(event.event, 'walk_started');
  assert.equal(event.distinct_id, 'trot_n_spot:' + visit);
  assert.equal(event.properties.$geoip_disable, true);
  assert.equal(event.properties.$process_person_profile, false);
  for (const [key, value] of Object.entries({
    product: 'trot_n_spot', platform: 'android', environment: 'production', visit_id: event.distinct_id,
  })) {
    if (key !== 'visit_id') assert.equal(event.properties[key], value);
    assert.ok(record.attributes.some((a: { key: string; value: { stringValue: string } }) =>
      a.key === key && a.value.stringValue === value));
  }
});

Deno.test('never turn a failure or a diagnostic read into analytics', async () => {
  for (const fields of [{ outcome: 'failed', cause: 'conflict' }, { operation: 'load_quests' }]) {
    const result = await exercise(fields, { events: true });
    assert.equal(result.status, 204);
    assert.equal(result.sent.length, 1);
  }
});

Deno.test('invalid, unconfigured and unauthorized inputs fail closed', async () => {
  for (const fields of [
    { operation: 'private' }, { cause: 'private' }, { outcome: 'private' },
    { platform: 'web' }, { build: 'test' }, { visit: 'private' }, { duration_ms: -1 },
    { extra: 'x'.repeat(1024) },
  ]) {
    assert.deepEqual(await exercise(fields), { status: 400, sent: [] });
  }
  assert.deepEqual(await exercise({}, {}, 401), { status: 401, sent: [] });
  assert.deepEqual(await exercise({}, { token: '' }), { status: 503, sent: [] });
  assert.equal((await exercise({}, {}, 200, 429)).status, 502);
});
