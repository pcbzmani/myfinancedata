# Security Policy — PanamKasu v3

PanamKasu is an open-source, privacy-first personal & family finance tracker. Security is engineered across the database, client, transport, and import layers.

## Security Architecture

### 1. Zero-Trust Database Rules (`firestore.rules`)
- **Default Deny:** All Firestore paths are denied unless explicitly matched and authorized.
- **Server-Enforced RBAC:** Every read and write checks the authenticated user's verified email against `workspaces/{workspaceId}/members/{email}` on Firebase servers.
- **Instant Access Revocation:** Revoking a family member sets `status = 'revoked'` and deletes their discovery index. Firestore rejects all subsequent reads/writes from that user immediately—even if they still have the browser tab open or call the REST API directly.
- **Module-Level Isolation:** Owners choose per-module access (`transactions`, `investments`, `insurance`, `subscriptions`, `vault`). The Password Vault is **disabled by default** for invited members.
- **Immutable Security Audit Log:** `workspaces/{workspaceId}/auditLogs` is append-only (`allow update, delete: if false`), preserving a tamper-proof history of invites, role edits, revocations, and CSV imports.
- **Abuse & Quota Protection:** Payload field-count limits prevent document-bloat abuse on the Firebase Spark free plan.

### 2. Client-Side Cryptography (`src/lib/security.ts`)
- **AES-256-GCM + PBKDF2-SHA256 (100,000 iterations):** Authenticated encryption helper using the native Web Crypto API (`crypto.subtle`) with per-secret random 16-byte salt and 12-byte IV.
- **Privacy Shield for Google AI Mode:** Built-in anonymizer masks account numbers, PANs, and email addresses before you copy prompts into Google AI Mode / Gemini. No financial data is sent automatically to any AI server.

### 3. CSV Import & Export Hardening (`src/lib/csvImporter.ts`, `src/lib/security.ts`)
- **100% Local Parsing:** Zerodha and bank CSV files are parsed strictly in browser memory and never uploaded to third-party servers.
- **OWASP CSV Formula-Injection Protection:** Leading `=`, `+`, `-`, `@`, `\t`, and `\r` characters are neutralized on import and safely escaped on CSV export to block spreadsheet formula injection attacks.
- **10 MB File Guard & Deduplication:** Protects browser memory and prevents accidental duplicate entries on re-import.

### 4. Transport & Browser Security (`netlify.toml`)
- `Strict-Transport-Security` (HSTS with preload)
- `Content-Security-Policy` (CSP restricting scripts, frames, connections, and `object-src 'none'`)
- `X-Frame-Options: SAMEORIGIN`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Cross-Origin-Opener-Policy: same-origin-allow-popups` (for secure Google OAuth popups)

## Deployment Checklist (Firebase Spark Free Plan)
1. Enable **Authentication** (Google + Email/Password) in Firebase Console.
2. Under **Authentication → Settings → Authorized domains**, allow only your production domain (e.g., `panamkasu.netlify.app`) and `localhost`.
3. Deploy `firestore.rules` via Firebase Console or `firebase deploy --only firestore:rules`.
4. Optional: Enable **Firebase App Check** (reCAPTCHA v3) for additional bot protection when scaling publicly.

## Reporting a Vulnerability
If you discover a security issue, please email **pcbzmani@gmail.com** or open a private security advisory on GitHub instead of posting exploit details in a public issue.
