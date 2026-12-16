import { neon } from '@netlify/neon';
import type { Config } from '@netlify/functions';
import { corsPreflight, jsonResponse } from './_shared.mts';

const MAX_ENDPOINT_LEN = 2048;
const MAX_P256DH_LEN   = 256;
const MAX_AUTH_LEN     = 128;

const TRUSTED_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
]);

const TRUSTED_HOST_SUFFIXES = [
  '.googleapis.com',
  '.push.services.mozilla.com',
  '.notify.windows.com',
  '.push.apple.com',
];

function isTrustedPushEndpoint(raw: string): boolean {
  if (raw.length === 0 || raw.length > MAX_ENDPOINT_LEN) return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (TRUSTED_EXACT_HOSTS.has(host)) return true;
  return TRUSTED_HOST_SUFFIXES.some(suffix => host.endsWith(suffix));
}

export default async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return corsPreflight(req, 'POST, OPTIONS');
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
  }

  let subscription: any;
  try {
    subscription = await req.json();
  } catch {
    return jsonResponse(req, { error: 'Invalid JSON body' }, 400);
  }

  const endpoint = typeof subscription?.endpoint === 'string' ? subscription.endpoint.trim() : '';
  const p256dh   = typeof subscription?.keys?.p256dh === 'string' ? subscription.keys.p256dh.trim() : '';
  const auth     = typeof subscription?.keys?.auth === 'string' ? subscription.keys.auth.trim() : '';

  if (
    !endpoint ||
    !p256dh ||
    !auth ||
    p256dh.length > MAX_P256DH_LEN ||
    auth.length > MAX_AUTH_LEN ||
    !isTrustedPushEndpoint(endpoint)
  ) {
    return jsonResponse(req, { error: 'Invalid push subscription' }, 400);
  }

  try {
    const sql = neon();
    await sql`
      INSERT INTO push_subscriptions (endpoint, p256dh, auth)
      VALUES (${endpoint}, ${p256dh}, ${auth})
      ON CONFLICT (endpoint)
      DO UPDATE SET p256dh = ${p256dh}, auth = ${auth}, is_active = true
    `;

    return jsonResponse(req, { ok: true }, 200);
  } catch (err) {
    console.error('save-subscription error:', err);
    return jsonResponse(req, { error: 'Internal error' }, 500);
  }
};

export const config: Config = {
  path: '/api/push/subscribe',
};
