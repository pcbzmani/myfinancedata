import { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  Treemap,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from 'recharts';
import { getRows } from '../lib/api';
import { safeCsvExportCell } from '../lib/security';

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹', QAR: 'QAR', USD: '$', EUR: '€', GBP: '£', AED: 'AED', SAR: 'SAR',
};
const currSym = (code: string) => CURRENCY_SYMBOLS[code] ?? code;
const fmt = (n: number, cur: string) =>
  `${currSym(cur)} ${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;
const fmtCompact = (n: number) => {
  if (n >= 100000) return `${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
};

const CAT_COLORS = [
  '#7c3aed', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444',
  '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16',
  '#06b6d4', '#8b5cf6',
];

function normCur(t: any): string {
  return (t.currency && String(t.currency).trim()) || 'QAR';
}

function getMonthKey(dateVal: any): string | null {
  if (!dateVal) return null;
  const s = String(dateVal).trim();
  const m = s.match(/^(\d{4})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}`;
  const d = new Date(s);
  if (isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(key: string): string {
  const [y, m] = key.split('-');
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-IN', {
    month: 'short',
    year: '2-digit',
  });
}

function heatCellClass(ratio: number): string {
  if (ratio <= 0) return 'bg-slate-50 dark:bg-slate-900/40 text-slate-300 dark:text-slate-600';
  if (ratio < 0.2) return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300';
  if (ratio < 0.4) return 'bg-violet-100/80 dark:bg-violet-900/35 text-violet-800 dark:text-violet-200';
  if (ratio < 0.65) return 'bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 font-semibold';
  if (ratio < 0.85) return 'bg-orange-200/80 dark:bg-orange-900/50 text-orange-950 dark:text-orange-100 font-bold';
  return 'bg-rose-500/90 dark:bg-rose-600 text-white font-bold shadow-sm';
}

// Custom Treemap Tile
function CustomTreemapNode(props: any) {
  const { depth, x, y, width, height, name, value, pct, color, onSelect } = props;
  if (depth === 0 || !name || !width || !height || width < 4 || height < 4) return null;
  const showFull = width > 82 && height > 52;
  const showShort = width > 48 && height > 28;
  return (
    <g
      onClick={() => onSelect?.(name)}
      style={{ cursor: 'pointer' }}
    >
      <rect
        x={x + 2}
        y={y + 2}
        width={Math.max(0, width - 4)}
        height={Math.max(0, height - 4)}
        rx={10}
        fill={color || '#7c3aed'}
        fillOpacity={0.92}
        stroke="#ffffff"
        strokeWidth={2}
      />
      {showFull ? (
        <>
          <text x={x + 12} y={y + 24} fill="#ffffff" stroke="none" fontSize={13} fontWeight={700}>
            {String(name).slice(0, Math.floor((width - 20) / 8))}
          </text>
          <text x={x + 12} y={y + 42} fill="rgba(255,255,255,0.92)" stroke="none" fontSize={12} fontWeight={600}>
            {fmtCompact(value)} ({pct}%)
          </text>
        </>
      ) : showShort ? (
        <text x={x + 8} y={y + 20} fill="#ffffff" stroke="none" fontSize={11} fontWeight={700}>
          {String(name).slice(0, 8)}
        </text>
      ) : null}
    </g>
  );
}

export default function SpendingMap() {
  const [txns, setTxns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [currency, setCurrency] = useState<string>('');
  const [rangeMode, setRangeMode] = useState<'6m' | '12m' | string>('12m');
  const [viewMode, setViewMode] = useState<'heatmap' | 'treemap' | 'trends'>('heatmap');
  const [drill, setDrill] = useState<{ category: string; monthKey?: string } | null>(null);
  const [copiedAi, setCopiedAi] = useState(false);

  useEffect(() => {
    setLoading(true);
    getRows('transactions')
      .then(data => {
        setTxns(data);
        const curCounts: Record<string, number> = {};
        for (const t of data) {
          if (t.type === 'expense') {
            const c = normCur(t);
            curCounts[c] = (curCounts[c] || 0) + 1;
          }
        }
        const topCur = Object.entries(curCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'QAR';
        setCurrency(prev => prev || topCur);
      })
      .catch(e => setError(e.message || 'Failed to load transactions.'))
      .finally(() => setLoading(false));
  }, []);

  const availableCurrencies = useMemo(() => {
    const s = new Set<string>();
    txns.forEach(t => { if (t.type === 'expense') s.add(normCur(t)); });
    return Array.from(s).sort();
  }, [txns]);

  const availableYears = useMemo(() => {
    const yrs = new Set<string>();
    txns.forEach(t => {
      const mk = getMonthKey(t.date);
      if (mk) yrs.add(mk.slice(0, 4));
    });
    return Array.from(yrs).sort((a, b) => b.localeCompare(a));
  }, [txns]);

  const monthKeys = useMemo(() => {
    const now = new Date();
    const list: string[] = [];
    if (rangeMode === '6m' || rangeMode === '12m') {
      const n = rangeMode === '6m' ? 6 : 12;
      for (let i = n - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        list.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      }
    } else {
      for (let m = 1; m <= 12; m++) {
        list.push(`${rangeMode}-${String(m).padStart(2, '0')}`);
      }
    }
    return list;
  }, [rangeMode]);

  const filteredExpenses = useMemo(() => {
    const monthSet = new Set(monthKeys);
    return txns.filter(t => {
      if (t.type !== 'expense') return false;
      if (currency && normCur(t) !== currency) return false;
      const mk = getMonthKey(t.date);
      return mk !== null && monthSet.has(mk);
    });
  }, [txns, currency, monthKeys]);

  // Matrix: category -> monthKey -> amount
  const { categories, matrix, rowTotals, colTotals, grandTotal, maxCell } = useMemo(() => {
    const mat: Record<string, Record<string, number>> = {};
    const rTot: Record<string, number> = {};
    const cTot: Record<string, number> = {};
    monthKeys.forEach(m => { cTot[m] = 0; });

    let max = 0;
    let total = 0;

    for (const t of filteredExpenses) {
      const cat = String(t.category || 'Other').trim() || 'Other';
      const mk = getMonthKey(t.date);
      if (!mk) continue;
      const amt = Number(t.amount) || 0;
      if (!mat[cat]) mat[cat] = {};
      mat[cat][mk] = (mat[cat][mk] || 0) + amt;
      rTot[cat] = (rTot[cat] || 0) + amt;
      cTot[mk] = (cTot[mk] || 0) + amt;
      total += amt;
    }

    for (const cat of Object.keys(mat)) {
      for (const mk of monthKeys) {
        if ((mat[cat][mk] || 0) > max) max = mat[cat][mk];
      }
    }

    const sortedCats = Object.keys(rTot).sort((a, b) => rTot[b] - rTot[a]);
    return {
      categories: sortedCats,
      matrix: mat,
      rowTotals: rTot,
      colTotals: cTot,
      grandTotal: total,
      maxCell: max,
    };
  }, [filteredExpenses, monthKeys]);

  // Treemap dataset
  const treemapData = useMemo(() => {
    return categories.map((cat, idx) => ({
      name: cat,
      size: Math.round(rowTotals[cat] || 0),
      value: Math.round(rowTotals[cat] || 0),
      pct: grandTotal > 0 ? ((rowTotals[cat] / grandTotal) * 100).toFixed(1) : '0',
      color: CAT_COLORS[idx % CAT_COLORS.length],
    }));
  }, [categories, rowTotals, grandTotal]);

  // Stacked monthly bar dataset
  const stackedData = useMemo(() => {
    const topCats = categories.slice(0, 7);
    return monthKeys.map(mk => {
      const row: Record<string, any> = { month: monthLabel(mk) };
      let otherSum = 0;
      categories.forEach(cat => {
        const v = Math.round(matrix[cat]?.[mk] || 0);
        if (topCats.includes(cat)) row[cat] = v;
        else otherSum += v;
      });
      if (categories.length > 7) row['Other Categories'] = otherSum;
      return row;
    });
  }, [categories, matrix, monthKeys]);

  // Month-over-Month spike insights (latest active month vs previous month)
  const momInsights = useMemo(() => {
    const nonZeroMonths = monthKeys.filter(m => (colTotals[m] || 0) > 0);
    if (nonZeroMonths.length < 2) return null;
    const currM = nonZeroMonths[nonZeroMonths.length - 1];
    const prevM = nonZeroMonths[nonZeroMonths.length - 2];

    const diffs = categories.map(cat => {
      const cur = matrix[cat]?.[currM] || 0;
      const prev = matrix[cat]?.[prevM] || 0;
      const delta = cur - prev;
      const pct = prev > 0 ? ((delta / prev) * 100) : (cur > 0 ? 100 : 0);
      return { cat, cur, prev, delta, pct };
    });

    const biggestSpike = [...diffs].filter(d => d.delta > 0).sort((a, b) => b.delta - a.delta)[0] || null;
    const biggestDrop = [...diffs].filter(d => d.delta < 0).sort((a, b) => a.delta - b.delta)[0] || null;
    return { currM, prevM, biggestSpike, biggestDrop };
  }, [categories, matrix, monthKeys, colTotals]);

  // Drilldown transactions
  const drillTxns = useMemo(() => {
    if (!drill) return [];
    return filteredExpenses
      .filter(t => {
        const cat = String(t.category || 'Other').trim() || 'Other';
        if (cat !== drill.category) return false;
        if (drill.monthKey && getMonthKey(t.date) !== drill.monthKey) return false;
        return true;
      })
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }, [filteredExpenses, drill]);

  const exportMatrixCsv = () => {
    const header = ['Category', ...monthKeys.map(monthLabel), 'Total', 'Monthly Avg'].map(safeCsvExportCell).join(',');
    const lines = categories.map(cat => {
      const vals = monthKeys.map(mk => Math.round(matrix[cat]?.[mk] || 0));
      const tot = Math.round(rowTotals[cat] || 0);
      const avg = Math.round(tot / Math.max(1, monthKeys.length));
      return [cat, ...vals, tot, avg].map(safeCsvExportCell).join(',');
    });
    const csv = [header, ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `panamkasu-spending-map-${currency || 'all'}-${rangeMode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openInGoogleAiMode = () => {
    const lines = categories.slice(0, 12).map(cat => {
      const monthly = monthKeys
        .map(mk => `${monthLabel(mk)}:${Math.round(matrix[cat]?.[mk] || 0)}`)
        .filter(s => !s.endsWith(':0'))
        .join(', ');
      const pct = grandTotal > 0 ? ((rowTotals[cat] / grandTotal) * 100).toFixed(1) : '0';
      return `- ${cat}: Total ${fmt(rowTotals[cat], currency)} (${pct}%) | Monthly: ${monthly}`;
    });
    const prompt = `Analyze my month-wise category spending map (${currency}, ${rangeMode === '6m' ? 'Last 6 Months' : rangeMode === '12m' ? 'Last 12 Months' : 'Year ' + rangeMode}):

Total Spent: ${fmt(grandTotal, currency)}
Average Monthly Spend: ${fmt(grandTotal / Math.max(1, monthKeys.length), currency)}

Category Breakdown:
${lines.join('\n')}

Please tell me:
1. Which categories show lifestyle creep or unusual monthly spikes?
2. Realistic monthly budget caps for my top 5 categories.
3. Top 3 specific habits that will save me the most money next month.`;

    navigator.clipboard.writeText(prompt).then(() => {
      setCopiedAi(true);
      setTimeout(() => setCopiedAi(false), 3000);
      window.open('https://www.google.com/search?udm=50', '_blank', 'noopener,noreferrer');
    });
  };

  const activeMonthsCount = Math.max(1, monthKeys.filter(m => (colTotals[m] || 0) > 0).length);

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-violet-100 dark:bg-violet-900/40 text-violet-600 dark:text-violet-400">
              🗺️
            </span>
            Month-Wise Category Spending Map
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Visual heatmap, proportional treemap &amp; month-over-month spike detector. Click any cell or tile to drill down.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={openInGoogleAiMode}
            disabled={categories.length === 0}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 text-white text-xs font-semibold shadow-sm transition-all disabled:opacity-40"
          >
            {copiedAi ? '✓ Prompt Copied! Paste in Google AI Mode' : '✨ Analyze Map in Google AI Mode'}
          </button>
          <button
            onClick={exportMatrixCsv}
            disabled={categories.length === 0}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            ⬇ Export CSV
          </button>
        </div>
      </div>

      {/* Filters & View Switcher */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          {/* View tabs */}
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900 p-1">
            {[
              { id: 'heatmap', label: '🔥 Month × Category Heatmap' },
              { id: 'treemap', label: '🧩 Category Treemap' },
              { id: 'trends',  label: '📊 Monthly Stacked Trend' },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setViewMode(tab.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  viewMode === tab.id
                    ? 'bg-white dark:bg-slate-700 text-violet-700 dark:text-violet-300 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={rangeMode}
            onChange={e => { setRangeMode(e.target.value); setDrill(null); }}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          >
            <option value="6m">Last 6 Months</option>
            <option value="12m">Last 12 Months</option>
            {availableYears.map(yr => (
              <option key={yr} value={yr}>Full Year {yr}</option>
            ))}
          </select>

          {availableCurrencies.length > 0 && (
            <select
              value={currency}
              onChange={e => { setCurrency(e.target.value); setDrill(null); }}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
            >
              {availableCurrencies.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-300 text-sm">
          {error}
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Total Spent</p>
          <p className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {fmt(grandTotal, currency || 'QAR')}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">{filteredExpenses.length} expense(s)</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Active Monthly Avg</p>
          <p className="text-xl font-bold text-violet-600 dark:text-violet-400 mt-1">
            {fmt(grandTotal / activeMonthsCount, currency || 'QAR')}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">across {activeMonthsCount} active month(s)</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Top Category</p>
          <p className="text-xl font-bold text-rose-600 dark:text-rose-400 mt-1 truncate">
            {categories[0] || '—'}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            {categories[0] && grandTotal > 0
              ? `${fmt(rowTotals[categories[0]], currency)} (${((rowTotals[categories[0]] / grandTotal) * 100).toFixed(0)}%)`
              : 'No data yet'}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">MoM Biggest Spike</p>
          {momInsights?.biggestSpike ? (
            <>
              <p className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-1 truncate">
                {momInsights.biggestSpike.cat}
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                +{fmt(momInsights.biggestSpike.delta, currency)} ({monthLabel(momInsights.currM)} vs {monthLabel(momInsights.prevM)})
              </p>
            </>
          ) : (
            <>
              <p className="text-xl font-bold text-slate-400 mt-1">—</p>
              <p className="text-xs text-slate-400 mt-0.5">Need 2+ months</p>
            </>
          )}
        </div>
      </div>

      {/* Main Visualization */}
      {loading ? (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-12 text-center text-sm text-slate-400">
          Loading spending map...
        </div>
      ) : categories.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-12 text-center space-y-2">
          <p className="text-3xl">🗺️</p>
          <p className="font-semibold text-slate-700 dark:text-slate-200">No expenses in this period yet</p>
          <p className="text-xs text-slate-400">
            Add daily expenses in Transactions or import a bank statement CSV to see your category spending map.
          </p>
        </div>
      ) : (
        <>
          {/* VIEW 1: Month × Category Heatmap Matrix */}
          {viewMode === 'heatmap' && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Intensity Heatmap — click any cell to inspect exact transactions
                </p>
                <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                  <span>Low</span>
                  <span className="w-4 h-3 rounded bg-emerald-100 dark:bg-emerald-950" />
                  <span className="w-4 h-3 rounded bg-violet-200 dark:bg-violet-900" />
                  <span className="w-4 h-3 rounded bg-amber-200 dark:bg-amber-900" />
                  <span className="w-4 h-3 rounded bg-orange-300 dark:bg-orange-900" />
                  <span className="w-4 h-3 rounded bg-rose-500" />
                  <span>Peak</span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400">
                      <th className="text-left p-3 sticky left-0 bg-slate-50 dark:bg-slate-900 z-10 min-w-[130px] border-r border-slate-100 dark:border-slate-700">
                        Category
                      </th>
                      {monthKeys.map(mk => (
                        <th key={mk} className="p-2.5 text-center font-semibold whitespace-nowrap min-w-[74px]">
                          {monthLabel(mk)}
                        </th>
                      ))}
                      <th className="p-3 text-right font-bold bg-slate-100/70 dark:bg-slate-900 min-w-[90px]">
                        Total
                      </th>
                      <th className="p-3 text-right font-semibold bg-slate-100/70 dark:bg-slate-900 min-w-[70px]">
                        Share
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {categories.map((cat, idx) => {
                      const share = grandTotal > 0 ? ((rowTotals[cat] / grandTotal) * 100).toFixed(1) : '0';
                      return (
                        <tr key={cat} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20">
                          <td
                            onClick={() => setDrill({ category: cat })}
                            className="p-3 font-semibold text-slate-800 dark:text-slate-100 sticky left-0 bg-white dark:bg-slate-800 z-10 border-r border-slate-100 dark:border-slate-700 cursor-pointer hover:text-violet-600"
                          >
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-full mr-2 align-middle"
                              style={{ backgroundColor: CAT_COLORS[idx % CAT_COLORS.length] }}
                            />
                            {cat}
                          </td>
                          {monthKeys.map(mk => {
                            const val = matrix[cat]?.[mk] || 0;
                            const ratio = maxCell > 0 ? val / maxCell : 0;
                            const isSelected = drill?.category === cat && drill?.monthKey === mk;
                            return (
                              <td key={mk} className="p-1 text-center">
                                <button
                                  type="button"
                                  onClick={() => val > 0 && setDrill({ category: cat, monthKey: mk })}
                                  disabled={val <= 0}
                                  title={`${cat} · ${monthLabel(mk)}: ${fmt(val, currency)}`}
                                  className={`w-full py-2 px-1 rounded-lg transition-all text-[11px] font-mono ${heatCellClass(ratio)} ${
                                    val > 0 ? 'hover:scale-105 cursor-pointer' : 'cursor-default'
                                  } ${isSelected ? 'ring-2 ring-violet-600 dark:ring-white' : ''}`}
                                >
                                  {val > 0 ? fmtCompact(val) : '·'}
                                </button>
                              </td>
                            );
                          })}
                          <td className="p-3 text-right font-mono font-bold text-slate-900 dark:text-slate-100 bg-slate-50/60 dark:bg-slate-900/40 whitespace-nowrap">
                            {fmtCompact(rowTotals[cat])}
                          </td>
                          <td className="p-3 text-right font-mono text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-900/40">
                            {share}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100/90 dark:bg-slate-900 font-bold text-slate-900 dark:text-slate-100 border-t-2 border-slate-200 dark:border-slate-700">
                      <td className="p-3 sticky left-0 bg-slate-100 dark:bg-slate-900 z-10 border-r border-slate-200 dark:border-slate-700">
                        Monthly Total
                      </td>
                      {monthKeys.map(mk => (
                        <td key={mk} className="p-2.5 text-center font-mono text-[11px]">
                          {colTotals[mk] > 0 ? fmtCompact(colTotals[mk]) : '—'}
                        </td>
                      ))}
                      <td className="p-3 text-right font-mono whitespace-nowrap">
                        {fmt(grandTotal, currency)}
                      </td>
                      <td className="p-3 text-right font-mono">100%</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* VIEW 2: Proportional Category Treemap */}
          {viewMode === 'treemap' && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Visual Spending Map — tile size is proportional to total spend. Click any tile to inspect.
                </p>
              </div>
              <div className="h-[380px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <Treemap
                    data={treemapData}
                    dataKey="size"
                    stroke="#ffffff"
                    content={<CustomTreemapNode onSelect={(cat: string) => setDrill({ category: cat })} />}
                  >
                    <Tooltip
                      formatter={(val: any, _name: any, item: any) => [
                        `${fmt(Number(val), currency)} (${item?.payload?.pct || 0}%)`,
                        item?.payload?.name || 'Category',
                      ]}
                    />
                  </Treemap>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* VIEW 3: Stacked Monthly Trend */}
          {viewMode === 'trends' && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-4">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Month-by-Month Stacked Category Spending
              </p>
              <div className="h-[380px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stackedData} margin={{ top: 10, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={fmtCompact} />
                    <Tooltip formatter={(val: any) => fmt(Number(val), currency)} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {categories.slice(0, 7).map((cat, idx) => (
                      <Bar key={cat} dataKey={cat} stackId="a" fill={CAT_COLORS[idx % CAT_COLORS.length]} />
                    ))}
                    {categories.length > 7 && (
                      <Bar dataKey="Other Categories" stackId="a" fill="#94a3b8" />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Drilldown Drawer */}
          {drill && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border-2 border-violet-300 dark:border-violet-700 p-5 shadow-md space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                    🔍 Drilldown: {drill.category}
                    {drill.monthKey ? ` · ${monthLabel(drill.monthKey)}` : ' · All Selected Months'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {drillTxns.length} transaction(s) · Total{' '}
                    {fmt(drillTxns.reduce((s, t) => s + (Number(t.amount) || 0), 0), currency)}
                  </p>
                </div>
                <button
                  onClick={() => setDrill(null)}
                  className="px-3 py-1 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                >
                  ✕ Close
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-700 max-h-64 overflow-y-auto">
                {drillTxns.map(t => (
                  <div key={t.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 dark:text-slate-100 truncate">
                        {t.description || t.category}
                      </p>
                      <p className="text-[11px] text-slate-400">{String(t.date || '').slice(0, 10)}</p>
                    </div>
                    <span className="font-mono font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                      {fmt(Number(t.amount) || 0, normCur(t))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
