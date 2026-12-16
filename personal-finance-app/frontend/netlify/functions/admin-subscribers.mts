/**
 * GET /api/admin-subscribers
 * Returns: subscriber list, donations, monthly token usage, credit alert status.
 * Protected by ADMIN_SECRET env var — must be passed via `x-admin-secret` header only.
 */
import type { Config } from '@netlify/functions';
import { getStore } from '@netlify/blobs';
import { corsPreflight, jsonResponse, safeEqual } from './_shared.mts';

const ADMIN_SECRET = process.env.ADMIN_SECRET ?? '';
const BATCH_SIZE = 20;

async function fetchBlobsInBatches<T>(
  store: ReturnType<typeof getStore>,
  keys: string[],
): Promise<Array<{ key: string; data: T | null }>> {
  const results: Array<{ key: string; data: T | null }> = [];
  for (let i = 0; i < keys.length; i += BATCH_SIZE) {
    const chunk = keys.slice(i, i + BATCH_SIZE);
    const settled = await Promise.all(
      chunk.map(async (key) => ({
        key,
        data: (await store.get(key, { type: 'json' }).catch(() => null)) as T | null,
      })),
    );
    results.push(...settled);
  }
  return results;
}

export default async (req: Request) => {
  const corsOpts = {
    methods: 'GET, OPTIONS',
    allowHeaders: 'Content-Type, x-admin-secret',
    headers: { 'Cache-Control': 'no-store' },
  };

  if (req.method === 'OPTIONS') {
    return corsPreflight(req, corsOpts.methods, corsOpts.allowHeaders);
  }
  if (req.method !== 'GET') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405, corsOpts);
  }

  // Constant-time header-only auth check (never accept secret in query string)
  const secret = req.headers.get('x-admin-secret') ?? '';
  if (!ADMIN_SECRET || !secret || !safeEqual(secret, ADMIN_SECRET)) {
    return jsonResponse(req, { error: 'Unauthorized' }, 401, corsOpts);
  }

  try {
    // ── 1. Subscribers + Donations ────────────────────────────────────────────
    const subStore = getStore('subscriptions');
    const subscribers: any[] = [];
    const donations: any[]   = [];

    for await (const page of subStore.list({ paginate: true })) {
      const keys: string[] = (page.blobs ?? [])
        .map((entry: any) => entry.key as string)
        .filter((k: string) => k !== 'credit-alert' && !k.startsWith('redeemed_'));

      const entries = await fetchBlobsInBatches<any>(subStore, keys);
      const now = Date.now();

      for (const { key, data } of entries) {
        if (!data) continue;

        if (data.type === 'donation' || key.startsWith('donation_')) {
          donations.push({
            email:     data.email ?? null,
            paymentId: data.paymentId,
            amount:    data.amount ?? null,
            createdAt: data.createdAt,
          });
        } else {
          const expiresMs = data.expiresAt ? new Date(data.expiresAt).getTime() : null;
          const email     = data.email ?? (key.includes('@') ? key : null);
          subscribers.push({
            email:        email ?? key,
            plan:         data.plan,
            paymentId:    data.paymentId,
            subscribedAt: data.createdAt,
            expiresAt:    data.expiresAt ?? null,
            amount:       data.amount ?? 99,
            active:       expiresMs ? expiresMs > now : true,
            daysLeft:     expiresMs ? Math.max(0, Math.floor((expiresMs - now) / 86_400_000)) : null,
          });
        }
      }
    }

    subscribers.sort((a, b) =>
      new Date(b.subscribedAt).getTime() - new Date(a.subscribedAt).getTime()
    );
    donations.sort((a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    // ── 2. Monthly token usage ────────────────────────────────────────────────
    const usageStore = getStore('api-usage');
    const months: Record<string, any> = {};
    const usageList = await usageStore.list();
    const usageKeys = usageList.blobs
      .map(entry => entry.key)
      .filter(key => key !== 'credit-alert');

    const [usageEntries, creditAlert] = await Promise.all([
      fetchBlobsInBatches<any>(usageStore, usageKeys),
      usageStore.get('credit-alert', { type: 'json' }).catch(() => null),
    ]);

    for (const { key, data } of usageEntries) {
      if (data) months[key] = data;
    }

    const totalDonated = donations.reduce((sum, d) => sum + (d.amount ?? 0), 0);

    return jsonResponse(
      req,
      {
        totalSubscribers:  subscribers.length,
        activeSubscribers: subscribers.filter(s => s.active).length,
        subscribers,
        donations,
        totalDonated,
        tokenUsage:  months,
        creditAlert: creditAlert ?? { alert: false },
      },
      200,
      corsOpts,
    );
  } catch (err: any) {
    return jsonResponse(req, { error: err?.message ?? 'Internal error' }, 500, corsOpts);
  }
};

export const config: Config = {
  path: '/api/admin-subscribers',
};
