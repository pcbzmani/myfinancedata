import type { Config } from '@netlify/functions';
import { createHmac } from 'crypto';
import { getStore } from '@netlify/blobs';
import { corsPreflight, jsonResponse, safeEqual } from './_shared.mts';

const RAZORPAY_KEY_ID     = process.env.RAZORPAY_KEY_ID     ?? '';
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET ?? '';
const TOKEN_SECRET        = process.env.TOKEN_SECRET        ?? '';

const PLAN_DURATION: Record<string, number> = {
  monthly: 30  * 24 * 60 * 60 * 1000,
  yearly:  365 * 24 * 60 * 60 * 1000,
};

const PLAN_PRICE_PAISE: Record<string, number> = {
  monthly: 4900,
  yearly:  9900,
};

const RAZORPAY_ID_RE = /^(pay|order)_[A-Za-z0-9]+$/;

function buildToken(email: string, plan: string): string {
  const expiry  = Date.now() + (PLAN_DURATION[plan] ?? PLAN_DURATION.yearly);
  const payload = Buffer.from(JSON.stringify({ email, plan, expiry })).toString('base64');
  const sig     = createHmac('sha256', TOKEN_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

async function fetchRazorpayPayment(paymentId: string): Promise<{
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  notes?: Record<string, string>;
} | null> {
  const auth = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString('base64');
  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Basic ${auth}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return null;
  return (await res.json()) as any;
}

export default async (req: Request) => {
  if (req.method === 'OPTIONS') return corsPreflight(req, 'POST, OPTIONS');
  if (req.method !== 'POST') return jsonResponse(req, { error: 'Method not allowed' }, 405);

  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
    return jsonResponse(req, { error: 'Payment service not configured' }, 503);
  }

  let body: any;
  try { body = await req.json(); }
  catch { return jsonResponse(req, { error: 'Invalid body' }, 400); }

  const {
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
    email,
    plan,
    type, // 'donation' | 'subscription'
  } = body ?? {};

  if (
    typeof razorpay_order_id !== 'string' ||
    typeof razorpay_payment_id !== 'string' ||
    typeof razorpay_signature !== 'string' ||
    !RAZORPAY_ID_RE.test(razorpay_order_id) ||
    !RAZORPAY_ID_RE.test(razorpay_payment_id)
  ) {
    return jsonResponse(req, { error: 'Missing or invalid payment fields' }, 400);
  }

  // Constant-time Razorpay HMAC-SHA256 signature verification
  const expected = createHmac('sha256', RAZORPAY_KEY_SECRET)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  if (!safeEqual(expected, razorpay_signature)) {
    return jsonResponse(req, { error: 'Payment verification failed' }, 403);
  }

  // Authoritative server-side verification against Razorpay Payments API
  let payment: Awaited<ReturnType<typeof fetchRazorpayPayment>>;
  try {
    payment = await fetchRazorpayPayment(razorpay_payment_id);
  } catch (err) {
    console.error('Razorpay payment lookup failed:', err);
    return jsonResponse(req, { error: 'Could not verify payment with Razorpay' }, 502);
  }

  if (
    !payment ||
    payment.order_id !== razorpay_order_id ||
    payment.currency !== 'INR' ||
    (payment.status !== 'captured' && payment.status !== 'authorized')
  ) {
    return jsonResponse(req, { error: 'Payment not captured or does not match order' }, 403);
  }

  const verifiedPaise = Number(payment.amount);
  if (!Number.isFinite(verifiedPaise) || verifiedPaise < 100) {
    return jsonResponse(req, { error: 'Invalid payment amount' }, 403);
  }

  const userEmail  = typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '';
  const isDonation = type === 'donation' || payment.notes?.type === 'donation';
  const now        = Date.now();
  const redeemKey  = `redeemed_${razorpay_payment_id}`;

  try {
    const store = getStore('subscriptions');

    // Replay protection: prevent reusing a payment ID across emails or requests
    const alreadyRedeemed = await store.get(redeemKey, { type: 'json' }).catch(() => null);
    if (alreadyRedeemed) {
      return jsonResponse(req, { error: 'Payment has already been processed' }, 409);
    }

    if (isDonation) {
      await store.setJSON(redeemKey, {
        type: 'donation',
        amountPaise: verifiedPaise,
        redeemedAt: new Date(now).toISOString(),
      });
      await store.setJSON(`donation_${razorpay_payment_id}`, {
        type:      'donation',
        email:     userEmail || null,
        paymentId: razorpay_payment_id,
        orderId:   razorpay_order_id,
        amount:    Math.round(verifiedPaise / 100), // authoritative amount in rupees
        createdAt: new Date(now).toISOString(),
      });
      return jsonResponse(req, { success: true, type: 'donation' });
    }

    // Subscription flow — verify paid amount matches or exceeds the selected plan price
    if (!TOKEN_SECRET) {
      return jsonResponse(req, { error: 'Token service not configured' }, 503);
    }

    const resolvedPlan = (typeof plan === 'string' && plan in PLAN_DURATION) ? plan : 'yearly';
    const requiredPaise = PLAN_PRICE_PAISE[resolvedPlan];
    if (verifiedPaise < requiredPaise) {
      return jsonResponse(req, { error: 'Payment amount does not cover selected plan' }, 403);
    }

    const storeKey          = userEmail || razorpay_payment_id;
    const duration          = PLAN_DURATION[resolvedPlan];
    const subscriptionToken = buildToken(userEmail || 'user', resolvedPlan);

    await store.setJSON(redeemKey, {
      type: 'subscription',
      email: userEmail || null,
      plan: resolvedPlan,
      amountPaise: verifiedPaise,
      redeemedAt: new Date(now).toISOString(),
    });

    await store.setJSON(storeKey, {
      subscriptionToken,
      email:     userEmail || null,
      plan:      resolvedPlan,
      paymentId: razorpay_payment_id,
      orderId:   razorpay_order_id,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + duration).toISOString(),
      amount:    Math.round(verifiedPaise / 100),
    });

    return jsonResponse(req, { subscriptionToken, plan: resolvedPlan, email: userEmail, type: 'subscription' });
  } catch (e) {
    console.error('Blobs write failed:', e);
    if (isDonation) return jsonResponse(req, { success: true, type: 'donation' });
    return jsonResponse(req, { error: 'Could not store subscription' }, 500);
  }
};

export const config: Config = {
  path: '/api/razorpay-verify',
};
