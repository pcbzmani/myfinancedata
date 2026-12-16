# PanamKasu — Personal & Family Finance Tracker

> Open-source, privacy-first personal & family finance PWA + Android app (MIT License).
>
> **Live App:** [panamkasu.netlify.app](https://panamkasu.netlify.app/) · **Android Package:** `app.netlify.pcbzmani.twa` (v3.0.0) · **Built by:** [Manikandan Muthiah](https://manikandanmuthiah.com/)

Track daily expenses, visualize month-wise category spending maps, import Zerodha & bank CSVs, manage investments, insurance, subscriptions, income tax, split bills, and AES-256-GCM encrypted vault secrets — with your choice of **Local Device**, **Firebase Family Cloud**, or **Google Sheets** storage.

---

## Key Features

- **Dashboard (`/`)** — Net worth, monthly cash flow charts, expense breakdown, and live market ticker (Nifty 50, Bank Nifty, Nasdaq, S&P 500, Gold INR/QAR, USD/INR, QAR/INR).
- **Daily Transactions (`/transactions`)** — Multi-currency income & expense ledger with category filters and search.
- **Month-Wise Spending Map (`/spending-map`)** — Interactive Month × Category heatmap, proportional treemap, stacked monthly trends, spike detector, and drilldown view.
- **Zerodha & Bank CSV Importer (`/import`)** — 100% client-side parser for Zerodha Kite/Console Holdings, Tradebook, Coin MFs, Groww/Upstox/Angel, and Indian/QNB bank statements with duplicate detection and OWASP CSV formula sanitization.
- **Family & Shared Access (`/family`)** — Firebase Auth (Google + Email/Password) + Cloud Firestore Spark Free Plan. Grant `Editor` or `Viewer` access with per-module permissions, email-verified invite protection, instant server-side revocation (`firestore.rules`), and immutable audit logs.
- **Investments (`/investments`)**, **Insurance (`/insurance`)**, **Subscriptions (`/subscriptions`)** — Portfolio tracking, policy renewals, and recurring bill reminders.
- **Encrypted Password & Notes Vault (`/vault`)** — PIN-gated vault with client-side **AES-256-GCM** (PBKDF2-SHA256) encryption before storage and automatic backward-compatible plaintext read fallback.
- **SplitIt (`/split`)**, **Income Tax Calculator (`/tax`)**, **Financial Calculators (`/calculators`)**, **Learn Hub (`/learn`)**, and **Google AI Mode Studio (`/ai`)**.
- **Installable PWA & Android Play Store App** — Offline-capable Workbox Service Worker + Web Push reminders + Capacitor / TWA Android packaging (`app.netlify.pcbzmani.twa`).

---

## Architecture & Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18 + TypeScript + Vite 5 + Tailwind CSS + Zustand + Recharts |
| PWA / Offline | `vite-plugin-pwa` (Workbox `injectManifest`) + IndexedDB (`src/lib/idb.ts`) |
| Cloud Sync & Auth | Firebase Authentication + Cloud Firestore (Spark Free Plan) |
| Alternative Cloud | Google Sheets via Google Apps Script (`personal-finance-app/apps-script.gs`) |
| Serverless Backend | 9 Netlify Functions (`personal-finance-app/frontend/netlify/functions/*.mts`) |
| Serverless Storage | Netlify Blobs + Netlify Neon Postgres (`@netlify/neon`) |
| Payments / Support | Razorpay Orders/Verify + Server-side UPI Intent (`upi-info.mts`) |
| Mobile Packaging | Capacitor 8 Android (`capacitor.config.ts`) & TWA (`android/twa-manifest.json`) |
| Hosting & CI/CD | Netlify + GitHub Actions (`.github/workflows/ci.yml`) |

### Storage Modes

1. **Local Device Mode (default)** — Zero login required; all data stays in browser IndexedDB.
2. **Firebase Family Cloud** — Sign in via `/family` for multi-device sync, shared family workspaces, and instant access revocation.
3. **Google Sheets** — Paste a deployed Google Apps Script Web App URL in `/settings` to sync directly to your own spreadsheet.

---

## Netlify Functions (9 Endpoints)

All functions live in `personal-finance-app/frontend/netlify/functions/` and share strict CORS allowlisting and constant-time crypto helpers from `_shared.mts`:

| Function | Route / Schedule | Purpose |
|---|---|---|
| `get-market-rates.mts` | `GET /api/market-rates` | Live Yahoo Finance indices, FX, and derived Gold INR/QAR rates |
| `upi-info.mts` | `GET /api/upi-info` | Server-authoritative UPI intent URLs & deep links for donations |
| `razorpay-order.mts` | `POST /api/razorpay-order` | Creates validated Razorpay INR orders |
| `razorpay-verify.mts` | `POST /api/razorpay-verify` | Timing-safe HMAC + Razorpay API amount/status verification + replay protection |
| `restore-subscription.mts` | `POST /api/restore-subscription` | Rate-limited restore requiring verified Firebase Bearer token or payment ID proof |
| `admin-subscribers.mts` | `GET /api/admin-subscribers` | Header-authenticated (`x-admin-secret`) admin metrics & usage dashboard |
| `ai-chat.mts` | `POST /api/ai-chat` | Finance-only Anthropic Claude endpoint with Neon IP rate limiting & usage tracking |
| `save-subscription.mts` | `POST /api/push/subscribe` | Validates trusted Web Push endpoints & persists subscriptions in Neon |
| `send-reminder.mts` | Cron `0 */4 * * *` | Scheduled Web Push reminders sent with bounded concurrency |

---

## Environment Variables

### Frontend (`personal-finance-app/frontend/.env` or Netlify Build Env)

See [`personal-finance-app/frontend/.env.example`](personal-finance-app/frontend/.env.example):

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_VAPID_PUBLIC_KEY` *(optional — Web Push)*
- `VITE_GOOGLE_CLIENT_ID` *(optional)*

### Server-Only (Netlify Environment Variables — never prefix with `VITE_`)

- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` — Razorpay order creation & payment verification
- `TOKEN_SECRET` — HMAC signing key for subscription tokens
- `ADMIN_SECRET` — Protects `GET /api/admin-subscribers` via `x-admin-secret` header
- `ANTHROPIC_API_KEY` — Powers `/api/ai-chat`
- `NTFY_ALERT_TOPIC` — Optional ntfy.sh alert topic for Anthropic credit warnings
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_EMAIL` — Web Push VAPID keys
- `NETLIFY_DATABASE_URL` — Automatically provisioned by Netlify Neon DB
- `IP_SALT` — Optional salt for IP rate-limit hashing
- `FIREBASE_API_KEY` — Optional server-side Firebase token verification for `/api/restore-subscription`

---

## Local Development

```bash
git clone https://github.com/pcbzmani/myfinancedata.git
cd myfinancedata/personal-finance-app/frontend
cp .env.example .env   # fill in your Firebase keys (optional — Local Mode works without .env)
npm install
npm run dev            # Vite dev server at http://localhost:3000
```

To run both the frontend and Netlify Functions locally:

```bash
npx netlify dev        # Runs Vite + Functions at http://localhost:8888
```

### Type-Check & Production Build

```bash
cd personal-finance-app/frontend
npx tsc --noEmit
npm run build
```

---

## Deployment

### Netlify + GitHub Actions

- **Base directory:** `personal-finance-app/frontend`
- **Build command:** `npm run build`
- **Publish directory:** `personal-finance-app/frontend/dist`
- **Config:** [`personal-finance-app/frontend/netlify.toml`](personal-finance-app/frontend/netlify.toml)
- Pushing to `main` triggers `.github/workflows/ci.yml` (`npm ci && npm run build`) and deploys to `https://panamkasu.netlify.app/`.

### Firebase Firestore Rules

Deploy the zero-trust rules in [`firestore.rules`](firestore.rules) to your Firebase project via the Firebase Console or CLI (`firebase deploy --only firestore:rules`).

### Android (Capacitor / Play Store TWA)

```bash
cd personal-finance-app/frontend
npm run cap:sync       # Builds web bundle & syncs Capacitor Android project
npm run cap:open       # Opens in Android Studio for signed AAB release
```

---

## Security

See [`SECURITY.md`](SECURITY.md) for the full threat model and security architecture:

- **Zero-trust Firestore Rules** (`firestore.rules`): UID-first workspace ownership, `email_verified == true` enforcement for invited family members, payload size caps, and immutable audit logs.
- **Client-side Vault Encryption**: AES-256-GCM with PBKDF2-SHA256 (100,000 iterations) and random 16-byte salt / 12-byte IV per secret.
- **Hardened Netlify Functions**: Strict origin allowlist, `crypto.timingSafeEqual` secret/signature checks, Razorpay server-side payment verification + replay protection, and trusted Web Push domain validation.
- **HTTP Security Headers**: HSTS preload, strict CSP, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, and COOP in `netlify.toml`.

---

## Project Structure

```text
myfinancedata/
├── android/                          # Bubblewrap TWA manifest & config (app.netlify.pcbzmani.twa)
├── personal-finance-app/
│   ├── apps-script.gs                # Optional Google Sheets Apps Script backend
│   └── frontend/
│       ├── android/                  # Capacitor Android project
│       ├── netlify/functions/        # 9 Netlify serverless functions + _shared.mts
│       ├── public/                   # PWA icons, assetlinks.json, privacy/refund/split/tax HTML
│       ├── src/
│       │   ├── components/           # Layout, Donation modals, Navigation, ErrorBoundary
│       │   ├── hooks/                # Dark mode & UI hooks
│       │   ├── lib/                  # api.ts, firebase.ts, workspace.ts, security.ts, idb.ts, csvImporter.ts
│       │   └── pages/                # 16 lazy-loaded route pages
│       ├── capacitor.config.ts
│       ├── netlify.toml
│       └── vite.config.ts
├── firebase.json
├── firestore.rules
├── SECURITY.md
└── README.md
```

## License

MIT
