import type { Config } from '@netlify/functions';
import { getStore } from '@netlify/blobs';
import { corsPreflight, getClientIp, hashIp, jsonResponse, safeEqual } from './_shared.mts';

const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY ?? process.env.VITE_FIREBASE_API_KEY ?? '';
const RATE_WINDOW_MS   = 15 * 60 * 1000; // 15 minutes
const RATE_MAX_ATTEMPTS = 5;

const GENERIC_AUTH_ERROR = 'Unable to verify subscription details.';

async function checkRestoreRateLimit(ipHash: string): Promise<boolean> {
  try {
    const store = getStore('rate-limits');
    const key = `restore_${ipHash}`;
    const now = Date.now();
    const existing = (await store.get(key, { type: 'json' }).catch(() => null)) as
      | { count: number; resetAt: number }
      | null;

    if (existing && existing.resetAt > now) {
      if (existing.count >= RATE_MAX_ATTEMPTS) return false;
      await store.setJSON(key, { count: existing.count + 1, resetAt: existing.resetAt });
      return true;
    }
    await store.setJSON(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  } catch {
    return true;
  }
}

/**
 * Verifies a Firebase ID token against Google's Identity Toolkit accounts:lookup endpoint
 * and returns the verified lowercase email if valid and emailVerified === true.
 */
async function verifyFirebaseBearerToken(idToken: string): Promise<string | null> {
  if (!FIREBASE_API_KEY || !idToken || idToken.length > 4096) return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) return null;
    const data: any = await res.json();
    const user = data?.users?.[0];
    if (!user?.email || user.emailVerified !== true) return null;
    return String(user.email).trim().toLowerCase();
  } catch {
    return null;
  }
}

export default async (req: Request) => {
  const corsOpts = {
    methods: 'POST, OPTIONS',
    allowHeaders: 'Content-Type, Authorization',
    headers: { 'Cache-Control': 'no-store' },
  };

  if (req.method === 'OPTIONS') {
    return corsPreflight(req, corsOpts.methods, corsOpts.allowHeaders);
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405, corsOpts);
  }

  // IP-based rate limiting to prevent brute-force & enumeration
  const ipHash = hashIp(getClientIp(req));
  const allowed = await checkRestoreRateLimit(ipHash);
  if (!allowed) {
    return jsonResponse(
      req,
      { error: 'Too many attempts. Please wait a few minutes and try again.' },
      429,
      corsOpts,
    );
  }

  let body: any;
  try { body = await req.json(); }
  catch { return jsonResponse(req, { error: 'Invalid body' }, 400, corsOpts); }

  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const paymentId = typeof body?.paymentId === 'string' ? body.paymentId.trim() : '';

  if (!email || !email.includes('@') || email.length > 254) {
    return jsonResponse(req, { error: GENERIC_AUTH_ERROR }, 400, corsOpts);
  }

  // Require proof of ownership: either a verified Firebase Bearer ID token matching `email`,
  // OR the exact Razorpay `paymentId` from the user's purchase receipt.
  const authHeader = req.headers.get('authorization') ?? '';
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';

  let verifiedByFirebase = false;
  if (bearerToken) {
    const tokenEmail = await verifyFirebaseBearerToken(bearerToken);
    if (tokenEmail && safeEqual(tokenEmail, email)) {
      verifiedByFirebase = true;
    }
  }

  if (!verifiedByFirebase && !paymentId) {
    return jsonResponse(req, { error: GENERIC_AUTH_ERROR }, 401, corsOpts);
  }

  try {
    const store = getStore('subscriptions');
    const record = (await store.get(email, { type: 'json' })) as any;

    if (!record || !record.subscriptionToken) {
      return jsonResponse(req, { error: GENERIC_AUTH_ERROR }, 403, corsOpts);
    }

    if (!verifiedByFirebase) {
      const storedPaymentId = typeof record.paymentId === 'string' ? record.paymentId : '';
      if (!storedPaymentId || !safeEqual(paymentId, storedPaymentId)) {
        return jsonResponse(req, { error: GENERIC_AUTH_ERROR }, 403, corsOpts);
      }
    }

    return jsonResponse(
      req,
      {
        subscriptionToken: record.subscriptionToken,
        plan:              record.plan,
        createdAt:         record.createdAt,
      },
      200,
      corsOpts,
    );
  } catch (e: any) {
    console.error('Blobs read failed:', e);
    return jsonResponse(
      req,
      { error: 'Could not restore subscription. Please try again later.' },
      500,
      corsOpts,
    );
  }
};

export const config: Config = {
  path: '/api/restore-subscription',
};
