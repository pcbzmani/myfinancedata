# PanamKasu v3 — Daily Expense, Family Access & Wealth Tracker

> Open-source, privacy-first personal & family finance app (MIT License).  
> Track daily expenses, visualize month-wise category spending maps, import Zerodha & bank CSVs, securely share access with your wife/family via Firebase Free Plan (with instant revoke), and analyze everything with Google AI Mode — **zero API cost**.

## What's New in v3.0

- **👨‍👩‍👧 Family & Shared Access Control (`/family`)** — Powered by **Firebase Free Spark Plan** (Google & Email/Password Auth + Cloud Firestore). Grant `Editor` or `Viewer` access to your wife, partner, or accountant with per-module permissions (Transactions, Investments, Insurance, Subscriptions, Vault) and **revoke access instantly** at the database rules layer (`firestore.rules`), complete with an immutable security audit log.
- **🪁 Zerodha & Bank CSV Importer (`/import`)** — 100% client-side CSV parser supporting **Zerodha Kite/Console Holdings**, **Zerodha Tradebook**, **Zerodha Coin Mutual Funds**, **Groww/Upstox/Angel**, and **Bank Statements (HDFC, ICICI, SBI, Axis, QNB, Generic)** with smart auto-categorization, duplicate detection, and OWASP formula-injection sanitization.
- **🗺️ Month-Wise Category Spending Map (`/spending-map`)** — Interactive **Month × Category Heatmap Matrix**, proportional **Category Treemap**, **Stacked Monthly Trends**, Month-over-Month spike detector, and click-to-drilldown transaction inspection.
- **✨ Google AI Mode Studio (`/ai`)** — Zero API key, unlimited free AI analysis. Bundles your live sanitized financial snapshot into 6 smart prompt presets (Health Audit, Spending Map Deep Dive, Zerodha Review, Family Budget, Tax Optimizer, Bills Audit) with 1-click **Copy & Open Google AI Mode / Gemini** and XSS-safe PDF export.
- **🔒 Hardened Security (`SECURITY.md`)** — Zero-trust `firestore.rules`, client-side AES-256-GCM encryption helper, OWASP CSV sanitization, and strict CSP/HSTS/COOP headers in `netlify.toml`.

## Firebase Spark Free Plan Setup (5 Minutes)

1. Go to [console.firebase.google.com](https://console.firebase.google.com) → **Create project** (Spark Free plan — no credit card required).
2. Enable **Authentication** → Sign-in method → enable **Google** and **Email/Password**.
3. Enable **Cloud Firestore** → Create database (Production mode) → open the **Rules** tab, paste [`firestore.rules`](./firestore.rules), and click **Publish**.
4. In **Project Settings → Your apps → Web (`</>`)**, copy the config keys and add them to `personal-finance-app/frontend/.env` (see `.env.example`) or Netlify Environment Variables:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
5. *(Optional)* You can also paste your Firebase config directly inside the app on the **Family Access** page to test immediately without rebuilding!

---

## Original PanamKasu Features (All Preserved)

- **Dashboard** — Financial summary with cash flow chart and expense breakdown
- **Transactions** — Track income and expenses by category
- **Investment Portfolio** — Stocks, mutual funds, crypto, FD, PPF with live market prices (NSE/BSE/US)
- **Insurance Manager** — Health, life, vehicle, home, term policies
- **Mobile-ready** — Bottom tab bar on phones, sidebar on desktop

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18 + TypeScript + Vite + Tailwind CSS |
| Backend | Node.js + Express + TypeScript |
| Database | Google Sheets (via Google Apps Script) |
| Market Prices | Yahoo Finance (via corsproxy.io — no API key needed) |
| Frontend Hosting | **Netlify** |
| Backend Hosting | **Railway** (optional — only needed if you extend the AI features) |
| CI/CD | GitHub Actions |

## How It Works

```
Browser  →  Netlify (React app)  →  Google Apps Script  →  Google Sheets
                    ↓
             corsproxy.io  →  Yahoo Finance  (live stock/MF prices)
```

Your Google Sheet is the database. No external database service is needed.

---

## Local Development

### 1. Clone the repo

```bash
git clone https://github.com/your-username/your-repo.git
cd your-repo
```

### 2. Set up Google Sheets

1. Create a new Google Sheet
2. Go to **Extensions → Apps Script**
3. Paste the contents of `personal-finance-app/apps-script.gs`
4. Click **Deploy → New Deployment**
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Copy the **Web App URL** — you'll paste it in the app's Settings page

### 3. Run the frontend

```bash
cd personal-finance-app/frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:5173`.

### 4. (Optional) Run the backend

Only needed if you use the AI assistant or extend server-side features.

```bash
cd personal-finance-app/backend
npm install
npm run dev
```

Backend runs at `http://localhost:5000`. The Vite dev server already proxies `/api` to it.

### 5. Connect your Google Sheet

Open the app → go to **Settings** → paste your Apps Script Web App URL → Save.

---

## Deploying to Netlify

### Step 1 — Push your code to GitHub

Make sure your code is on GitHub (the `main` branch is what Netlify deploys).

```bash
git add .
git commit -m "initial commit"
git push origin main
```

### Step 2 — Create a Netlify site

1. Go to [netlify.com](https://netlify.com) and log in
2. Click **Add new site → Import an existing project**
3. Choose **GitHub** and select your repository

### Step 3 — Configure build settings

In the Netlify site setup screen, set:

| Setting | Value |
|---|---|
| Base directory | `personal-finance-app/frontend` |
| Build command | `npm run build` |
| Publish directory | `personal-finance-app/frontend/dist` |

### Step 4 — Deploy

Click **Deploy site**. Netlify will build and deploy automatically.

Once deployed, open your live URL → go to **Settings** → paste your Google Apps Script Web App URL → Save.

That's it. The app is fully working — no backend deployment needed for core features.

---

## Setting Up Live Stock & Mutual Fund Prices

No setup required. When you add a stock or mutual fund in the **Investments** tab, enter the **Yahoo Finance symbol** and click **Fetch Price**.

| Market | Symbol format | Example |
|---|---|---|
| NSE (India) | `SYMBOL.NS` | `RELIANCE.NS`, `TCS.NS`, `INFY.NS` |
| BSE (India) | `SYMBOL.BO` | `500325.BO` |
| US stocks | `SYMBOL` | `AAPL`, `MSFT`, `TSLA` |
| Indian MFs | Yahoo MF code | Search on finance.yahoo.com |

The app fetches prices via **corsproxy.io → Yahoo Finance** directly in the browser. No API key or backend needed.

---

## Continuous Deployment (GitHub Actions)

The included CI/CD pipeline (`.github/workflows/ci.yml`) runs on every push:

- **`dev` branch** — runs build and type-check only
- **`main` branch** — runs build, then Netlify deploys automatically via its GitHub integration

No extra GitHub secrets are needed for Netlify if you connect via the Netlify GitHub integration (recommended). Netlify detects pushes to `main` and redeploys automatically.

---

## Project Structure

```
/
├── personal-finance-app/
│   ├── frontend/              # React + Vite app
│   │   └── src/
│   │       ├── components/    # Layout, navigation
│   │       ├── pages/         # Dashboard, Transactions, Investments, Insurance, Settings
│   │       └── lib/api.ts     # Google Sheets + Yahoo Finance API calls
│   ├── backend/               # Express API (optional — for AI features)
│   │   └── src/
│   │       ├── routes/        # transactions, investments, insurance, market, ai
│   │       └── sheets.ts      # Google Sheets client
│   └── apps-script.gs         # Google Apps Script (deploy this to your Sheet)
├── .github/
│   └── workflows/
│       └── ci.yml
└── README.md
```

## Privacy

- No third-party analytics or tracking scripts
- All financial data stays in **your own** Google Sheet
- Passwords hashed with bcrypt (if auth is enabled)
- Market price lookups go through corsproxy.io (only the stock symbol is sent — no personal data)

## License

MIT
