import { payloads } from './payload.ts';

type Config = { url: string; anonKey: string; environment: string; token: string; events: boolean };

// Gateways can stream the incoming body without a Content-Length header.
async function readBody(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const bytes = new Uint8Array(1024);
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > bytes.length) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, offset);
    offset += value.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0, offset)));
}

export async function handle(request: Request, config: Config, send = fetch) {
  const reply = (status: number) => new Response(null, { status });
  const { url, anonKey, environment, token, events } = config;
  if (request.method !== 'POST') return reply(405);
  if (!token.startsWith('phc_') || !environment) return reply(503);
  const authorization = request.headers.get('authorization');
  if (!authorization) return reply(401);
  if (!request.body) return reply(400);
  const data = payloads(await readBody(request.body).catch(() => null), environment);
  if (!data) return reply(400);
  const signal = (ms: number) => AbortSignal.any([request.signal, AbortSignal.timeout(ms)]);
  if (request.signal.aborted) return reply(499);

  const user = await send(`${url}/auth/v1/user`, {
    headers: { Authorization: authorization, apikey: anonKey },
    redirect: 'error', signal: signal(3000),
  }).catch(() => null);
  if (!user) return reply(502);
  await user.body?.cancel();
  if (!user.ok) return reply(401);
  if (request.signal.aborted) return reply(499);

  // Reserve once for the entire operation, before either PostHog request.
  // A missing migration, timeout or unexpected response must fail closed.
  const reservation = await send(`${url}/rest/v1/rpc/reserve_trot_diagnostic`, {
    method: 'POST', body: '{}',
    headers: { Authorization: authorization, apikey: anonKey, 'Content-Type': 'application/json' },
    redirect: 'error', signal: signal(2000),
  }).catch(() => null);
  if (!reservation?.ok) return reply(503);
  const allowed = await reservation.json().catch(() => null);
  if (allowed !== true) return reply(allowed === false ? 429 : 503);
  if (request.signal.aborted) return reply(499);

  // Terminate client HTTP at the app backend. Start fresh outbound requests,
  // including fresh headers: no client IP, forwarded headers, JWT or cookies.
  const post = (path: string, payload: object, headers: Record<string, string>) =>
    send(`https://us.i.posthog.com${path}`, {
      method: 'POST', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload), signal: signal(4000),
    });
  const requests = [post('/i/v1/logs', data.log, { Authorization: `Bearer ${token}` })];
  if (events && data.event) requests.push(post('/i/v0/e/', { ...data.event, api_key: token }, {}));
  const results = await Promise.allSettled(requests);
  for (const result of results) {
    if (result.status === 'fulfilled') await result.value.body?.cancel();
  }
  return reply(results.every(result => result.status === 'fulfilled' && result.value.ok) ? 204 : 502);
}
