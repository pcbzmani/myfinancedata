/**
 * Security utilities for PanamKasu v3
 *
 * Includes:
 * - CSV formula-injection sanitization (OWASP recommendation)
 * - Safe text & number sanitization for user/CSV inputs
 * - Email validation & normalization
 * - Client-side AES-256-GCM authenticated encryption (PBKDF2-SHA256 key derivation)
 *   for protecting sensitive Vault secrets before cloud/local storage.
 */

const DANGEROUS_CSV_PREFIX = /^[=+\-@\t\r]/;

/**
 * Neutralizes CSV / Spreadsheet formula injection payloads (e.g. `=CMD|...`, `+2+3`, `@SUM(...)`)
 * and strips control characters.
 */
export function sanitizeCsvCell(value: unknown, maxLen = 250): string {
  if (value === null || value === undefined) return '';
  let str = String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (DANGEROUS_CSV_PREFIX.test(str)) {
    str = str.replace(/^[=+\-@\t\r]+/, '').trim();
  }
  return str.slice(0, maxLen);
}

/**
 * Escapes a value safely for CSV export so spreadsheet apps cannot execute injected formulas.
 */
export function safeCsvExportCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (DANGEROUS_CSV_PREFIX.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Parses localized numeric values cleanly (strips ₹, $, QAR, commas, spaces).
 */
export function parseSafeNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value === null || value === undefined) return 0;
  const cleaned = String(value)
    .replace(/[,₹$€£\s]/g, '')
    .replace(/^(INR|QAR|USD|AED|SAR|EUR|GBP)/i, '')
    .replace(/CR$|DR$/i, '')
    .trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Normalizes and validates an email address for Firestore member keys.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) && normalized.length <= 254;
}

// ── Client-Side AES-256-GCM Authenticated Encryption (Web Crypto API) ────────

const ENC_PREFIX = 'enc:v1:';
const PBKDF2_ITERATIONS = 100_000;

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts plaintext with AES-256-GCM using a random 16-byte salt & 12-byte IV.
 * Output format: `enc:v1:<saltB64>:<ivB64>:<cipherB64>`
 */
export async function encryptSecret(plaintext: string, passphrase: string): Promise<string> {
  if (!plaintext) return '';
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return `${ENC_PREFIX}${toBase64(salt)}:${toBase64(iv)}:${toBase64(new Uint8Array(cipherBuf))}`;
}

/**
 * Decrypts a secret produced by `encryptSecret`. Returns plaintext if legacy unencrypted string.
 */
export async function decryptSecret(payload: string, passphrase: string): Promise<string> {
  if (!payload || !payload.startsWith(ENC_PREFIX)) return payload || '';
  const parts = payload.slice(ENC_PREFIX.length).split(':');
  if (parts.length !== 3) throw new Error('Malformed encrypted payload');
  const salt = fromBase64(parts[0]);
  const iv = fromBase64(parts[1]);
  const cipher = fromBase64(parts[2]);
  const key = await deriveAesKey(passphrase, salt);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    cipher.buffer as ArrayBuffer
  );
  return new TextDecoder().decode(plainBuf);
}

export function isEncryptedSecret(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(ENC_PREFIX);
}

/**
 * Masks sensitive strings (account numbers, emails, phone numbers) for privacy-safe AI prompts.
 */
export function anonymizeText(text: string): string {
  return text
    .replace(/\b\d{6,16}\b/g, '••••••')
    .replace(/[A-Z]{5}\d{4}[A-Z]/g, '[PAN-MASKED]')
    .replace(/[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}/g, '[EMAIL-MASKED]');
}
