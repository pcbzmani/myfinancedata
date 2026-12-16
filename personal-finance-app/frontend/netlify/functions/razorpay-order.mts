import type { Config } from '@netlify/functions';
import { corsPreflight, jsonResponse } from './_shared.mts';

const RAZORPAY_KEY_ID     = process.env.RAZORPAY_KEY_ID ?? '';
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET ?? '';

const MIN_AMOUNT_PAISE = 100;        // ₹1
const MAX_AMOUNT_PAISE = 10_000_000; // ₹1,00,000

function sanitizeLabel(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 80);
  return cleaned || fallback;
}

export default async (req: Request) => {
  if (req.method === 'OPTIONS') return corsPreflight(req, 'POST, OPTIONS');
  if (req.method !== 'POST') return jsonResponse(req, { error: 'Method not allowed' }, 405);

  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
    return jsonResponse(req, { error: 'Payment service not configured' }, 503);
  }

  let body: any = {};
  try { body = await req.json(); } catch { /* body is optional */ }

  let amount: number;
  let label: string;
  let receipt: string;
  let orderType: 'donation' | 'subscription';

  if (body && body.amount !== undefined && body.amount !== null) {
    if (typeof body.amount !== 'number' || !Number.isFinite(body.amount)) {
      return jsonResponse(req, { error: 'Amount must be a valid finite number in paise' }, 400);
    }
    amount = Math.round(body.amount);
    if (amount < MIN_AMOUNT_PAISE || amount > MAX_AMOUNT_PAISE) {
      return jsonResponse(req, { error: 'Amount must be between ₹1 and ₹1,00,000' }, 400);
    }
    label     = sanitizeLabel(body.label, `Donation ₹${Math.round(amount / 100)}`);
    receipt   = `donation_${Date.now()}`;
    orderType = 'donation';
  } else {
    // Default: ₹99/year subscription
    amount    = 9900;
    label     = '1-year Pro';
    receipt   = `sub_yearly_${Date.now()}`;
    orderType = 'subscription';
  }

  try {
    const auth = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString('base64');
    const res  = await fetch('https://api.razorpay.com/v1/orders', {
      method:  'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      signal:  AbortSignal.timeout(10000),
      body:    JSON.stringify({
        amount,
        currency: 'INR',
        receipt,
        notes: { label, type: orderType },
      }),
    });

    const data: any = await res.json();
    if (!res.ok) {
      return jsonResponse(req, { error: data?.error?.description ?? 'Razorpay order creation failed' }, 502);
    }

    return jsonResponse(req, {
      orderId:  data.id,
      amount:   data.amount,
      currency: data.currency,
      keyId:    RAZORPAY_KEY_ID,
      label,
    });
  } catch (err: any) {
    return jsonResponse(req, { error: err?.message ?? 'Internal error' }, 500);
  }
};

export const config: Config = {
  path: '/api/razorpay-order',
};
