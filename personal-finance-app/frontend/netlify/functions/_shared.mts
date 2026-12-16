import { createHash, timingSafeEqual } from 'crypto';

const DEFAULT_ORIGIN = (process.env.URL || 'https://panamkasu.netlify.app').replace(/\/+$/, '');

function buildAllowedOrigins(): Set<string> {
  const origins = new Set<string>([
    'https://panamkasu.netlify.app',
    'https://localhost',
    'capacitor://localhost',
    'http://localhost:5173',
    'http://localhost:8888',
  ]);
  for (const envUrl of [process.env.URL, process.env.DEPLOY_PRIME_URL]) {
    if (envUrl) {
      origins.add(envUrl.trim().replace(/\/+$/, ''));
    }
  }
  return origins;
}

const ALLOWED_ORIGINS = buildAllowedOrigins();

export function resolveAllowedOrigin(req: Request): string {
  const origin = req.headers.get('origin')?.trim().replace(/\/+$/, '');
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    return origin;
  }
  return DEFAULT_ORIGIN;
}

export function corsHeaders(
  req: Request,
  methods = 'POST, OPTIONS',
  allowHeaders = 'Content-Type',
): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': resolveAllowedOrigin(req),
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': allowHeaders,
    Vary: 'Origin',
  };
}

export function corsPreflight(
  req: Request,
  methods = 'POST, OPTIONS',
  allowHeaders = 'Content-Type',
): Response {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(req, methods, allowHeaders),
  });
}

export function jsonResponse(
  req: Request,
  body: unknown,
  status = 200,
  opts?: {
    methods?: string;
    allowHeaders?: string;
    headers?: Record<string, string>;
  },
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(req, opts?.methods, opts?.allowHeaders),
      'Content-Type': 'application/json',
      ...(opts?.headers ?? {}),
    },
  });
}

/**
 * Constant-time string comparison using SHA-256 digests + crypto.timingSafeEqual.
 * Prevents timing side-channel leaks regardless of input length.
 */
export function safeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const digestA = createHash('sha256').update(a, 'utf8').digest();
  const digestB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(digestA, digestB);
}

/**
 * Extracts the real client IP address (prefers Netlify's trusted header,
 * falls back to the first entry in x-forwarded-for).
 */
export function getClientIp(req: Request): string {
  const nfIp = req.headers.get('x-nf-client-connection-ip')?.trim();
  if (nfIp) return nfIp;
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'unknown';
}

export function hashIp(ip: string, salt = process.env.IP_SALT ?? 'panamkasu-salt'): string {
  return createHash('sha256').update(`${ip}:${salt}`, 'utf8').digest('hex');
}
