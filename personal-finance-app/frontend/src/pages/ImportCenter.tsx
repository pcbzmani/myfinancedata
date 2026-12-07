import { useEffect, useRef, useState } from 'react';
import { addRowsBulk, getRows, updateRow } from '../lib/api';
import {
  autoCategorize,
  CsvParseResult,
  normalizeImportDate,
  ParsedImportRow,
  ParsedInvestmentRow,
  ParsedTransactionRow,
  parseFinancialCsv,
  SAMPLE_BANK_STATEMENT_CSV,
  SAMPLE_ZERODHA_HOLDINGS_CSV,
} from '../lib/csvImporter';
import { parseSafeNumber, sanitizeCsvCell } from '../lib/security';

const TXN_CATEGORIES = [
  'Salary', 'Freelance', 'Food', 'Grocery', 'Transport', 'Shopping',
  'Rent', 'Medical', 'Entertainment', 'Utilities', 'Investments', 'Other',
];
const CURRENCIES = ['INR', 'QAR', 'USD', 'AED', 'SAR', 'EUR', 'GBP'];

function downloadSample(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ImportCenter() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [defaultCurrency, setDefaultCurrency] = useState('INR');
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<CsvParseResult | null>(null);
  const [rows, setRows] = useState<ParsedImportRow[]>([]);
  const [updateExistingHoldings, setUpdateExistingHoldings] = useState(true);
  const [importing, setImporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Manual column mapper state (fallback for unrecognized CSVs)
  const [mapDateCol, setMapDateCol] = useState(0);
  const [mapDescCol, setMapDescCol] = useState(1);
  const [mapAmtCol, setMapAmtCol] = useState(2);
  const [mapTypeMode, setMapTypeMode] = useState<'expense' | 'income' | 'auto'>('auto');

  const [existingInv, setExistingInv] = useState<any[]>([]);
  const [existingTxn, setExistingTxn] = useState<any[]>([]);

  const loadExisting = () => {
    Promise.all([
      getRows('investments').catch(() => []),
      getRows('transactions').catch(() => []),
    ]).then(([inv, txn]) => {
      setExistingInv(inv);
      setExistingTxn(txn);
    });
  };

  useEffect(() => {
    loadExisting();
  }, []);

  const processCsvText = (text: string, name: string) => {
    setStatusMsg(null);
    setFileName(name);
    const parsed = parseFinancialCsv(text, {
      defaultCurrency,
      existingInvestments: existingInv,
      existingTransactions: existingTxn,
    });
    setResult(parsed);
    setRows(parsed.rows);
    if (parsed.headers.length > 0) {
      setMapDateCol(0);
      setMapDescCol(Math.min(1, parsed.headers.length - 1));
      setMapAmtCol(Math.min(2, parsed.headers.length - 1));
    }
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setStatusMsg({ type: 'err', text: 'File is larger than 10 MB. Please upload a smaller CSV.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => processCsvText(String(reader.result || ''), file.name);
    reader.onerror = () => setStatusMsg({ type: 'err', text: 'Failed to read file.' });
    reader.readAsText(file);
  };

  const applyManualMapping = () => {
    if (!result || result.rawRows.length === 0) return;
    const mapped: ParsedTransactionRow[] = [];
    for (const r of result.rawRows) {
      const rawNum = parseSafeNumber(r[mapAmtCol]);
      const amt = Math.abs(rawNum);
      if (amt <= 0) continue;
      const date = normalizeImportDate(r[mapDateCol] || '');
      const desc = sanitizeCsvCell(r[mapDescCol] || '', 180) || 'Imported row';
      const type: 'income' | 'expense' =
        mapTypeMode === 'auto' ? (rawNum < 0 ? 'expense' : 'expense') : mapTypeMode;
      mapped.push({
        tempId: crypto.randomUUID(),
        target: 'transactions',
        type,
        category: autoCategorize(desc, type),
        amount: Math.round(amt * 100) / 100,
        currency: defaultCurrency,
        description: desc,
        date,
        selected: true,
        isDuplicate: false,
      });
    }
    setRows(mapped);
    setResult({ ...result, target: 'transactions', sourceLabel: 'Custom Mapped CSV', rows: mapped });
  };

  const toggleSelectAll = (checked: boolean) => {
    setRows(prev => prev.map(r => ({ ...r, selected: checked })));
  };

  const toggleRow = (tempId: string) => {
    setRows(prev => prev.map(r => (r.tempId === tempId ? { ...r, selected: !r.selected } : r)));
  };

  const updateRowField = (tempId: string, patch: Record<string, any>) => {
    setRows(prev => prev.map(r => (r.tempId === tempId ? ({ ...r, ...patch } as ParsedImportRow) : r)));
  };

  const selectedRows = rows.filter(r => r.selected);
  const duplicateCount = rows.filter(r => r.isDuplicate).length;

  const handleImport = async () => {
    if (!result || selectedRows.length === 0) return;
    setImporting(true);
    setStatusMsg(null);

    try {
      if (result.target === 'investments') {
        const toInsert: Record<string, any>[] = [];
        let updatedCount = 0;

        for (const item of selectedRows as ParsedInvestmentRow[]) {
          const payload = {
            type: item.type,
            name: item.name,
            symbol: item.symbol,
            units: item.units,
            buyPrice: item.buyPrice,
            amountInvested: item.amountInvested,
            currentValue: item.currentValue,
            date: item.date,
            notes: item.notes,
          };
          if (item.isDuplicate && item.existingId && updateExistingHoldings) {
            await updateRow('investments', item.existingId, payload);
            updatedCount++;
          } else {
            toInsert.push({ id: crypto.randomUUID(), ...payload });
          }
        }
        const insertedCount = toInsert.length > 0 ? await addRowsBulk('investments', toInsert) : 0;
        setStatusMsg({
          type: 'ok',
          text: `Success! Imported ${insertedCount} new holding(s)${updatedCount > 0 ? ` and updated ${updatedCount} existing holding(s)` : ''} into Investments.`,
        });
      } else {
        const toInsert = (selectedRows as ParsedTransactionRow[]).map(t => ({
          id: crypto.randomUUID(),
          type: t.type,
          category: t.category,
          amount: t.amount,
          currency: t.currency,
          description: t.description,
          date: t.date,
        }));
        const insertedCount = await addRowsBulk('transactions', toInsert);
        setStatusMsg({
          type: 'ok',
          text: `Success! Imported ${insertedCount} transaction(s) into your Daily Tracker.`,
        });
      }

      setRows([]);
      setResult(null);
      setFileName('');
      loadExisting();
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'Import failed. Check permissions or connection.' });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400">
              📥
            </span>
            Zerodha &amp; Bank CSV Importer
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Import holdings, tradebooks, mutual funds &amp; bank statements in seconds. 100% parsed privately in your browser.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-500 dark:text-slate-400">Bank CSV Currency:</label>
          <select
            value={defaultCurrency}
            onChange={e => setDefaultCurrency(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
          >
            {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      </div>

      {/* Supported Platforms Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { icon: '🪁', title: 'Zerodha Kite / Console', desc: 'Holdings CSV & Tradebook CSV with auto NSE/BSE live price tickers' },
          { icon: '🪙', title: 'Zerodha Coin & MFs', desc: 'Mutual fund holdings CSV with units, avg NAV & current value' },
          { icon: '📈', title: 'Groww / Upstox / Angel', desc: 'Broker holdings CSV with fuzzy column auto-detection' },
          { icon: '🏦', title: 'Bank Statements CSV', desc: 'HDFC, ICICI, SBI, Axis, QNB & generic CSVs with auto-categorizer' },
        ].map(card => (
          <div key={card.title} className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
            <div className="text-xl mb-1.5">{card.icon}</div>
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">{card.title}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">{card.desc}</p>
          </div>
        ))}
      </div>

      {/* Status Alert */}
      {statusMsg && (
        <div className={`px-4 py-3 rounded-xl text-sm font-medium border ${
          statusMsg.type === 'ok'
            ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
            : 'bg-rose-50 dark:bg-rose-900/20 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
        }`}>
          {statusMsg.text}
        </div>
      )}

      {/* Upload Dropzone */}
      <div
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => {
          e.preventDefault();
          setDragging(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
        onClick={() => fileRef.current?.click()}
        className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition-all ${
          dragging
            ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-900/20'
            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:border-violet-400'
        }`}
      >
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={e => handleFile(e.target.files?.[0])}
        />
        <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-violet-100 dark:bg-violet-900/40 text-violet-600 dark:text-violet-400 flex items-center justify-center text-2xl">
          📄
        </div>
        <p className="font-semibold text-slate-800 dark:text-slate-100">
          {fileName ? `Loaded: ${fileName}` : 'Drop your Zerodha or Bank CSV here, or click to browse'}
        </p>
        <p className="text-xs text-slate-400 mt-1">
          Zero server upload · Formula-injection sanitized · Automatic duplicate detection
        </p>

        <div
          className="flex flex-wrap items-center justify-center gap-2 mt-4"
          onClick={e => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => processCsvText(SAMPLE_ZERODHA_HOLDINGS_CSV, 'sample-zerodha-holdings.csv')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-violet-50 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/50"
          >
            ▶ Try Sample Zerodha CSV
          </button>
          <button
            type="button"
            onClick={() => processCsvText(SAMPLE_BANK_STATEMENT_CSV, 'sample-bank-statement.csv')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
          >
            ▶ Try Sample Bank CSV
          </button>
          <button
            type="button"
            onClick={() => downloadSample('zerodha-holdings-template.csv', SAMPLE_ZERODHA_HOLDINGS_CSV)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 underline"
          >
            Download Template
          </button>
        </div>
      </div>

      {/* How to export from Zerodha Guide */}
      {!result && (
        <div className="bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            How to Download CSV from Zerodha
          </h3>
          <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-disc ml-4">
            <li><strong>Kite Holdings:</strong> Open Kite Web → <em>Holdings</em> → click <strong>Download CSV</strong> (top right of table).</li>
            <li><strong>Console Tradebook:</strong> Open Console → <em>Reports → Tradebook</em> → select date range → <strong>Download CSV</strong>.</li>
            <li><strong>Coin Mutual Funds:</strong> Open Coin → <em>Portfolio</em> → export holdings as CSV.</li>
            <li><strong>Banks (HDFC / ICICI / SBI / QNB):</strong> Download Account Statement in <strong>CSV</strong> format and drop it above — preamble rows are automatically skipped!</li>
          </ul>
        </div>
      )}

      {/* Manual Mapper Fallback */}
      {result && result.sourceType === 'unknown' && result.headers.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl p-5 space-y-4">
          <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
            Custom CSV Column Mapper ({result.rawRows.length} rows found)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Date Column</label>
              <select value={mapDateCol} onChange={e => setMapDateCol(Number(e.target.value))} className="w-full px-2.5 py-2 rounded-xl text-xs border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800">
                {result.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Description Column</label>
              <select value={mapDescCol} onChange={e => setMapDescCol(Number(e.target.value))} className="w-full px-2.5 py-2 rounded-xl text-xs border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800">
                {result.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Amount Column</label>
              <select value={mapAmtCol} onChange={e => setMapAmtCol(Number(e.target.value))} className="w-full px-2.5 py-2 rounded-xl text-xs border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800">
                {result.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Row Type</label>
              <select value={mapTypeMode} onChange={e => setMapTypeMode(e.target.value as any)} className="w-full px-2.5 py-2 rounded-xl text-xs border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800">
                <option value="expense">All Expenses</option>
                <option value="income">All Income</option>
                <option value="auto">Auto (+/- sign)</option>
              </select>
            </div>
          </div>
          <button
            onClick={applyManualMapping}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
          >
            Preview Mapped Rows
          </button>
        </div>
      )}

      {/* Preview Table */}
      {result && rows.length > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300">
                  {result.sourceLabel}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {selectedRows.length} of {rows.length} selected
                </span>
                {duplicateCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                    {duplicateCount} already exist
                  </span>
                )}
              </div>
              {result.warnings.map((w, i) => (
                <p key={i} className="text-xs text-amber-600 dark:text-amber-400 mt-1">{w}</p>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {result.target === 'investments' && duplicateCount > 0 && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 mr-2">
                  <input
                    type="checkbox"
                    checked={updateExistingHoldings}
                    onChange={e => setUpdateExistingHoldings(e.target.checked)}
                  />
                  Update existing holdings on re-import
                </label>
              )}
              <button
                onClick={() => toggleSelectAll(selectedRows.length < rows.length)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300"
              >
                {selectedRows.length < rows.length ? 'Select All' : 'Deselect All'}
              </button>
              <button
                onClick={handleImport}
                disabled={importing || selectedRows.length === 0}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors disabled:opacity-50"
              >
                {importing
                  ? 'Importing...'
                  : `✓ Import ${selectedRows.length} ${result.target === 'investments' ? 'Holding(s)' : 'Transaction(s)'}`}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[460px]">
            {result.target === 'investments' ? (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 sticky top-0">
                  <tr>
                    <th className="p-3 w-8"></th>
                    <th className="p-3">Instrument / Name</th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Ticker</th>
                    <th className="p-3 text-right">Qty</th>
                    <th className="p-3 text-right">Avg Buy</th>
                    <th className="p-3 text-right">Invested</th>
                    <th className="p-3 text-right">Current Val</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {(rows as ParsedInvestmentRow[]).map(r => (
                    <tr key={r.tempId} className={r.selected ? '' : 'opacity-50'}>
                      <td className="p-3">
                        <input type="checkbox" checked={r.selected} onChange={() => toggleRow(r.tempId)} />
                      </td>
                      <td className="p-3 font-semibold text-slate-800 dark:text-slate-100">{r.name}</td>
                      <td className="p-3">
                        <select
                          value={r.type}
                          onChange={e => updateRowField(r.tempId, { type: e.target.value })}
                          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900"
                        >
                          <option value="stocks">Stocks</option>
                          <option value="mutual_fund">Mutual Fund</option>
                          <option value="gold">Gold</option>
                          <option value="bonds">Bonds</option>
                          <option value="other">Other</option>
                        </select>
                      </td>
                      <td className="p-3 font-mono text-slate-500">{r.symbol || '—'}</td>
                      <td className="p-3 text-right font-mono">{r.units}</td>
                      <td className="p-3 text-right font-mono">₹{r.buyPrice.toLocaleString('en-IN')}</td>
                      <td className="p-3 text-right font-mono">₹{r.amountInvested.toLocaleString('en-IN')}</td>
                      <td className="p-3 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        ₹{r.currentValue.toLocaleString('en-IN')}
                      </td>
                      <td className="p-3">
                        {r.isDuplicate ? (
                          <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                            Exists
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                            New
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 sticky top-0">
                  <tr>
                    <th className="p-3 w-8"></th>
                    <th className="p-3">Date</th>
                    <th className="p-3">Description</th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Category (Auto)</th>
                    <th className="p-3 text-right">Amount</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {(rows as ParsedTransactionRow[]).map(r => (
                    <tr key={r.tempId} className={r.selected ? '' : 'opacity-50'}>
                      <td className="p-3">
                        <input type="checkbox" checked={r.selected} onChange={() => toggleRow(r.tempId)} />
                      </td>
                      <td className="p-3 font-mono whitespace-nowrap">{r.date}</td>
                      <td className="p-3 max-w-xs truncate text-slate-800 dark:text-slate-100" title={r.description}>
                        {r.description}
                      </td>
                      <td className="p-3">
                        <select
                          value={r.type}
                          onChange={e => updateRowField(r.tempId, { type: e.target.value })}
                          className={`px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold ${
                            r.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          <option value="expense">Expense</option>
                          <option value="income">Income</option>
                        </select>
                      </td>
                      <td className="p-3">
                        <select
                          value={r.category}
                          onChange={e => updateRowField(r.tempId, { category: e.target.value })}
                          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900"
                        >
                          {TXN_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </td>
                      <td className={`p-3 text-right font-mono font-semibold whitespace-nowrap ${
                        r.type === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-800 dark:text-slate-100'
                      }`}>
                        {r.currency} {r.amount.toLocaleString('en-IN')}
                      </td>
                      <td className="p-3">
                        {r.isDuplicate ? (
                          <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                            Duplicate
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                            New
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
