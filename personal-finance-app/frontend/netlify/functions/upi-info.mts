/**
 * GET /api/upi-info
 * Returns UPI payment details for the donation flow.
 *
 * SECURITY: The UPI ID is hardcoded here on the server — it is NEVER
 * in any frontend file, env var, or client-accessible asset.
 * Changing it requires a code commit + Netlify deploy (same access
 * level as owning the entire site). Frontend only receives the value
 * at runtime over HTTPS and cannot be tricked by static-file edits.
 */
import type { Config } from '@netlify/functions';
import { corsPreflight, jsonResponse } from './_shared.mts';

// ── The ONE place the UPI ID exists ──────────────────────────────────
const UPI_ID   = 'pcbzmani-3@okaxis';
const UPI_NAME = 'PanamKasu';
// ─────────────────────────────────────────────────────────────────────

const MAX_UPI_AMOUNT = 1_000_000;
const MAX_NOTE_LEN   = 80;

export default async (req: Request) => {
  const corsOpts = {
    methods: 'GET, OPTIONS',
    headers: { 'Cache-Control': 'no-store' },
  };

  if (req.method === 'OPTIONS') return corsPreflight(req, corsOpts.methods);
  if (req.method !== 'GET') return jsonResponse(req, { error: 'Method not allowed' }, 405, corsOpts);

  const url = new URL(req.url);
  const rawAmount = (url.searchParams.get('amount') ?? '').trim();
  const rawNote   = url.searchParams.get('note') ?? 'Donation to PanamKasu';

  let amountParam: string | undefined;
  if (rawAmount && rawAmount !== '0') {
    const parsed = Number(rawAmount);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > MAX_UPI_AMOUNT) {
      return jsonResponse(req, { error: `Amount must be a positive number up to ₹${MAX_UPI_AMOUNT}` }, 400, corsOpts);
    }
    amountParam = String(Math.round(parsed * 100) / 100);
  }

  const note = rawNote
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_NOTE_LEN) || 'Donation to PanamKasu';

  // Build the UPI intent URL server-side
  const params = new URLSearchParams({
    pa: UPI_ID,
    pn: UPI_NAME,
    cu: 'INR',
    tn: note,
    ...(amountParam ? { am: amountParam } : {}),
  });

  const upiString = `upi://pay?${params.toString()}`;

  return jsonResponse(
    req,
    {
      upiId:     UPI_ID,
      name:      UPI_NAME,
      upiString, // used to generate QR code client-side
      // App-specific deep links (same params)
      deepLinks: {
        gpay:    `gpay://upi/pay?${params.toString()}`,
        phonepe: `phonepe://pay?${params.toString()}`,
        paytm:   `paytmmp://pay?${params.toString()}`,
        generic: upiString,
      },
    },
    200,
    corsOpts,
  );
};

export const config: Config = { path: '/api/upi-info' };
