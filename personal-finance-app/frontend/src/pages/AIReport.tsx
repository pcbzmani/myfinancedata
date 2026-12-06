import { useEffect, useState } from 'react';
import { getRows } from '../lib/api';
import { anonymizeText } from '../lib/security';
import UpiDonation from '../components/UpiDonation';

interface PromptPreset {
  id: string;
  emoji: string;
  title: string;
  desc: string;
  instruction: string;
}

const PRESETS: PromptPreset[] = [
  {
    id: 'health',
    emoji: '🏥',
    title: 'Full Financial Health Audit',
    desc: 'Spending leaks, savings rate, portfolio health & top 5 actions',
    instruction: `Analyze my complete financial health and generate a structured report:
1. Top spending categories & hidden leaks
2. Savings rate vs 25%+ benchmark
3. Investment portfolio allocation & concentration risk
4. Insurance & recurring subscription efficiency
5. Top 5 specific, numbered actions for next month with exact amounts.`,
  },
  {
    id: 'spending_map',
    emoji: '🗺️',
    title: 'Month-Wise Category Deep Dive',
    desc: 'Detect lifestyle creep & set realistic monthly category caps',
    instruction: `Analyze my month-wise category spending trends below:
1. Which categories are creeping up month over month?
2. Suggest realistic monthly budget caps for my top 6 categories.
3. Give me a practical 30-day savings challenge tailored to my actual spending habits.`,
  },
  {
    id: 'zerodha',
    emoji: '🪁',
    title: 'Zerodha & Investment Portfolio Review',
    desc: 'Asset allocation, sector overlap, rebalancing & SIP plan',
    instruction: `Review my investment portfolio (stocks, mutual funds, gold, FD, etc.):
1. Evaluate asset class balance (Equity vs Debt vs Gold).
2. Spot any single-stock over-concentration (>10% weight) or underperformers.
3. Suggest an ideal monthly SIP allocation and rebalancing checklist for long-term wealth.`,
  },
  {
    id: 'family',
    emoji: '👨‍👩‍👧',
    title: 'Family Budget & Emergency Fund',
    desc: 'Shared household budget split & 6-month emergency corpus',
    instruction: `Help me build a clear family budget plan using my household numbers:
1. Calculate my 6-month and 12-month emergency fund target from actual monthly expenses.
2. Recommend a 50/30/20 (Needs / Wants / Investments) split tailored to my currencies.
3. Suggest simple rules for managing shared family expenses transparently with my spouse.`,
  },
  {
    id: 'tax',
    emoji: '🧾',
    title: 'India / NRI Tax & Savings Optimizer',
    desc: 'Old vs New regime tips, LTCG harvesting & DTAA checklist',
    instruction: `Based on my income, investments, and insurance premiums:
1. Highlight potential tax-saving optimizations (Section 80C, 80D, NPS, LTCG ₹1.25L tax harvesting).
2. Point out any NRI / multi-currency tax considerations if applicable.
3. Give a short tax-readiness checklist before financial year end.`,
  },
  {
    id: 'bills',
    emoji: '🔁',
    title: 'Subscriptions & Insurance Audit',
    desc: 'Cut unused recurring bills & check health/term cover gaps',
    instruction: `Audit my recurring subscriptions and insurance policies:
1. Calculate total annual recurring burn rate and suggest cuts.
2. Check if my health and term life insurance cover looks adequate relative to my expenses.
3. Flag any renewals or coverage gaps I should act on soon.`,
  },
];

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInline(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/).map((p, i) =>
    p.startsWith('**') && p.endsWith('**')
      ? <strong key={i} className="font-semibold text-slate-800 dark:text-slate-100">{p.slice(2, -2)}</strong>
      : p
  );
}

function ReportRenderer({ text }: { text: string }) {
  const elements: React.ReactNode[] = [];
  text.split('\n').forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith('# '))       elements.push(<h1 key={i} className="text-xl font-bold mt-5 mb-2 text-slate-800 dark:text-slate-100 border-b border-slate-200 dark:border-slate-700 pb-2">{t.slice(2)}</h1>);
    else if (t.startsWith('## ')) elements.push(<h2 key={i} className="text-base font-bold mt-4 mb-1.5 text-violet-700 dark:text-violet-400">{t.slice(3)}</h2>);
    else if (t.startsWith('### '))elements.push(<h3 key={i} className="text-sm font-semibold mt-3 mb-1 text-slate-700 dark:text-slate-200">{t.slice(4)}</h3>);
    else if (t.startsWith('- ') || t.startsWith('* ')) elements.push(<li key={i} className="ml-5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed list-disc">{renderInline(t.slice(2))}</li>);
    else if (/^\d+\. /.test(t))   elements.push(<li key={i} className="ml-5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed list-decimal">{renderInline(t.replace(/^\d+\. /, ''))}</li>);
    else if (t === '')             elements.push(<div key={i} className="h-2" />);
    else                           elements.push(<p key={i} className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{renderInline(t)}</p>);
  });
  return <div className="space-y-0.5">{elements}</div>;
}

export default function AIReport() {
  const [loadingData, setLoadingData] = useState(true);
  const [dataError, setDataError] = useState('');
  const [snapshot, setSnapshot] = useState({
    transactions: [] as any[],
    investments: [] as any[],
    insurance: [] as any[],
    subscriptions: [] as any[],
  });

  const [selectedPreset, setSelectedPreset] = useState<string>('health');
  const [customQuestion, setCustomQuestion] = useState('');
  const [anonymize, setAnonymize] = useState(true);
  const [includeRecent, setIncludeRecent] = useState(true);
  const [promptText, setPromptText] = useState('');
  const [copiedTarget, setCopiedTarget] = useState<'google' | 'gemini' | 'copy' | null>(null);

  // Optional paste-back box for formatting & printing Google AI Mode response as PDF
  const [pastedResponse, setPastedResponse] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);

  const loadSnapshot = () => {
    setLoadingData(true);
    setDataError('');
    Promise.all([
      getRows('transactions').catch(() => []),
      getRows('investments').catch(() => []),
      getRows('insurance').catch(() => []),
      getRows('subscriptions').catch(() => []),
    ])
      .then(([transactions, investments, insurance, subscriptions]) => {
        setSnapshot({ transactions, investments, insurance, subscriptions });
      })
      .catch(e => setDataError(e?.message || 'Could not load financial data.'))
      .finally(() => setLoadingData(false));
  };

  useEffect(() => {
    loadSnapshot();
  }, []);

  // Rebuild structured prompt whenever inputs change
  useEffect(() => {
    const { transactions, investments, insurance, subscriptions } = snapshot;
    const fmt = (n: number) => Math.round(n).toLocaleString('en-IN');
    const clean = (s: string) => (anonymize ? anonymizeText(s) : s);

    // Currency totals
    const byCur: Record<string, { income: number; expense: number }> = {};
    transactions.forEach(t => {
      const cur = (t.currency && String(t.currency).trim()) || 'QAR';
      if (!byCur[cur]) byCur[cur] = { income: 0, expense: 0 };
      if (t.type === 'income') byCur[cur].income += Number(t.amount) || 0;
      else byCur[cur].expense += Number(t.amount) || 0;
    });
    const currencySummary = Object.entries(byCur)
      .map(([c, v]) => {
        const sr = v.income > 0 ? (((v.income - v.expense) / v.income) * 100).toFixed(1) : '0';
        return `  - ${c}: Income ${fmt(v.income)} | Expense ${fmt(v.expense)} | Net ${fmt(v.income - v.expense)} (Savings Rate: ${sr}%)`;
      })
      .join('\n');

    // Month-wise category summary (last 6 months)
    const now = new Date();
    const recentMonthKeys: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      recentMonthKeys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    const catTotals: Record<string, number> = {};
    const catMonthly: Record<string, Record<string, number>> = {};
    transactions
      .filter(t => t.type === 'expense')
      .forEach(t => {
        const cat = t.category || 'Other';
        const amt = Number(t.amount) || 0;
        catTotals[cat] = (catTotals[cat] || 0) + amt;
        const mk = String(t.date || '').slice(0, 7);
        if (recentMonthKeys.includes(mk)) {
          if (!catMonthly[cat]) catMonthly[cat] = {};
          catMonthly[cat][mk] = (catMonthly[cat][mk] || 0) + amt;
        }
      });

    const topCatLines = Object.entries(catTotals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([cat, total]) => {
        const mParts = recentMonthKeys
          .map(mk => (catMonthly[cat]?.[mk] ? `${mk}:${fmt(catMonthly[cat][mk])}` : null))
          .filter(Boolean)
          .join(', ');
        return `  - ${cat}: Total ${fmt(total)}${mParts ? ` | Last 6M: ${mParts}` : ''}`;
      })
      .join('\n');

    // Investments
    const totalInvested = investments.reduce((s, i) => s + (Number(i.amountInvested) || 0), 0);
    const portfolioVal = investments.reduce((s, i) => s + (Number(i.currentValue) || 0), 0);
    const gainPct = totalInvested > 0 ? (((portfolioVal - totalInvested) / totalInvested) * 100).toFixed(1) : '0';
    const invLines = investments
      .slice(0, 20)
      .map(i => `  - ${clean(i.name || 'Asset')} (${i.type || 'other'}): Invested ₹${fmt(Number(i.amountInvested) || 0)}, Current ₹${fmt(Number(i.currentValue) || 0)}`)
      .join('\n');

    // Insurance & Subscriptions
    const insLines = insurance
      .slice(0, 10)
      .map(p => `  - ${clean(p.provider || 'Policy')} (${p.type || 'other'}): Premium ${p.premium || 0}/${p.frequency || 'yearly'}, Cover ${p.sumAssured || '?'}`)
      .join('\n');
    const subLines = subscriptions
      .slice(0, 12)
      .map(s => `  - ${clean(s.name || 'Sub')}: ${s.currency || 'INR'} ${s.amount || 0}/${s.cycle || 'monthly'} (${s.status || 'active'})`)
      .join('\n');

    const recentLines = includeRecent
      ? [...transactions]
          .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
          .slice(0, 12)
          .map(t => `  - [${String(t.date || '').slice(0, 10)}] ${t.type} | ${t.category} | ${t.currency || 'QAR'} ${t.amount} | ${clean(t.description || '')}`)
          .join('\n')
      : '';

    const preset = PRESETS.find(p => p.id === selectedPreset) || PRESETS[0];
    const activeInstruction = customQuestion.trim()
      ? `${customQuestion.trim()}\n\nUse the exact numbers from my financial snapshot below.`
      : preset.instruction;

    const full = `Act as my personal financial advisor (India & NRI / multi-currency aware).

MY REQUEST:
${activeInstruction}

=== MY FINANCIAL SNAPSHOT (from PanamKasu) ===

1. CASH FLOW BY CURRENCY (${transactions.length} transactions):
${currencySummary || '  (no transactions recorded yet)'}

2. TOP EXPENSE CATEGORIES & MONTH-WISE TREND:
${topCatLines || '  (no expense categories yet)'}

3. INVESTMENT PORTFOLIO (${investments.length} holdings | Total Invested: ₹${fmt(totalInvested)} | Current: ₹${fmt(portfolioVal)} | P&L: ${gainPct}%):
${invLines || '  (no investments recorded yet)'}

4. INSURANCE POLICIES (${insurance.length}):
${insLines || '  (none recorded)'}

5. RECURRING SUBSCRIPTIONS (${subscriptions.length}):
${subLines || '  (none recorded)'}${recentLines ? `\n\n6. RECENT TRANSACTIONS (last 12):\n${recentLines}` : ''}

Keep recommendations practical, specific to my numbers, and easy to follow.`;

    setPromptText(full);
  }, [snapshot, selectedPreset, customQuestion, anonymize, includeRecent]);

  const copyAndLaunch = async (target: 'google' | 'gemini' | 'copy') => {
    try {
      await navigator.clipboard.writeText(promptText);
      setCopiedTarget(target);
      setTimeout(() => setCopiedTarget(null), 3500);
      if (target === 'google') {
        window.open('https://www.google.com/search?udm=50', '_blank', 'noopener,noreferrer');
      } else if (target === 'gemini') {
        window.open('https://gemini.google.com/app', '_blank', 'noopener,noreferrer');
      }
    } catch {
      alert('Could not copy automatically. Please select and copy the prompt text below.');
    }
  };

  /* ── XSS-Safe Printable PDF Export ── */
  const downloadPdf = () => {
    if (!pastedResponse.trim()) return;
    const date = new Date().toISOString().split('T')[0];
    const safeBold = (s: string) =>
      escapeHtml(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    const htmlLines = pastedResponse.split('\n').map(line => {
      const t = line.trim();
      if (t.startsWith('# ')) return `<h1>${safeBold(t.slice(2))}</h1>`;
      if (t.startsWith('## ')) return `<h2>${safeBold(t.slice(3))}</h2>`;
      if (t.startsWith('### ')) return `<h3>${safeBold(t.slice(4))}</h3>`;
      if (t.startsWith('- ') || t.startsWith('* ')) return `<li>${safeBold(t.slice(2))}</li>`;
      if (/^\d+\. /.test(t)) return `<li class="ol">${safeBold(t.replace(/^\d+\. /, ''))}</li>`;
      if (!t || t === '---') return '<br/>';
      return `<p>${safeBold(t)}</p>`;
    }).join('\n');

    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>PanamKasu — Google AI Financial Report</title><style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;font-size:11pt;color:#1e293b;line-height:1.6}.header{background:#4f46e5;color:#fff;padding:12px 24px;display:flex;justify-content:space-between;align-items:center;font-size:10pt}.content{padding:24px 32px}h1{font-size:17pt;margin:16px 0 6px;padding-bottom:6px;border-bottom:2px solid #4f46e5}h2{font-size:12pt;color:#4f46e5;margin:14px 0 4px}h3{font-size:10.5pt;color:#475569;margin:10px 0 3px}p,li{margin:4px 0;font-size:10pt;color:#334155}li{margin-left:20px;list-style:disc}li.ol{list-style:decimal}.footer{margin-top:28px;padding-top:8px;border-top:1px solid #e2e8f0;font-size:8pt;color:#94a3b8;display:flex;justify-content:space-between}</style></head><body><div class="header"><strong>PanamKasu — Google AI Financial Report</strong><span>${date}</span></div><div class="content">${htmlLines}<div class="footer"><span>Generated via Google AI Mode</span><span>${date}</span></div></div><script>window.onload=function(){window.print()};<\/script></body></html>`;
    const win = window.open('', '_blank', 'noopener');
    if (win) {
      win.document.write(html);
      win.document.close();
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400">
              ✨
            </span>
            Google AI Mode Studio
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            100% Free · Zero API Key · Unlimited — bundles your live expenses, spending map &amp; Zerodha portfolio into a ready-to-paste prompt for Google AI Mode &amp; Gemini.
          </p>
        </div>
        <button
          onClick={loadSnapshot}
          className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 self-start"
        >
          ↻ Refresh My Data
        </button>
      </div>

      {/* Data Loaded Summary Pill Bar */}
      <div className="bg-gradient-to-r from-blue-50 via-violet-50 to-emerald-50 dark:from-blue-950/30 dark:via-violet-950/30 dark:to-emerald-950/30 border border-blue-200/70 dark:border-blue-800/50 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-700 dark:text-slate-200">
          {loadingData ? (
            <span>Loading your live financial snapshot...</span>
          ) : (
            <>
              <span className="px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-800 shadow-sm">
                💸 {snapshot.transactions.length} Transactions
              </span>
              <span className="px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-800 shadow-sm">
                📈 {snapshot.investments.length} Investments
              </span>
              <span className="px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-800 shadow-sm">
                🛡️ {snapshot.insurance.length} Policies
              </span>
              <span className="px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-800 shadow-sm">
                🔁 {snapshot.subscriptions.length} Subscriptions
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-4 text-xs">
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300 font-medium">
            <input
              type="checkbox"
              checked={anonymize}
              onChange={e => setAnonymize(e.target.checked)}
              className="rounded text-violet-600"
            />
            🔒 Mask account #s &amp; emails
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300 font-medium">
            <input
              type="checkbox"
              checked={includeRecent}
              onChange={e => setIncludeRecent(e.target.checked)}
              className="rounded text-violet-600"
            />
            Include last 12 txns
          </label>
        </div>
      </div>

      {dataError && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-300 text-xs">
          {dataError}
        </div>
      )}

      {/* 6 One-Click Prompt Presets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {PRESETS.map(p => {
          const active = selectedPreset === p.id && !customQuestion.trim();
          return (
            <button
              key={p.id}
              onClick={() => { setSelectedPreset(p.id); setCustomQuestion(''); }}
              className={`text-left p-4 rounded-2xl border transition-all ${
                active
                  ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-900/25 ring-2 ring-violet-500/20'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-violet-300'
              }`}
            >
              <div className="flex items-center gap-2 mb-1">
                <span className="text-lg">{p.emoji}</span>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{p.title}</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">{p.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Custom Question Override */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-2 shadow-sm">
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
          Or ask your own custom question (auto-bundles your live numbers):
        </label>
        <input
          type="text"
          value={customQuestion}
          onChange={e => setCustomQuestion(e.target.value)}
          placeholder="e.g., Can I afford a ₹15L car loan next year without hurting my SIPs?"
          className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-400"
        />
      </div>

      {/* Primary Action Buttons + Editable Prompt Box */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
              Ready-to-Paste Financial Prompt ({promptText.length.toLocaleString()} chars)
            </p>
            <p className="text-[11px] text-slate-400">
              Nothing is sent automatically — you control exactly what you paste into Google AI Mode.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => copyAndLaunch('google')}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 text-white text-xs font-bold shadow-sm transition-all"
            >
              {copiedTarget === 'google' ? '✓ Copied! Paste in Google AI Mode' : '🔍 Copy & Open Google AI Mode'}
            </button>
            <button
              onClick={() => copyAndLaunch('gemini')}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors"
            >
              {copiedTarget === 'gemini' ? '✓ Copied! Paste in Gemini' : '✨ Copy & Open Gemini'}
            </button>
            <button
              onClick={() => copyAndLaunch('copy')}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              {copiedTarget === 'copy' ? '✓ Copied!' : '📋 Copy Only'}
            </button>
          </div>
        </div>

        <div className="p-4">
          <textarea
            rows={12}
            value={promptText}
            onChange={e => setPromptText(e.target.value)}
            className="w-full font-mono text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-violet-400 leading-relaxed"
          />
        </div>
      </div>

      {/* Paste-Back & Save as PDF Helper */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              📄 Format &amp; Save AI Answer as PDF (Optional)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Paste the response you got from Google AI Mode / Gemini here to preview cleanly and print as a PDF report.
            </p>
          </div>
          <button
            onClick={() => setShowPasteBox(s => !s)}
            className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline shrink-0"
          >
            {showPasteBox ? 'Hide' : 'Open PDF Formatter'}
          </button>
        </div>

        {showPasteBox && (
          <div className="space-y-3 pt-2">
            <textarea
              rows={6}
              value={pastedResponse}
              onChange={e => setPastedResponse(e.target.value)}
              placeholder="Paste the Markdown answer from Google AI Mode or Gemini here..."
              className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-400"
            />
            {pastedResponse.trim() && (
              <>
                <div className="flex justify-end">
                  <button
                    onClick={downloadPdf}
                    className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold"
                  >
                    🖨️ Print / Save as PDF
                  </button>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
                  <ReportRenderer text={pastedResponse} />
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <UpiDonation variant="card" />
    </div>
  );
}
