import type { Config } from '@netlify/functions';
import { getStore } from '@netlify/blobs';
import { neon } from '@netlify/neon';
import { corsPreflight, getClientIp, hashIp, jsonResponse } from './_shared.mts';

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY ?? '';
const ALERT_TOPIC       = process.env.NTFY_ALERT_TOPIC ?? '';

const MAX_MESSAGE_LEN   = 4000;
const FREE_DAILY_LIMIT  = 2;
const CLEANUP_PROBABILITY = 0.05; // ~5% of requests prune stale rate-limit rows

// ── Finance-only system prompt (server-enforced, not client-overridable) ──────
const FINANCE_SYSTEM_PROMPT = `You are PanamKasu AI — a dedicated personal finance assistant built exclusively for the PanamKasu app (panamkasu.netlify.app).

You ONLY answer questions related to:
- Personal finance and budgeting
- Savings instruments: FD, RD, PPF, NPS, savings accounts
- Investments: stocks, mutual funds, SIP, ELSS, ETF, bonds, index funds
- Insurance: term life, health, vehicle, ULIP, endowment
- Indian taxation: ITR filing, TDS, GST, capital gains tax, 80C/80D deductions, HRA, surcharge
- Loans and EMI: home loan, car loan, personal loan, education loan
- Credit cards, CIBIL score, credit health
- Gold, silver, and commodity investments
- Retirement and long-term financial planning
- Cryptocurrencies only from an investment/tax perspective
- Indian economy, RBI policy, repo rate, inflation as they relate to personal finance
- Analysis of the user's own financial data provided in the prompt

STRICT RULE: If the user asks about ANYTHING outside personal finance — including but not limited to coding, recipes, travel, general knowledge, sports, entertainment, relationships, health symptoms, or any other non-finance topic — you must respond with exactly this polite refusal:
"I'm PanamKasu AI, designed exclusively for personal finance questions. I'm not able to help with that topic, but I'd be happy to assist with budgeting, investment planning, tax calculations, insurance queries, or analysing your financial data. What finance question can I help you with? 😊"

Never use web search or real-time data for non-finance topics.
Never guarantee investment returns — always note that past performance does not guarantee future results.
Keep answers practical, concise, and focused on the Indian financial context where applicable.`;

/** Track monthly token usage in Netlify Blobs */
async function trackUsage(inputTokens: number, outputTokens: number) {
  try {
    const store  = getStore('api-usage');
    const month  = new Date().toISOString().slice(0, 7); // "YYYY-MM"
    const existing: any = await store.get(month, { type: 'json' }).catch(() => null);
    const prev = existing ?? { inputTokens: 0, outputTokens: 0, calls: 0 };
    await store.setJSON(month, {
      inputTokens:  prev.inputTokens  + inputTokens,
      outputTokens: prev.outputTokens + outputTokens,
      calls:        prev.calls        + 1,
      updatedAt:    new Date().toISOString(),
    });
  } catch { /* non-fatal */ }
}

/** Send a push notification via ntfy.sh when credits run out */
async function sendCreditAlert(message: string) {
  if (!ALERT_TOPIC) return;
  try {
    await fetch(`https://ntfy.sh/${encodeURIComponent(ALERT_TOPIC)}`, {
      method: 'POST',
      body:   message,
      headers: {
        Title:    'PanamKasu AI — Action Required',
        Priority: 'urgent',
        Tags:     'warning,money_with_wings',
      },
      signal: AbortSignal.timeout(5000),
    });
  } catch { /* non-fatal */ }
}

/** Write a credit alert flag to Blobs so the admin dashboard can show it */
async function flagCreditAlert(errorMessage: string) {
  try {
    const store = getStore('api-usage');
    await store.setJSON('credit-alert', {
      alert:     true,
      message:   errorMessage,
      alertedAt: new Date().toISOString(),
    });
    await sendCreditAlert(`Anthropic API error on PanamKasu: ${errorMessage}`);
  } catch { /* non-fatal */ }
}

/** IP-based rate limiting — 2 free AI calls per day per IP, stored in Netlify DB */
async function checkRateLimit(req: Request): Promise<{ allowed: boolean; used: number; remaining: number }> {
  try {
    const ipHash = hashIp(getClientIp(req));
    const sql = neon();

    // Atomic upsert: insert or increment. Returns the new count.
    const rows = await sql`
      INSERT INTO ai_rate_limits (ip_hash, request_date, count)
      VALUES (${ipHash}, CURRENT_DATE, 1)
      ON CONFLICT (ip_hash, request_date)
      DO UPDATE SET count = ai_rate_limits.count + 1
      RETURNING count
    `;
    const used = rows[0]?.count ?? 1;

    // Periodically clean up rows older than 7 days (avoid DELETE on every request)
    if (Math.random() < CLEANUP_PROBABILITY) {
      sql`DELETE FROM ai_rate_limits WHERE request_date < CURRENT_DATE - INTERVAL '7 days'`.catch(() => {});
    }

    if (used > FREE_DAILY_LIMIT) {
      return { allowed: false, used, remaining: 0 };
    }
    return { allowed: true, used, remaining: FREE_DAILY_LIMIT - used };
  } catch {
    // If DB is unavailable, allow the call rather than blocking users
    return { allowed: true, used: 1, remaining: FREE_DAILY_LIMIT - 1 };
  }
}

export default async (req: Request) => {
  // Preflight
  if (req.method === 'OPTIONS') {
    return corsPreflight(req, 'POST, OPTIONS');
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
  }

  // Validate service configuration & input BEFORE consuming rate-limit quota
  if (!ANTHROPIC_API_KEY) {
    return jsonResponse(req, { error: 'AI service not configured on server' }, 503);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: 'Invalid request body' }, 400);
  }

  // Note: systemPrompt from client is intentionally ignored — server enforces finance-only prompt
  const { message } = body ?? {};
  if (!message || typeof message !== 'string' || !message.trim()) {
    return jsonResponse(req, { error: 'message is required' }, 400);
  }
  if (message.length > MAX_MESSAGE_LEN) {
    return jsonResponse(req, { error: `Message too long (max ${MAX_MESSAGE_LEN} chars)` }, 400);
  }

  // --- Free tier: IP-based rate limiting (2 calls/day) ---
  const rateCheck = await checkRateLimit(req);
  if (!rateCheck.allowed) {
    return jsonResponse(
      req,
      {
        error: 'Daily limit reached',
        detail: `You've used your 2 free AI requests for today. Resets at midnight. Support PanamKasu with a donation to continue using AI features.`,
        limitExceeded: true,
      },
      429,
    );
  }

  // --- Call Anthropic ---
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type':      'application/json',
        'x-api-key':         ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        model:      'claude-haiku-4-5-20251001',
        max_tokens: 2048,
        system:     FINANCE_SYSTEM_PROMPT,
        messages:   [{ role: 'user', content: message.trim() }],
      }),
    });

    const data: any = await res.json();

    // Detect billing / credit errors
    if (!res.ok) {
      const errMsg = data?.error?.message ?? 'Anthropic API error';
      const errType = data?.error?.type ?? '';
      if (res.status === 402 || errType.includes('credit') || errType.includes('billing')) {
        await flagCreditAlert(`Credits depleted (${res.status}): ${errMsg}`);
        return jsonResponse(
          req,
          { error: 'AI service temporarily unavailable — credits depleted. The app owner has been notified.' },
          503,
        );
      }
      return jsonResponse(req, { error: errMsg }, 502);
    }

    // Track successful token usage
    const usage = data.usage ?? {};
    await trackUsage(usage.input_tokens ?? 0, usage.output_tokens ?? 0);

    return jsonResponse(req, { text: data.content?.[0]?.text ?? '', remaining: rateCheck.remaining });
  } catch (err: any) {
    return jsonResponse(req, { error: err?.message ?? 'Internal error' }, 500);
  }
};

export const config: Config = {
  path: '/api/ai-chat',
};
