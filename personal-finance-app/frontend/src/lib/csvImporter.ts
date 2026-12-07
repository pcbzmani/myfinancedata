import { parseSafeNumber, sanitizeCsvCell } from './security';

export type ImportSourceType =
  | 'zerodha_holdings'
  | 'zerodha_coin_mf'
  | 'zerodha_tradebook'
  | 'broker_holdings'
  | 'bank_statement'
  | 'unknown';

export type ImportTargetSheet = 'investments' | 'transactions';

export interface ParsedInvestmentRow {
  tempId: string;
  target: 'investments';
  type: 'stocks' | 'mutual_fund' | 'bonds' | 'gold' | 'other';
  name: string;
  symbol: string;
  units: number;
  buyPrice: number;
  amountInvested: number;
  currentValue: number;
  date: string;
  notes: string;
  selected: boolean;
  isDuplicate: boolean;
  existingId?: string;
}

export interface ParsedTransactionRow {
  tempId: string;
  target: 'transactions';
  type: 'income' | 'expense';
  category: string;
  amount: number;
  currency: string;
  description: string;
  date: string;
  selected: boolean;
  isDuplicate: boolean;
}

export type ParsedImportRow = ParsedInvestmentRow | ParsedTransactionRow;

export interface CsvParseResult {
  sourceType: ImportSourceType;
  sourceLabel: string;
  target: ImportTargetSheet;
  headers: string[];
  rawRows: string[][];
  rows: ParsedImportRow[];
  warnings: string[];
}

// ── RFC-4180 Compliant CSV Tokenizer (100% Client-Side) ──────────────────────

export function parseCsvText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, ''); // strip UTF-8 BOM
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell.trim());
        if (row.some(c => c !== '')) rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell.trim());
        if (row.some(c => c !== '')) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some(c => c !== '')) rows.push(row);
  }
  return rows;
}

// ── Date Normalization ───────────────────────────────────────────────────────

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

export function normalizeImportDate(raw: string): string {
  const today = new Date().toISOString().split('T')[0];
  if (!raw) return today;
  const s = raw.trim().replace(/^["']|["']$/g, '');

  // YYYY-MM-DD or YYYY/MM/DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;

  // DD-MMM-YYYY or DD MMM YYYY or DD-MMM-YY (e.g., 15-Mar-2026, 05 Jan 25)
  m = s.match(/^(\d{1,2})[\s/-]([A-Za-z]{3})[A-Za-z]*[\s/-](\d{2,4})$/);
  if (m) {
    const mon = MONTHS[m[2].toLowerCase()];
    if (mon) {
      const yr = m[3].length === 2 ? `20${m[3]}` : m[3];
      return `${yr}-${mon}-${m[1].padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY (Indian / GCC standard)
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const yr = m[3].length === 2 ? `20${m[3]}` : m[3];
    // Handle MM/DD/YYYY if second number > 12
    if (mo > 12 && d <= 12) {
      return `${yr}-${String(d).padStart(2, '0')}-${String(mo).padStart(2, '0')}`;
    }
    return `${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) return parsed.toISOString().split('T')[0];
  return today;
}

// ── Smart Auto-Categorizer (India + Qatar/GCC + Global) ──────────────────────

const CATEGORY_RULES: { category: string; pattern: RegExp }[] = [
  { category: 'Salary',        pattern: /\b(salary|payroll|stipend|bonus|dividend|interest credit|int\.pd)\b/i },
  { category: 'Freelance',     pattern: /\b(freelance|upwork|fiverr|consulting|client payment|invoice)\b/i },
  { category: 'Food',          pattern: /\b(swiggy|zomato|talabat|snoonu|deliveroo|uber\s*eats|mcdonald|kfc|burger|pizza|domino|starbucks|cafe|coffee|restaurant|hotel|bakery|biryani|chai|tea)\b/i },
  { category: 'Grocery',       pattern: /\b(lulu|carrefour|monoprix|al\s*meera|dmart|bigbasket|blinkit|zepto|instamart|jiomart|reliance\s*fresh|more\s*super|supermarket|grocery|vegetables|fruits|milk|spar|spinneys)\b/i },
  { category: 'Transport',     pattern: /\b(uber|ola|rapido|karwa|metro|rail|irctc|indigo|air\s*india|qatar\s*airways|emirates|petrol|fuel|diesel|woqod|hpcl|bpcl|iocl|shell|fastag|toll|parking|taxi|cab)\b/i },
  { category: 'Rent',          pattern: /\b(rent|landlord|nobroker|housing|lease|maintenance|society)\b/i },
  { category: 'Utilities',     pattern: /\b(electricity|eb\s*bill|bescom|tangedco|kahramaa|ooredoo|vodafone|airtel|jio|vi\b|bsnl|act\s*fibernet|broadband|wifi|internet|water\s*bill|gas\s*bill|indane|hp\s*gas|recharge|mobile\s*bill)\b/i },
  { category: 'Medical',       pattern: /\b(apollo|pharmacy|hospital|clinic|doctor|diagnostic|lab|medplus|1mg|pharmeasy|netmeds|kulud|hamad|aster|dental|medical|health)\b/i },
  { category: 'Shopping',      pattern: /\b(amazon|flipkart|myntra|ajio|nykaa|meesho|noon|ikea|decathlon|zara|h&m|uniqlo|mall|croma|reliance\s*digital|apple\s*store|cloth|shoes)\b/i },
  { category: 'Entertainment', pattern: /\b(netflix|spotify|youtube|hotstar|disney|prime\s*video|sonyliv|zee5|bookmyshow|pvr|inox|cinema|movie|steam|playstation|xbox|gaming)\b/i },
  { category: 'Investments',   pattern: /\b(zerodha|kite|coin|groww|upstox|angel\s*one|kuvera|sip|mutual\s*fund|iccl|clearing\s*corp|nps|ppf|lic|hdfc\s*life|sbi\s*life)\b/i },
];

export function autoCategorize(description: string, type: 'income' | 'expense'): string {
  const text = description || '';
  if (type === 'income') {
    if (/\b(salary|payroll)\b/i.test(text)) return 'Salary';
    if (/\b(freelance|upwork|client|consult)\b/i.test(text)) return 'Freelance';
    if (/\b(dividend|interest|refund|cashback)\b/i.test(text)) return 'Other';
    return 'Salary';
  }
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(text)) return rule.category;
  }
  return 'Other';
}

// ── Header Finder & Format Detector ──────────────────────────────────────────

function normHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findHeaderRowIndex(rows: string[][]): number {
  const keywords = [
    'instrument', 'symbol', 'tradingsymbol', 'fund', 'schemename', 'scrip',
    'date', 'txndate', 'valuedate', 'tradedate', 'narration', 'description',
    'particulars', 'amount', 'debit', 'credit', 'withdrawal', 'deposit', 'qty', 'quantity',
  ];
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const norms = rows[i].map(normHeader);
    const hits = norms.filter(h => keywords.some(k => h === k || h.includes(k))).length;
    if (hits >= 2) return i;
  }
  return 0;
}

function colIndex(headers: string[], candidates: string[]): number {
  const norms = headers.map(normHeader);
  for (const c of candidates) {
    const exact = norms.indexOf(c);
    if (exact >= 0) return exact;
  }
  for (const c of candidates) {
    const partial = norms.findIndex(h => h.includes(c));
    if (partial >= 0) return partial;
  }
  return -1;
}

function toYahooSymbol(rawSymbol: string, exchange = 'NSE'): string {
  const cleaned = sanitizeCsvCell(rawSymbol, 40)
    .toUpperCase()
    .replace(/-EQ$|-BE$|-BZ$|-SM$|-ST$/, '')
    .trim();
  if (!cleaned) return '';
  if (cleaned.endsWith('.NS') || cleaned.endsWith('.BO')) return cleaned;
  if (/^\d{6}$/.test(cleaned) || exchange.toUpperCase() === 'BSE') return `${cleaned}.BO`;
  return `${cleaned}.NS`;
}

// ── Main Auto-Detect & Parse Function ────────────────────────────────────────

export function parseFinancialCsv(
  csvText: string,
  options: {
    defaultCurrency?: string;
    existingInvestments?: any[];
    existingTransactions?: any[];
  } = {}
): CsvParseResult {
  const defaultCurrency = options.defaultCurrency || 'INR';
  const allRows = parseCsvText(csvText);
  const warnings: string[] = [];

  if (allRows.length < 2) {
    return {
      sourceType: 'unknown',
      sourceLabel: 'Empty or invalid CSV',
      target: 'transactions',
      headers: [],
      rawRows: [],
      rows: [],
      warnings: ['CSV file appears to be empty or has no data rows.'],
    };
  }

  const headerIdx = findHeaderRowIndex(allRows);
  const headers = allRows[headerIdx];
  const dataRows = allRows.slice(headerIdx + 1);
  const normHeaders = headers.map(normHeader);

  const has = (...keys: string[]) => keys.some(k => normHeaders.some(h => h === k || h.includes(k)));

  // Existing investment lookup for deduplication
  const existingInvMap = new Map<string, string>();
  for (const inv of options.existingInvestments || []) {
    const sym = String(inv.symbol || '').toUpperCase().trim();
    const nm = String(inv.name || '').toLowerCase().trim();
    if (sym) existingInvMap.set(`sym:${sym}`, inv.id);
    if (nm) existingInvMap.set(`name:${nm}`, inv.id);
  }

  // Existing transaction lookup for deduplication
  const existingTxnSet = new Set<string>();
  for (const t of options.existingTransactions || []) {
    const key = `${String(t.date || '').slice(0, 10)}|${Number(t.amount || 0).toFixed(2)}|${t.type}|${String(t.description || '').toLowerCase().trim().slice(0, 40)}`;
    existingTxnSet.add(key);
  }

  // ── 1. Zerodha Tradebook CSV ──────────────────────────────────────────────
  if (has('tradetype') && has('symbol', 'tradingsymbol') && has('quantity') && has('price')) {
    const symCol = colIndex(headers, ['symbol', 'tradingsymbol']);
    const typeCol = colIndex(headers, ['tradetype']);
    const qtyCol = colIndex(headers, ['quantity', 'qty']);
    const priceCol = colIndex(headers, ['price']);
    const exchCol = colIndex(headers, ['exchange']);
    const dateCol = colIndex(headers, ['tradedate', 'orderexecutiontime', 'date']);

    // Aggregate net holdings from buy/sell trades
    const agg = new Map<string, { symbol: string; exchange: string; buyQty: number; buyVal: number; sellQty: number; lastDate: string; lastPrice: number }>();
    for (const r of dataRows) {
      const rawSym = sanitizeCsvCell(r[symCol] || '', 40);
      if (!rawSym) continue;
      const qty = Math.abs(parseSafeNumber(r[qtyCol]));
      const price = Math.abs(parseSafeNumber(r[priceCol]));
      if (qty <= 0 || price <= 0) continue;
      const side = String(r[typeCol] || '').toLowerCase();
      const exch = exchCol >= 0 ? String(r[exchCol] || 'NSE') : 'NSE';
      const dt = dateCol >= 0 ? normalizeImportDate(r[dateCol]) : new Date().toISOString().split('T')[0];

      const cur = agg.get(rawSym) || { symbol: rawSym, exchange: exch, buyQty: 0, buyVal: 0, sellQty: 0, lastDate: dt, lastPrice: price };
      if (side.includes('sell')) {
        cur.sellQty += qty;
      } else {
        cur.buyQty += qty;
        cur.buyVal += qty * price;
      }
      if (dt >= cur.lastDate) {
        cur.lastDate = dt;
        cur.lastPrice = price;
      }
      agg.set(rawSym, cur);
    }

    const parsed: ParsedInvestmentRow[] = [];
    for (const [, v] of agg) {
      const netQty = Math.max(0, v.buyQty - v.sellQty);
      if (netQty <= 0) continue;
      const avgBuy = v.buyQty > 0 ? v.buyVal / v.buyQty : v.lastPrice;
      const invested = Math.round(netQty * avgBuy * 100) / 100;
      const currentVal = Math.round(netQty * v.lastPrice * 100) / 100;
      const yahooSym = toYahooSymbol(v.symbol, v.exchange);
      const existingId = existingInvMap.get(`sym:${yahooSym}`) || existingInvMap.get(`name:${v.symbol.toLowerCase()}`);

      parsed.push({
        tempId: crypto.randomUUID(),
        target: 'investments',
        type: 'stocks',
        name: v.symbol,
        symbol: yahooSym,
        units: netQty,
        buyPrice: Math.round(avgBuy * 100) / 100,
        amountInvested: invested,
        currentValue: currentVal,
        date: v.lastDate,
        notes: 'Imported from Zerodha Tradebook',
        selected: !existingId,
        isDuplicate: Boolean(existingId),
        existingId,
      });
    }

    warnings.push('Net open positions calculated from Buy/Sell trades. Closed positions (net qty = 0) are skipped.');
    return {
      sourceType: 'zerodha_tradebook',
      sourceLabel: 'Zerodha Console Tradebook',
      target: 'investments',
      headers,
      rawRows: dataRows,
      rows: parsed,
      warnings,
    };
  }

  // ── 2. Zerodha Coin Mutual Funds CSV ──────────────────────────────────────
  if (has('fund', 'schemename', 'scheme') && has('units', 'quantity', 'qty')) {
    const nameCol = colIndex(headers, ['fund', 'schemename', 'scheme', 'instrument']);
    const unitsCol = colIndex(headers, ['units', 'quantity', 'qty']);
    const avgCol = colIndex(headers, ['avgcost', 'avgnav', 'averageprice', 'buyprice']);
    const ltpCol = colIndex(headers, ['nav', 'ltp', 'currentnav', 'closingprice']);
    const curValCol = colIndex(headers, ['curval', 'currentvalue', 'value']);
    const invCol = colIndex(headers, ['invested', 'investedvalue', 'buyvalue']);

    const today = new Date().toISOString().split('T')[0];
    const parsed: ParsedInvestmentRow[] = [];

    for (const r of dataRows) {
      const name = sanitizeCsvCell(r[nameCol] || '', 120);
      if (!name || /^total$/i.test(name)) continue;
      const units = Math.abs(parseSafeNumber(r[unitsCol]));
      const buyPrice = avgCol >= 0 ? Math.abs(parseSafeNumber(r[avgCol])) : 0;
      const nav = ltpCol >= 0 ? Math.abs(parseSafeNumber(r[ltpCol])) : buyPrice;
      const invested = invCol >= 0 && parseSafeNumber(r[invCol]) > 0
        ? Math.abs(parseSafeNumber(r[invCol]))
        : Math.round(units * buyPrice * 100) / 100;
      const currentVal = curValCol >= 0 && parseSafeNumber(r[curValCol]) > 0
        ? Math.abs(parseSafeNumber(r[curValCol]))
        : Math.round(units * nav * 100) / 100;
      if (units <= 0 && invested <= 0 && currentVal <= 0) continue;

      const existingId = existingInvMap.get(`name:${name.toLowerCase()}`);
      parsed.push({
        tempId: crypto.randomUUID(),
        target: 'investments',
        type: 'mutual_fund',
        name,
        symbol: '',
        units,
        buyPrice: buyPrice || (units > 0 ? Math.round((invested / units) * 100) / 100 : 0),
        amountInvested: invested,
        currentValue: currentVal || invested,
        date: today,
        notes: 'Imported from Zerodha Coin / MF CSV',
        selected: !existingId,
        isDuplicate: Boolean(existingId),
        existingId,
      });
    }

    return {
      sourceType: 'zerodha_coin_mf',
      sourceLabel: 'Zerodha Coin / Mutual Funds CSV',
      target: 'investments',
      headers,
      rawRows: dataRows,
      rows: parsed,
      warnings,
    };
  }

  // ── 3. Zerodha Kite/Console Holdings or Generic Broker Holdings CSV ───────
  if (
    has('instrument', 'symbol', 'tradingsymbol', 'scrip', 'stockname') &&
    has('qty', 'quantity', 'quantityavailable') &&
    has('avgcost', 'averageprice', 'avgprice', 'ltp', 'curval', 'previousclosingprice', 'buyprice')
  ) {
    const isZerodha = has('instrument', 'curval', 'netchg', 'quantityavailable', 'isin');
    const symCol = colIndex(headers, ['instrument', 'symbol', 'tradingsymbol', 'scrip', 'stockname']);
    const qtyCol = colIndex(headers, ['qty', 'quantityavailable', 'quantity']);
    const avgCol = colIndex(headers, ['avgcost', 'averageprice', 'avgprice', 'buyprice', 'avgbuyprice']);
    const ltpCol = colIndex(headers, ['ltp', 'previousclosingprice', 'closingprice', 'lastprice', 'cmp']);
    const curValCol = colIndex(headers, ['curval', 'currentvalue', 'marketvalue']);
    const invCol = colIndex(headers, ['invested', 'investedvalue', 'buyvalue']);
    const exchCol = colIndex(headers, ['exchange']);

    const today = new Date().toISOString().split('T')[0];
    const parsed: ParsedInvestmentRow[] = [];

    for (const r of dataRows) {
      const rawName = sanitizeCsvCell(r[symCol] || '', 100);
      if (!rawName || /^total$/i.test(rawName)) continue;
      const units = Math.abs(parseSafeNumber(r[qtyCol]));
      if (units <= 0) continue;

      const buyPrice = avgCol >= 0 ? Math.abs(parseSafeNumber(r[avgCol])) : 0;
      const ltp = ltpCol >= 0 ? Math.abs(parseSafeNumber(r[ltpCol])) : buyPrice;
      const invested = invCol >= 0 && parseSafeNumber(r[invCol]) > 0
        ? Math.abs(parseSafeNumber(r[invCol]))
        : Math.round(units * buyPrice * 100) / 100;
      const currentVal = curValCol >= 0 && parseSafeNumber(r[curValCol]) > 0
        ? Math.abs(parseSafeNumber(r[curValCol]))
        : Math.round(units * ltp * 100) / 100;

      const isBondOrSgb = /^SGB|G-SEC|TBILL|SDL/i.test(rawName);
      const isEtfOrGold = /GOLDBEES|GOLDETF|SGB/i.test(rawName);
      const invType: ParsedInvestmentRow['type'] = isEtfOrGold ? 'gold' : isBondOrSgb ? 'bonds' : 'stocks';
      const exch = exchCol >= 0 ? String(r[exchCol] || 'NSE') : 'NSE';
      const yahooSym = toYahooSymbol(rawName, exch);
      const existingId = existingInvMap.get(`sym:${yahooSym}`) || existingInvMap.get(`name:${rawName.toLowerCase()}`);

      parsed.push({
        tempId: crypto.randomUUID(),
        target: 'investments',
        type: invType,
        name: rawName,
        symbol: yahooSym,
        units,
        buyPrice: buyPrice || (units > 0 ? Math.round((invested / units) * 100) / 100 : 0),
        amountInvested: invested,
        currentValue: currentVal || invested,
        date: today,
        notes: isZerodha ? 'Imported from Zerodha Holdings' : 'Imported from Broker CSV',
        selected: !existingId,
        isDuplicate: Boolean(existingId),
        existingId,
      });
    }

    return {
      sourceType: isZerodha ? 'zerodha_holdings' : 'broker_holdings',
      sourceLabel: isZerodha ? 'Zerodha Kite / Console Holdings' : 'Broker Holdings CSV',
      target: 'investments',
      headers,
      rawRows: dataRows,
      rows: parsed,
      warnings,
    };
  }

  // ── 4. Bank Statement / Expense CSV ───────────────────────────────────────
  const dateCol = colIndex(headers, ['date', 'txndate', 'transactiondate', 'valuedate', 'postingdate']);
  const descCol = colIndex(headers, ['narration', 'description', 'particulars', 'remarks', 'details', 'merchant', 'memo', 'title']);
  const debitCol = colIndex(headers, ['withdrawal', 'withdrawalamt', 'debit', 'debitamount', 'dr', 'outflow', 'spent']);
  const creditCol = colIndex(headers, ['deposit', 'depositamt', 'credit', 'creditamount', 'cr', 'inflow', 'received']);
  const amountCol = colIndex(headers, ['amount', 'txnamount', 'value']);
  const typeCol = colIndex(headers, ['type', 'drcr', 'crdr', 'transactiontype']);
  const catCol = colIndex(headers, ['category', 'tag']);
  const curCol = colIndex(headers, ['currency', 'ccy']);

  if (dateCol >= 0 && (debitCol >= 0 || creditCol >= 0 || amountCol >= 0)) {
    const parsed: ParsedTransactionRow[] = [];

    for (const r of dataRows) {
      const rawDate = r[dateCol];
      if (!rawDate || /opening\s*balance|closing\s*balance|statement\s*summary/i.test(r.join(' '))) continue;

      let type: 'income' | 'expense' = 'expense';
      let amount = 0;

      if (debitCol >= 0 || creditCol >= 0) {
        const dr = debitCol >= 0 ? Math.abs(parseSafeNumber(r[debitCol])) : 0;
        const cr = creditCol >= 0 ? Math.abs(parseSafeNumber(r[creditCol])) : 0;
        if (cr > 0 && dr === 0) {
          type = 'income';
          amount = cr;
        } else if (dr > 0) {
          type = 'expense';
          amount = dr;
        }
      } else if (amountCol >= 0) {
        const rawAmtStr = String(r[amountCol] || '').trim();
        const rawNum = parseSafeNumber(rawAmtStr);
        amount = Math.abs(rawNum);
        const typeText = typeCol >= 0 ? String(r[typeCol] || '').toLowerCase() : '';

        if (typeText.includes('cr') || typeText.includes('income') || typeText.includes('deposit')) {
          type = 'income';
        } else if (typeText.includes('dr') || typeText.includes('expense') || typeText.includes('debit')) {
          type = 'expense';
        } else if (/cr$/i.test(rawAmtStr)) {
          type = 'income';
        } else if (rawNum < 0) {
          type = 'expense';
        } else {
          // Positive amount with no type column: check narration cues
          const descSample = descCol >= 0 ? String(r[descCol] || '') : '';
          type = /\b(salary|credit|refund|dividend|interest|received)\b/i.test(descSample) ? 'income' : 'expense';
        }
      }

      if (amount <= 0) continue;

      const date = normalizeImportDate(rawDate);
      const description = sanitizeCsvCell(descCol >= 0 ? r[descCol] : '', 180) || 'Imported transaction';
      const csvCat = catCol >= 0 ? sanitizeCsvCell(r[catCol], 40) : '';
      const category = csvCat || autoCategorize(description, type);
      const currency = (curCol >= 0 ? sanitizeCsvCell(r[curCol], 6).toUpperCase() : '') || defaultCurrency;

      const dedupKey = `${date}|${amount.toFixed(2)}|${type}|${description.toLowerCase().trim().slice(0, 40)}`;
      const isDuplicate = existingTxnSet.has(dedupKey);

      parsed.push({
        tempId: crypto.randomUUID(),
        target: 'transactions',
        type,
        category,
        amount: Math.round(amount * 100) / 100,
        currency,
        description,
        date,
        selected: !isDuplicate,
        isDuplicate,
      });
    }

    return {
      sourceType: 'bank_statement',
      sourceLabel: 'Bank Statement / Expense CSV',
      target: 'transactions',
      headers,
      rawRows: dataRows,
      rows: parsed,
      warnings,
    };
  }

  return {
    sourceType: 'unknown',
    sourceLabel: 'Unrecognized CSV Format — Use Manual Column Mapper',
    target: 'transactions',
    headers,
    rawRows: dataRows,
    rows: [],
    warnings: ['Could not auto-detect headers. Map columns manually below to import any CSV.'],
  };
}

// ── Sample CSV Generators (for easy testing & onboarding) ────────────────────

export const SAMPLE_ZERODHA_HOLDINGS_CSV = `Instrument,Qty.,Avg. cost,LTP,Cur. val,P&L,Net chg.,Day chg.
TCS,15,3420.50,3985.00,59775.00,8467.50,16.50,0.45
INFY,30,1410.00,1625.00,48750.00,6450.00,15.25,0.82
HDFCBANK,25,1520.00,1690.00,42250.00,4250.00,11.18,-0.20
RELIANCE,12,2650.00,2940.00,35280.00,3480.00,10.94,0.65
GOLDBEES,100,56.40,68.20,6820.00,1180.00,20.92,0.35`;

export const SAMPLE_BANK_STATEMENT_CSV = `Date,Narration,Withdrawal Amt.,Deposit Amt.,Currency
2026-11-01,Monthly Salary Credit NEFT,,14500,QAR
2026-11-03,Lulu Hypermarket Groceries,420.50,,QAR
2026-11-05,Talabat Dinner Order,85.00,,QAR
2026-11-07,Kahramaa Electricity & Water Bill,260.00,,QAR
2026-11-10,Woqod Petrol Station,140.00,,QAR
2026-11-14,Apollo Pharmacy Medicines,95.00,,QAR
2026-11-18,Amazon Shopping Electronics,310.00,,QAR
2026-11-22,Netflix Subscription,45.00,,QAR`;
