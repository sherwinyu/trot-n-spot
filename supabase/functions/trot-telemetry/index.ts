import { handle } from './relay.ts';

// Keep Supabase gateway JWT verification enabled. A public anon key alone
// is not consent or authentication; require a current signed-in user too.
Deno.serve((request) => handle(request, {
  url: Deno.env.get('SUPABASE_URL')!,
  anonKey: Deno.env.get('SUPABASE_ANON_KEY')!,
  environment: Deno.env.get('TROT_TELEMETRY_ENVIRONMENT') ?? '',
  token: Deno.env.get('TROT_POSTHOG_TOKEN') ?? '',
  events: Deno.env.get('TROT_PRODUCT_EVENTS') === 'true',
}));
