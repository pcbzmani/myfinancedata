import { useEffect, useState } from 'react';
import { getScriptUrl, setScriptUrl, ping, isLocalMode, getStorageBackend } from '../lib/api';
import { idbTotalCount, idbImportAll, downloadBackup } from '../lib/idb';
import ExportButtons from '../components/ExportButtons';
import {
  notificationsGranted,
  isNotifDisabled,
  requestPermission,
  setNotifEnabled,
  fireTestNotification,
} from '../lib/notifications';

const SPLITIT_SCRIPT_CODE = `// SplitIt — Google Apps Script
// Deploy: New Deployment → Web App → Execute as: Me → Who has access: Anyone
// Use a SEPARATE Google Sheet from your MyFinance sheet.

function doGet(e) {
  try {
    const action = e.parameter.action || 'read';
    if (action === 'read') return readGroups();
    const raw = e.parameter.data;
    if (!raw) return reply({status: "no data"});
    writeToSheet(JSON.parse(decodeURIComponent(raw)));
    return reply({status: "ok"});
  } catch(err) {
    return reply({status: "error", msg: err.toString()});
  }
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    writeToSheet(data);
    return reply({status: "ok"});
  } catch(err) {
    return reply({status: "error", msg: err.toString()});
  }
}

function readGroups() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const meta = ss.getSheetByName('_meta');
  if (!meta) return reply({groups: []});
  let metaData;
  try {
    metaData = JSON.parse(meta.getRange(1,1).getValue()) || {groups: []};
  } catch(e) {
    return reply({groups: []});
  }
  const groups = metaData.groups.map(g => {
    const dataSheet = ss.getSheetByName(g.id + ' — Data');
    let expenses = g.expenses || [];
    if (dataSheet && dataSheet.getLastRow() > 1) {
      const rows = dataSheet.getRange(2, 1, dataSheet.getLastRow() - 1, 9).getValues();
      expenses = rows.filter(r => r[0]).map(r => ({
        id: r[0], date: r[1], desc: r[2], category: r[3],
        amount: parseFloat(r[4]) || 0, currency: r[5], paidBy: r[6],
        splits: tryParseJSON(r[7], {}), splitMode: r[8] || 'equal'
      }));
    }
    const {expenses: _omit, ...gMeta} = g;
    return {...gMeta, expenses};
  });
  return reply({groups});
}

function tryParseJSON(str, fallback) {
  try { return JSON.parse(str); } catch(_) { return fallback; }
}

function writeToSheet(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cur = data.currency || "QAR";
  const grp = (data.groupName || "Default").replace(/[:\\\\/?*[\\]]/g, "").substring(0, 25);
  function getOrCreate(name, hide) {
    let sh = ss.getSheetByName(name);
    if (!sh) { sh = ss.insertSheet(name); if (hide) sh.hideSheet(); }
    return sh;
  }
  let meta = ss.getSheetByName('_meta');
  if (!meta) { meta = ss.insertSheet('_meta'); meta.hideSheet(); }
  let existing = {groups: []};
  try { existing = JSON.parse(meta.getRange(1,1).getValue()) || {groups: []}; } catch(e) {}
  const idIdx = data.groupId ? existing.groups.findIndex(g => g.id === data.groupId) : -1;
  const nameIdx = idIdx < 0 ? existing.groups.findIndex(g => g.name === data.groupName) : -1;
  const canonicalId = idIdx >= 0 ? existing.groups[idIdx].id : nameIdx >= 0 ? existing.groups[nameIdx].id : (data.groupId || data.groupName);
  const gMeta = { id: canonicalId, name: data.groupName, emoji: data.groupEmoji || '👥', currency: cur, members: data.members || [] };
  const finalIdx = idIdx >= 0 ? idIdx : nameIdx;
  if (finalIdx >= 0) existing.groups[finalIdx] = gMeta;
  else existing.groups.push(gMeta);
  meta.getRange(1,1).setValue(JSON.stringify(existing));
  const dataTab = getOrCreate(canonicalId + ' — Data', true);
  dataTab.clearContents();
  dataTab.appendRow(['id','date','desc','category','amount','currency','paidBy','splits','splitMode']);
  (data.expenses || []).forEach(exp => {
    dataTab.appendRow([exp.id, exp.date, exp.desc, exp.category, parseFloat(exp.amount).toFixed(2), exp.currency || cur, exp.paidBy, JSON.stringify(exp.splits || {}), exp.splitMode || 'equal']);
  });
  const sh = getOrCreate(grp + ' — Expenses');
  sh.clearContents();
  sh.appendRow(['ID','Date','Description','Category','Amount','Currency','Paid By','Split Details']);
  (data.expenses || []).forEach(exp => {
    const splits = Object.entries(exp.splits || {}).filter(([, v]) => parseFloat(v) > 0).map(([k, v]) => k + ': ' + parseFloat(v).toFixed(2)).join(' | ');
    sh.appendRow([exp.id, exp.date, exp.desc, exp.category, parseFloat(exp.amount).toFixed(2), exp.currency || cur, exp.paidBy, splits]);
  });
  const msh = getOrCreate(grp + ' — Members');
  msh.clearContents();
  msh.appendRow(['Member']);
  (data.members || []).forEach(m => msh.appendRow([m]));
  const bsh = getOrCreate(grp + ' — Balances');
  bsh.clearContents();
  bsh.appendRow(['Member','Balance','Currency','Status']);
  const bal = {};
  (data.members || []).forEach(m => bal[m] = 0);
  (data.expenses || []).forEach(exp => {
    bal[exp.paidBy] = (bal[exp.paidBy] || 0) + parseFloat(exp.amount);
    Object.entries(exp.splits || {}).forEach(([m, v]) => { bal[m] = (bal[m] || 0) - parseFloat(v); });
  });
  Object.entries(bal).forEach(([m, b]) => {
    bsh.appendRow([m, parseFloat(b).toFixed(2), cur, b > 0.01 ? 'Is Owed' : b < -0.01 ? 'Owes' : 'Settled Up']);
  });
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}`;

const SCRIPT_CODE = `/*** Personal Finance App — Google Apps Script Backend
 * ===================================================
 * HOW TO DEPLOY:
 * 1. Open your Google Sheet → Extensions → Apps Script
 * 2. Delete any existing code and paste THIS entire file
 * 3. Click "Deploy" → "New Deployment"
 * 4. Type: Web app
 * 5. Execute as: Me
 * 6. Who has access: Anyone
 * 7. Click Deploy → copy the Web app URL
 * 8. Paste that URL in the app's Settings page
 */

function doGet(e) {
  const output = ContentService.createTextOutput();
  output.setMimeType(ContentService.MimeType.JSON);

  try {
    const action = e.parameter.action || 'read';
    const sheetName = e.parameter.sheet;
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let result;

    if (action === 'ping') {
      result = { ok: true };
    } else if (action === 'read') {
      result = readSheet(ss, sheetName);
    } else if (action === 'add') {
      const data = JSON.parse(e.parameter.data);
      result = addRow(ss, sheetName, data);
    } else if (action === 'update') {
      const updates = JSON.parse(e.parameter.data);
      result = updateRow(ss, sheetName, e.parameter.id, updates);
    } else if (action === 'delete') {
      result = deleteRow(ss, sheetName, e.parameter.id);
    } else if (action === 'fixFormulas') {
      fixAllFormulas();
      result = { ok: true, message: 'Formulas refreshed' };
    } else if (action === 'setupMarket') {
      setupMarketSheet(ss);
      result = { ok: true, message: 'market_rates sheet ready' };
    } else if (action === 'readMarket') {
      result = readMarketRates(ss);
    } else {
      result = { error: 'Unknown action: ' + action };
    }

    output.setContent(JSON.stringify(result));
  } catch (err) {
    output.setContent(JSON.stringify({ error: err.toString() }));
  }

  return output;
}

function readSheet(ss, name) {
  const sheet = ss.getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return { data: [] };

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const rows = values.slice(1).map(function(row) {
    const obj = {};
    headers.forEach(function(h, i) { obj[h] = row[i]; });
    return obj;
  });
  return { data: rows };
}

function addRow(ss, name, data) {
  let sheet = ss.getSheetByName(name);
  let headerRow;

  if (!sheet) {
    sheet = ss.insertSheet(name);
    headerRow = Object.keys(data);
    const headerRange = sheet.getRange(1, 1, 1, headerRow.length);
    headerRange.setValues([headerRow]);
    headerRange.setFontWeight('bold').setBackground('#7c3aed').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    sheet.setColumnWidths(1, headerRow.length, 150);
  } else {
    const lastCol = sheet.getLastColumn();
    if (lastCol === 0) return { error: 'Sheet has no columns' };
    headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  }

  const row = headerRow.map(function(h) {
    return data[h] !== undefined ? data[h] : '';
  });
  sheet.appendRow(row);

  if (name === 'investments' && data.symbol &&
      (data.type === 'stocks' || data.type === 'mutual_fund')) {

    const lastRow = sheet.getLastRow();
    const currentValueCol = headerRow.indexOf('currentValue') + 1;
    const unitsCol = headerRow.indexOf('units') + 1;
    const symbolCol = headerRow.indexOf('symbol') + 1;

    if (currentValueCol > 0 && unitsCol > 0 && symbolCol > 0) {
      const unitsCell = colLetter(unitsCol) + lastRow;
      const symbolCell = colLetter(symbolCol) + lastRow;
      var formula = buildFormula(data.type, data.symbol, unitsCell, symbolCell, data.amountInvested || 0);
      if (formula) sheet.getRange(lastRow, currentValueCol).setFormula(formula);
    }
  }

  return { success: true };
}

function updateRow(ss, name, id, updates) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) return { error: 'Sheet not found: ' + name };

  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var idCol = headers.indexOf('id');
  if (idCol < 0) return { error: 'No id column' };

  for (var i = 1; i < values.length; i++) {
    if (String(values[i][idCol]) === String(id)) {
      var rowNum = i + 1;
      var updatedRow = values[i].slice();

      // Generic: update any field in updates that exists as a header (never overwrite id)
      Object.keys(updates).forEach(function(key) {
        if (key === 'id') return;
        var col = headers.indexOf(key);
        if (col >= 0) updatedRow[col] = updates[key];
      });

      // Investment-specific: recompute amountInvested from units * buyPrice
      var unitsCol    = headers.indexOf('units');
      var buyPriceCol = headers.indexOf('buyPrice');
      var amountCol   = headers.indexOf('amountInvested');
      if (unitsCol >= 0 && buyPriceCol >= 0 && amountCol >= 0) {
        var units    = Number(updatedRow[unitsCol]);
        var buyPrice = Number(updatedRow[buyPriceCol]);
        if (units > 0 && buyPrice > 0) updatedRow[amountCol] = units * buyPrice;
      }

      sheet.getRange(rowNum, 1, 1, updatedRow.length).setValues([updatedRow]);

      // Investment-specific: re-stamp GOOGLEFINANCE formula for stocks/MF
      var typeCol         = headers.indexOf('type');
      var symbolCol       = headers.indexOf('symbol');
      var currentValueCol = headers.indexOf('currentValue');
      if (typeCol >= 0 && symbolCol >= 0 && currentValueCol >= 0) {
        var type   = String(values[i][typeCol] || '').trim();
        var symbol = String(values[i][symbolCol] || '').trim();
        if ((type === 'stocks' || type === 'mutual_fund') && symbol) {
          var amountInvested = amountCol >= 0 ? Number(updatedRow[amountCol]) : 0;
          var unitsCell  = colLetter(unitsCol + 1) + rowNum;
          var symbolCell = colLetter(symbolCol + 1) + rowNum;
          var formula = buildFormula(type, symbol, unitsCell, symbolCell, amountInvested);
          if (formula) sheet.getRange(rowNum, currentValueCol + 1).setFormula(formula);
        }
      }

      return { success: true };
    }
  }
  return { error: 'Row not found' };
}

function buildFormula(type, symbol, unitsCell, symbolCell, fallback) {
  if (type === 'stocks') {
    var sym = String(symbol).trim().toUpperCase();
    var gfTicker;
    if (sym.endsWith('.BO')) {
      gfTicker = 'BOM:' + sym.slice(0, -3);
    } else {
      gfTicker = 'NSE:' + (sym.endsWith('.NS') ? sym.slice(0, -3) : sym);
    }
    return '=IFERROR(GOOGLEFINANCE("' + gfTicker + '","price")*' + unitsCell + ',' + (fallback || 0) + ')';
  }
  if (type === 'mutual_fund') {
    return '=IFERROR(GOOGLEFINANCE(' + symbolCell + ')*' + unitsCell + ',' + (fallback || 0) + ')';
  }
  return null;
}

function fixAllFormulas() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = null;
  var allSheets = ss.getSheets();
  for (var s = 0; s < allSheets.length; s++) {
    if (allSheets[s].getName().toLowerCase() === 'investments') {
      sheet = allSheets[s];
      break;
    }
  }
  if (!sheet || sheet.getLastRow() < 2) return;

  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var typeCol         = headers.indexOf('type');
  var symbolCol       = headers.indexOf('symbol');
  var unitsCol        = headers.indexOf('units');
  var amountCol       = headers.indexOf('amountInvested');
  var currentValueCol = headers.indexOf('currentValue');
  if (typeCol < 0 || symbolCol < 0 || unitsCol < 0 || currentValueCol < 0) return;

  for (var i = 1; i < data.length; i++) {
    var rowNum = i + 1;
    var type   = String(data[i][typeCol]).trim();
    var symbol = String(data[i][symbolCol]).trim();
    if (!symbol || (type !== 'stocks' && type !== 'mutual_fund')) continue;
    var invested   = Number(data[i][amountCol]) || 0;
    var unitsCell  = colLetter(unitsCol  + 1) + rowNum;
    var symbolCell = colLetter(symbolCol + 1) + rowNum;
    var formula = buildFormula(type, symbol, unitsCell, symbolCell, invested);
    if (formula) sheet.getRange(rowNum, currentValueCol + 1).setFormula(formula);
  }
}

function onOpen() {
  fixAllFormulas();
}

function colLetter(col) {
  var letter = '';
  while (col > 0) {
    var rem = (col - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    col = Math.floor((col - 1) / 26);
  }
  return letter;
}

function deleteRow(ss, name, id) {
  const sheet = ss.getSheetByName(name);
  if (!sheet) return { error: 'Sheet not found: ' + name };
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idCol = headers.indexOf('id');
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idCol]) === String(id)) {
      sheet.deleteRow(i + 1);
      return { success: true };
    }
  }
  return { error: 'Row not found' };
}

function setupMarketSheet(ss) {
  var name = 'market_rates';
  var sheet = ss.getSheetByName(name);
  if (sheet) ss.deleteSheet(sheet);
  sheet = ss.insertSheet(name);

  var hdr = sheet.getRange(1, 1, 1, 4);
  hdr.setValues([['key', 'price', 'change', 'changePct']]);
  hdr.setFontWeight('bold').setBackground('#7c3aed').setFontColor('#ffffff');
  sheet.setFrozenRows(1);
  sheet.setColumnWidths(1, 4, 160);

  var keys = [
    ['nifty50'], ['bankNifty'], ['nasdaq'], ['sp500'],
    ['shanghai'], ['hangSeng'], ['nikkei'], ['kospi'],
    ['usdInr'], ['qarInr'], ['goldInr'], ['goldQar']
  ];
  sheet.getRange(2, 1, keys.length, 1).setValues(keys);

  var f = [
    ['=GOOGLEFINANCE("INDEXNSE:NIFTY_50","price")',
     '=IFERROR(GOOGLEFINANCE("INDEXNSE:NIFTY_50","change"),0)',
     '=IFERROR(GOOGLEFINANCE("INDEXNSE:NIFTY_50","changepct"),0)'],
    ['=GOOGLEFINANCE("INDEXNSE:NIFTY_BANK","price")',
     '=IFERROR(GOOGLEFINANCE("INDEXNSE:NIFTY_BANK","change"),0)',
     '=IFERROR(GOOGLEFINANCE("INDEXNSE:NIFTY_BANK","changepct"),0)'],
    ['=GOOGLEFINANCE("INDEXNASDAQ:NDX","price")',
     '=IFERROR(GOOGLEFINANCE("INDEXNASDAQ:NDX","change"),0)',
     '=IFERROR(GOOGLEFINANCE("INDEXNASDAQ:NDX","changepct"),0)'],
    ['=GOOGLEFINANCE("INDEXSP:.INX","price")',
     '=IFERROR(GOOGLEFINANCE("INDEXSP:.INX","change"),0)',
     '=IFERROR(GOOGLEFINANCE("INDEXSP:.INX","changepct"),0)'],
    ['=GOOGLEFINANCE("SHA:000001","price")',
     '=IFERROR(GOOGLEFINANCE("SHA:000001","change"),0)',
     '=IFERROR(GOOGLEFINANCE("SHA:000001","changepct"),0)'],
    ['=GOOGLEFINANCE("INDEXHANGSENG:HSI","price")',
     '=IFERROR(GOOGLEFINANCE("INDEXHANGSENG:HSI","change"),0)',
     '=IFERROR(GOOGLEFINANCE("INDEXHANGSENG:HSI","changepct"),0)'],
    ['=GOOGLEFINANCE("INDEXNIKKEI:NI225","price")',
     '=IFERROR(GOOGLEFINANCE("INDEXNIKKEI:NI225","change"),0)',
     '=IFERROR(GOOGLEFINANCE("INDEXNIKKEI:NI225","changepct"),0)'],
    ['=GOOGLEFINANCE("KRX:KOSPI","price")',
     '=IFERROR(GOOGLEFINANCE("KRX:KOSPI","change"),0)',
     '=IFERROR(GOOGLEFINANCE("KRX:KOSPI","changepct"),0)'],
    ['=GOOGLEFINANCE("CURRENCY:USDINR")',
     '=IFERROR(GOOGLEFINANCE("CURRENCY:USDINR","change"),0)',
     '=IFERROR(GOOGLEFINANCE("CURRENCY:USDINR","changepct"),0)'],
    ['=GOOGLEFINANCE("CURRENCY:QARINR")',
     '=IFERROR(GOOGLEFINANCE("CURRENCY:QARINR","change"),0)',
     '=IFERROR(GOOGLEFINANCE("CURRENCY:QARINR","changepct"),0)'],
    ['=(GOOGLEFINANCE("GLD")*10*GOOGLEFINANCE("CURRENCY:USDINR"))/31.1035',
     '=(IFERROR(GOOGLEFINANCE("GLD","change"),0)*10*GOOGLEFINANCE("CURRENCY:USDINR"))/31.1035',
     '=IFERROR(GOOGLEFINANCE("GLD","changepct"),0)'],
    ['=(GOOGLEFINANCE("GLD")*10*GOOGLEFINANCE("CURRENCY:USDQAR"))/31.1035',
     '=(IFERROR(GOOGLEFINANCE("GLD","change"),0)*10*GOOGLEFINANCE("CURRENCY:USDQAR"))/31.1035',
     '=IFERROR(GOOGLEFINANCE("GLD","changepct"),0)']
  ];

  sheet.getRange(2, 2, f.length, 3).setFormulas(f);
}

function readMarketRates(ss) {
  var sheet = ss.getSheetByName('market_rates');
  if (!sheet) {
    setupMarketSheet(ss);
    sheet = ss.getSheetByName('market_rates');
  }
  if (!sheet || sheet.getLastRow() < 2) return { data: {} };

  var values = sheet.getDataRange().getValues();
  var data = {};
  for (var i = 1; i < values.length; i++) {
    var key       = String(values[i][0]).trim();
    var price     = values[i][1];
    var change    = values[i][2];
    var changePct = values[i][3];
    if (key && typeof price === 'number' && !isNaN(price) && price > 0) {
      data[key] = {
        price:     price,
        change:    typeof change    === 'number' ? change    : 0,
        changePct: typeof changePct === 'number' ? changePct : 0
      };
    }
  }
  return { data: data };
}`;

type ChangelogEntry = {
  version: string;
  date: string;
  badge: string | null;
  badgeColor: 'violet' | 'emerald';
  title: string;
  items: string[];
};

const CHANGELOG: ChangelogEntry[] = [
  {
    version: 'v2.4.0', date: 'May 2025', badge: 'latest', badgeColor: 'violet',
    title: 'NRI Document Guide + Auto Tax Dates',
    items: [
      '📋 NRI ITR Document Collection Guide — 17-document checklist with progress tracker, tabbed by source (IT Portal, Bank, Broker, Qatar DTAA, Identity, Property)',
      '🗓 Key Dates now auto-compute from system date — FY/AY labels update every year automatically, no code change needed',
      '🤖 Improved AIS PDF parser — window-based extraction handles real AIS format; paste fallback for scanned PDFs',
      '📋 NRI Docs button added to Document Checklist sidebar (visible even when embedded in iframe)',
    ],
  },
  {
    version: 'v2.3.0', date: 'Apr 2025', badge: null, badgeColor: 'violet',
    title: 'Income Tax Assistant',
    items: [
      '🇮🇳 Full ITR filing assistant — guided chat, Old vs New regime comparison, ITR form recommender',
      '📄 AIS upload to auto-fill income details from incometax.gov.in PDF',
      '📊 Live Tax Estimate sidebar — updates as you answer each question',
      '📋 Personalised document checklist + PDF download',
      '💡 Built-in tax Q&A (capital gains, HRA, 80C, DTAA, NRI rules)',
    ],
  },
  {
    version: 'v2.2.0', date: 'Mar 2025', badge: null, badgeColor: 'violet',
    title: 'UPI Donation + Free AI Tier',
    items: [
      '☕ UPI donation via GPay / PhonePe / Paytm — zero fees, QR code',
      '🔒 UPI ID served from backend only — never exposed in frontend code',
      '🤖 AI Finance Analyst now free (2 reports/day, IP-based) — no API key needed',
      '📈 Cumulative cashflow chart, pie chart segment highlight',
      '🪙 PanamKasu rebrand with coin logo',
    ],
  },
  {
    version: 'v2.1.0', date: 'Feb 2025', badge: null, badgeColor: 'violet',
    title: 'AI Finance Analyst',
    items: [
      '🤖 AI Finance Analyst — full portfolio health report powered by Claude Haiku',
      '📊 Spending analysis, savings rate, investment allocation, insurance gaps, top 5 recommendations',
      '💬 Free-form Q&A tab for personalised finance questions',
      '📥 Download report as PDF',
      '🔔 Push notifications — entry reminder every 4 hours on days with no transactions',
    ],
  },
  {
    version: 'v2.0.0', date: 'Jan 2025', badge: null, badgeColor: 'violet',
    title: 'Vault + Subscriptions + Local Mode',
    items: [
      '🔐 Password Vault — SHA-256 PIN-encrypted, never leaves your device; 7 categories, strong password generator, 2FA type tracking',
      '🔁 Subscription Tracker — monthly burn rate, next renewal dates, pause/resume, renewal alerts',
      '💾 Local mode — full app works offline with IndexedDB; backup/restore as JSON',
      '📤 CSV export for transactions, investments, insurance',
      '🌙 Dark mode across the full app',
    ],
  },
  {
    version: 'v1.0.0', date: 'Dec 2024', badge: null, badgeColor: 'violet',
    title: 'Initial Release',
    items: [
      '💸 Multi-currency transaction tracking (QAR, INR, USD, EUR, AED + custom)',
      '📈 Investment portfolio — stocks, MF, FD, RD, PPF, EPF, crypto, gold, land, bonds with live GOOGLEFINANCE prices',
      '🛡 Insurance manager — .ics calendar export, annual premium view, 7-day renewal alerts',
      '👥 SplitIt group expense splitter — equal / percentage / custom splits, auto-push to transactions',
      '📊 Live market dashboard — 8 global indices, USD/INR, QAR/INR, gold in ₹ and QAR',
      '📚 Learn section — candlestick patterns, SIP, mutual funds, tax, insurance',
      '🧮 Financial calculators — SIP, compound interest, loan EMI, retirement corpus',
    ],
  },
];

export default function Settings() {
  const [url, setUrl] = useState('');
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<'ok' | 'fail' | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedSplit, setCopiedSplit] = useState(false);
  const [splitName, setSplitName] = useState('');
  const [splitNameSaved, setSplitNameSaved] = useState(false);

  // Backup / restore
  const [localMode, setLocalMode] = useState(isLocalMode);
  const [localCount, setLocalCount] = useState(0);
  const [migrating, setMigrating] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const restoreInputRef = { current: null as HTMLInputElement | null };

  const getPermStatus = () => {
    if (!('Notification' in window)) return 'unsupported' as const;
    return Notification.permission as 'default' | 'granted' | 'denied';
  };
  const [notifPerm, setNotifPerm] = useState<'default' | 'granted' | 'denied' | 'unsupported'>(getPermStatus);
  const [notifOn, setNotifOn] = useState(() => notificationsGranted() && !isNotifDisabled());

  useEffect(() => {
    setUrl(getScriptUrl());
    setSplitName(localStorage.getItem('splitit_user_name') || '');
  }, []);

  useEffect(() => {
    if (localMode) idbTotalCount().then(setLocalCount);
  }, [localMode]);

  const handleDownloadBackup = async () => {
    try {
      await downloadBackup();
      setBackupMsg('Backup downloaded!');
    } catch {
      setBackupMsg('Download failed.');
    }
    setTimeout(() => setBackupMsg(null), 3000);
  };

  const handleRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const dump = JSON.parse(ev.target?.result as string);
        await idbImportAll(dump);
        const count = await idbTotalCount();
        setLocalCount(count);
        setBackupMsg('Restore complete!');
      } catch {
        setBackupMsg('Invalid backup file.');
      }
      setTimeout(() => setBackupMsg(null), 3000);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSaveUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setScriptUrl(url);
    setLocalMode(isLocalMode());
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  const handleEnableNotif = async () => {
    const granted = await requestPermission();
    setNotifPerm(getPermStatus());
    setNotifOn(granted);
    if (granted) {
      await setNotifEnabled(true);
      fireTestNotification();
    }
  };

  const handleToggleNotif = async (on: boolean) => {
    setNotifOn(on);
    await setNotifEnabled(on);
    if (on) fireTestNotification();
  };


  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    setScriptUrl(url.trim());
    const ok = await ping(url.trim());
    setTestResult(ok ? 'ok' : 'fail');
    setTesting(false);
  };

  const copyCode = () => {
    navigator.clipboard.writeText(SCRIPT_CODE);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const copySplitCode = () => {
    navigator.clipboard.writeText(SPLITIT_SCRIPT_CODE);
    setCopiedSplit(true);
    setTimeout(() => setCopiedSplit(false), 2000);
  };

  const handleSaveSplitName = (e: React.FormEvent) => {
    e.preventDefault();
    const name = splitName.trim();
    if (name) localStorage.setItem('splitit_user_name', name);
    else localStorage.removeItem('splitit_user_name');
    setSplitNameSaved(true);
    setTimeout(() => setSplitNameSaved(false), 2500);
  };

  const activeBackend = getStorageBackend();

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Settings</h1>
        <p className="text-sm text-slate-400 dark:text-slate-500 mt-0.5">
          {activeBackend === 'firebase'
            ? 'Active Storage: Firebase Family Cloud (overrides Google Sheets)'
            : activeBackend === 'sheets'
            ? 'Active Storage: Connected to Google Sheets'
            : 'Running in local mode — data saved on this device'}
        </p>
      </div>

      {/* Warn if Firebase is overriding a configured Google Sheets URL */}
      {activeBackend === 'firebase' && Boolean(url.trim()) && (
        <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 rounded-2xl px-4 py-3 flex gap-3">
          <span className="text-amber-500 text-lg flex-shrink-0">⚠️</span>
          <div className="text-sm text-amber-900 dark:text-amber-200">
            <p className="font-semibold mb-0.5">Firebase Cloud is overriding Google Sheets on this phone</p>
            <p className="text-xs leading-relaxed">
              This device is signed into <strong>Firebase Family Cloud</strong>, so it reads/writes Firestore instead of your Google Sheet. If another family member enters data directly into Google Sheets, either sign out in <strong>Family Access</strong> (so both phones use Google Sheets) or sign both phones into the same <strong>Firebase Family Workspace</strong>.
            </p>
          </div>
        </div>
      )}

      {/* Local mode banner */}
      {localMode && (
        <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700 rounded-2xl px-4 py-3 flex gap-3">
          <span className="text-blue-500 text-lg flex-shrink-0">📱</span>
          <div className="text-sm text-blue-800 dark:text-blue-300">
            <p className="font-semibold mb-0.5">Local mode — no setup needed!</p>
            <p className="text-xs">Your data is saved on this device. To back it up or sync across devices, download a backup below or set up Google Sheets.</p>
          </div>
        </div>
      )}

      {/* Mobile tip banner */}
      <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-2xl px-4 py-3 flex gap-3">
        <span className="text-amber-500 text-lg flex-shrink-0">📱</span>
        <div className="text-sm text-amber-800 dark:text-amber-300">
          <p className="font-semibold mb-1">On mobile? Use Chrome browser, not the Sheets app.</p>
          <p className="text-xs">Open <strong>sheets.google.com</strong> in Chrome → tap the menu (⋮) → <strong>Desktop site</strong> → then follow the steps below. The Extensions menu only appears in desktop mode.</p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
        <div className="px-6 py-4 bg-violet-600">
          <h2 className="font-semibold text-white">📊 Google Sheets Setup</h2>
          <p className="text-violet-200 text-xs mt-0.5">One-time setup — your data lives in YOUR Google Sheet</p>
        </div>
        <div className="p-6 space-y-5">
          <div className="space-y-3">
            {[
              { n: '1', text: 'Open sheets.google.com in Chrome', sub: 'Tap ⋮ → "Desktop site" to enable Extensions menu on mobile' },
              { n: '2', text: 'Create a new spreadsheet', sub: 'Tap + → give it any name e.g. "My Finance Data"' },
              { n: '3', text: 'Open Apps Script editor', sub: 'Extensions → Apps Script in the top menu' },
              { n: '4', text: 'Copy the script code below, paste it here', sub: 'Delete any existing code, paste, tap Save (💾 icon)' },
              { n: '5', text: 'Deploy as a Web App', sub: 'Deploy → New Deployment → Type: Web app → Execute as: Me → Who can access: Anyone → Deploy' },
              { n: '6', text: 'Copy the Web App URL and paste it below', sub: 'Looks like: https://script.google.com/macros/s/ABC.../exec' },
            ].map(({ n, text, sub }) => (
              <div key={n} className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-violet-100 text-violet-700 text-xs font-bold flex-shrink-0 flex items-center justify-center">{n}</span>
                <div>
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{text}</p>
                  {sub && <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{sub}</p>}
                </div>
              </div>
            ))}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Apps Script Code</p>
              <button
                onClick={copyCode}
                className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors ${copied ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'}`}
              >
                {copied ? '✓ Copied!' : '📋 Copy Code'}
              </button>
            </div>
            <pre className="bg-slate-900 text-slate-300 text-xs p-4 rounded-xl overflow-auto max-h-48 leading-relaxed font-mono">
              {SCRIPT_CODE}
            </pre>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-6">
        <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-4">Web App URL</h2>
        <form onSubmit={handleSaveUrl} className="space-y-4">
          <div>
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">Google Apps Script URL</label>
            <input
              type="url"
              placeholder="https://script.google.com/macros/s/.../exec"
              value={url}
              onChange={e => setUrl(e.target.value)}
              className="w-full mt-1.5 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-3 text-sm font-mono dark:bg-slate-700 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-400 dark:focus:ring-violet-700"
            />
          </div>
          <div className="flex gap-3">
            <button
              type="submit"
              disabled={!url}
              className="flex-1 bg-violet-600 text-white py-2.5 rounded-xl text-sm font-medium hover:bg-violet-700 disabled:opacity-40 transition-colors"
            >
              {saved ? '✓ Saved!' : 'Save URL'}
            </button>
            <button
              type="button"
              onClick={handleTest}
              disabled={!url || testing}
              className="px-5 py-2.5 border border-slate-200 dark:border-slate-600 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors"
            >
              {testing ? 'Testing…' : 'Test Connection'}
            </button>
          </div>
          {testResult === 'ok' && (
            <div className="bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-700 text-emerald-700 rounded-xl px-4 py-3 text-sm">
              ✓ Connection successful! Google Sheets is ready.
            </div>
          )}
          {testResult === 'fail' && (
            <div className="bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-700 text-rose-700 rounded-xl px-4 py-3 text-sm">
              ✗ Connection failed. Check the URL and make sure the script is deployed with "Anyone" access.
            </div>
          )}
        </form>
      </div>

      {/* SplitIt Script */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
        <div className="px-6 py-4 bg-emerald-600">
          <h2 className="font-semibold text-white">🔗 SplitIt — Group Expense Script</h2>
          <p className="text-emerald-100 text-xs mt-0.5">Separate Google Sheet for splitting group expenses with friends</p>
        </div>
        <div className="p-6 space-y-4">
          <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <p>SplitIt uses its <strong>own separate Google Sheet</strong> — do not use the same sheet as MyFinance above.</p>
            <div className="space-y-2">
              {[
                { n: '1', text: 'Create a new (separate) Google Sheet', sub: 'e.g. "SplitIt Data" — keep this distinct from your finance sheet' },
                { n: '2', text: 'Open Apps Script editor', sub: 'Extensions → Apps Script' },
                { n: '3', text: 'Paste the script below, save and deploy', sub: 'New Deployment → Web App → Execute as: Me → Anyone → Deploy' },
                { n: '4', text: 'Paste the Web App URL inside the SplitIt app', sub: 'Go to Split → open any sheet settings → paste URL there' },
              ].map(({ n, text, sub }) => (
                <div key={n} className="flex gap-3">
                  <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 text-xs font-bold flex-shrink-0 flex items-center justify-center">{n}</span>
                  <div>
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{text}</p>
                    {sub && <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{sub}</p>}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">SplitIt Apps Script Code</p>
              <button
                onClick={copySplitCode}
                className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors ${copiedSplit ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'}`}
              >
                {copiedSplit ? '✓ Copied!' : '📋 Copy Code'}
              </button>
            </div>
            <pre className="bg-slate-900 text-slate-300 text-xs p-4 rounded-xl overflow-auto max-h-48 leading-relaxed font-mono">
              {SPLITIT_SCRIPT_CODE}
            </pre>
          </div>
        </div>
      </div>

      {/* SplitIt — Your Name */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-6">
        <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-1">👤 Your Name in SplitIt</h2>
        <p className="text-xs text-slate-400 dark:text-slate-500 mb-4">
          When you pay for an expense in SplitIt, it's automatically added to your MyFinance transactions.
          This only works if your name here matches <strong>exactly</strong> how you appear as a member in your SplitIt groups.
        </p>
        <form onSubmit={handleSaveSplitName} className="flex gap-3">
          <input
            type="text"
            placeholder="e.g. Mani"
            value={splitName}
            onChange={e => setSplitName(e.target.value)}
            className="flex-1 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-2.5 text-sm dark:bg-slate-700 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-400 dark:focus:ring-emerald-700"
          />
          <button
            type="submit"
            className="bg-emerald-600 text-white px-5 py-2.5 rounded-xl text-sm font-medium hover:bg-emerald-700 transition-colors"
          >
            {splitNameSaved ? '✓ Saved!' : 'Save'}
          </button>
        </form>
      </div>

      {/* Data Storage & Backup */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-6 space-y-4">
        <div>
          <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-1">💾 Data Storage</h2>
          <p className="text-xs text-slate-400 dark:text-slate-500">
            {localMode
              ? `Storing data locally on this device (${localCount} record${localCount !== 1 ? 's' : ''}). Add a Google Sheets URL above to switch to cloud storage.`
              : 'Data is stored in your Google Sheet. Download a local backup anytime.'}
          </p>
        </div>

        {/* Migration prompt: local data exists and URL just got configured */}
        {!localMode && localCount > 0 && (
          <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-xl px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
            <p className="font-medium mb-1">⚠️ You have {localCount} locally stored records</p>
            <p className="text-xs">Download a backup before switching — local data won't automatically move to Google Sheets.</p>
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            onClick={handleDownloadBackup}
            className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
          >
            ⬇️ Download Backup
          </button>
          <label className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors cursor-pointer">
            ⬆️ Restore from Backup
            <input
              ref={el => { restoreInputRef.current = el; }}
              type="file"
              accept=".json"
              className="hidden"
              onChange={handleRestoreFile}
            />
          </label>
        </div>

        {backupMsg && (
          <p className="text-sm text-emerald-600 dark:text-emerald-400">{backupMsg}</p>
        )}
      </div>

      {/* CSV Export */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-6 space-y-4">
        <div>
          <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-1">📊 Export to CSV</h2>
          <p className="text-xs text-slate-400 dark:text-slate-500">Download your data as CSV files for tax filing, spreadsheet analysis, or record-keeping.</p>
        </div>
        <ExportButtons />
      </div>

      {/* Notifications */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-6">
        <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-1">🔔 Daily Entry Reminder</h2>
        <p className="text-xs text-slate-400 dark:text-slate-500 mb-4">Get a reminder every 4 hours if you haven't logged any entries that day</p>

        {notifPerm === 'unsupported' && (
          <p className="text-sm text-slate-400">Notifications are not supported in this browser.</p>
        )}

        {notifPerm === 'denied' && (
          <div className="bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-700 rounded-xl px-4 py-3 text-sm text-rose-700 dark:text-rose-400">
            Notifications are blocked in your browser settings. To enable, click the lock/info icon in the address bar and allow notifications for this site, then reload.
          </div>
        )}

        {notifPerm === 'default' && (
          <button
            onClick={handleEnableNotif}
            className="bg-violet-600 text-white px-5 py-2.5 rounded-xl text-sm font-medium hover:bg-violet-700 transition-colors"
          >
            Enable Notifications
          </button>
        )}

        {notifPerm === 'granted' && (
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {notifOn ? 'Reminders are on' : 'Reminders are off'}
              </p>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                {notifOn ? 'You\'ll be reminded every 4 hours on days you haven\'t added entries' : 'No reminders will be sent'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {notifOn && (
                <button
                  onClick={() => fireTestNotification()}
                  className="text-xs text-violet-600 dark:text-violet-400 border border-violet-300 dark:border-violet-600 px-2.5 py-1 rounded-lg hover:bg-violet-50 dark:hover:bg-violet-900/30 transition-colors"
                >
                  Test
                </button>
              )}
              <button
                onClick={() => handleToggleNotif(!notifOn)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${notifOn ? 'bg-violet-600' : 'bg-slate-300 dark:bg-slate-600'}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${notifOn ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-600 p-5 space-y-4">
        <h3 className="font-medium text-slate-700 dark:text-slate-200">🔒 Privacy &amp; Security</h3>

        {/* MyFinance */}
        <div>
          <p className="text-xs font-semibold text-violet-600 dark:text-violet-400 uppercase tracking-wider mb-1.5">MyFinance Data</p>
          <ul className="text-sm text-slate-500 dark:text-slate-400 space-y-1.5">
            <li>• Your transactions, investments and insurance are stored in <strong>your own</strong> Google Sheet — this app never stores or reads your data on any server we own</li>
            <li>• The Apps Script runs under your Google account and executes as you</li>
            <li>• Guard your Apps Script URL — anyone who has it can read and write your sheet. Never share it publicly</li>
            <li>• You can revoke the deployment anytime via <strong>Google Apps Script → Deployments → Delete</strong></li>
          </ul>
        </div>

        {/* SplitIt */}
        <div>
          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-1.5">SplitIt — Group Expenses</p>
          <ul className="text-sm text-slate-500 dark:text-slate-400 space-y-1.5">
            <li>• SplitIt group data is saved in <strong>a separate Google Sheet</strong> you own — it is completely isolated from your MyFinance sheet</li>
            <li>• Group data is also cached in your browser's localStorage (key: <code className="text-xs bg-slate-200 dark:bg-slate-700 px-1 rounded">splitit_v3</code>) for offline use — it never leaves your device except when syncing to your own sheet</li>
            <li>• When you add an expense as the payer, a copy is automatically pushed to your MyFinance transactions — only the expense amount, category, and description are shared between the two apps</li>
            <li>• Your identity (name) is stored per group inside <code className="text-xs bg-slate-200 dark:bg-slate-700 px-1 rounded">splitit_v3</code> in localStorage only</li>
          </ul>
        </div>

        {/* AI Report */}
        <div>
          <p className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-1.5">AI Finance Analyst</p>
          <ul className="text-sm text-slate-500 dark:text-slate-400 space-y-1.5">
            <li>• Your AI API key (Anthropic or Groq) is held <strong>in browser memory only</strong> for the current session — it is never written to localStorage, cookies, a database, or any server log</li>
            <li>• When you generate a report, your financial summary (totals, category breakdowns, investment values) is sent directly from your browser to the AI provider's API using your key</li>
            <li>• This app's backend acts only as a relay — it does not store, log, or cache your financial data or your API key</li>
            <li>• Closing the AI Report page or refreshing the browser clears the key from memory immediately</li>
            <li>• Downloaded reports are saved only to your device — they are not uploaded anywhere</li>
          </ul>
        </div>

        {/* General */}
        <div>
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">General</p>
          <ul className="text-sm text-slate-500 dark:text-slate-400 space-y-1.5">
            <li>• No third-party analytics, tracking scripts, or advertising (no Google Analytics, Mixpanel, etc.)</li>
            <li>• The Vault stores your passwords encrypted in localStorage — they never leave your device</li>
            <li>• All data can be deleted by clearing your browser's localStorage and deleting your Google Sheets</li>
          </ul>
        </div>

        {/* Legal / Policies */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-700">
          <p className="text-xs font-semibold text-violet-500 uppercase tracking-wider mb-2">Legal &amp; Support</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm mb-3">
            <a href="/privacy-policy.html" target="_blank" rel="noopener" className="text-violet-600 dark:text-violet-400 hover:underline">Privacy Policy</a>
            <a href="/refund-policy.html" target="_blank" rel="noopener" className="text-violet-600 dark:text-violet-400 hover:underline">Donation Policy</a>
            <a href="mailto:pcbzmani@gmail.com" className="text-violet-600 dark:text-violet-400 hover:underline">Contact developer</a>
            <a href="https://github.com/pcbzmani/myfinancedata/issues" target="_blank" rel="noopener" className="text-violet-600 dark:text-violet-400 hover:underline">Report a bug</a>
          </div>

          {/* Rate on Play Store */}
          <a
            href="https://play.google.com/store/apps/details?id=app.netlify.pcbzmani.twa"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-3 hover:border-violet-400 dark:hover:border-violet-600 hover:shadow-sm transition-all group"
          >
            <span className="text-2xl">⭐</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200 group-hover:text-violet-700 dark:group-hover:text-violet-400 transition-colors">
                Rate PanamKasu on Play Store
              </p>
              <p className="text-xs text-slate-400 dark:text-slate-500">Your rating helps others discover the app</p>
            </div>
            <svg className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-violet-500 transition-colors flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </a>

          <p className="text-xs text-slate-400 dark:text-slate-500 mt-3">
            PanamKasu is free. For feature requests or feedback, email{' '}
            <a href="mailto:pcbzmani@gmail.com" className="underline hover:text-violet-600">pcbzmani@gmail.com</a>.
          </p>
        </div>
      </div>

      {/* App Version & Changelog */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
        <div className="px-6 py-4 bg-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-white">📦 PanamKasu — Version History</h2>
            <span className="text-xs bg-violet-500 text-white px-2.5 py-1 rounded-full font-semibold">v2.4.0 latest</span>
          </div>
          <p className="text-slate-400 text-xs mt-0.5">Free · Privacy-first · Open source</p>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-700">
          {CHANGELOG.map(({ version, date, badge, badgeColor, title, items }) => (
            <div key={version} className="p-5">
              <div className="flex items-center gap-2 mb-2 flex-wrap">
                <span className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400">{version}</span>
                {badge && (
                  <span className={`text-xs px-1.5 py-0.5 rounded font-semibold ${
                    badgeColor === 'violet'
                      ? 'bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300'
                      : 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                  }`}>{badge}</span>
                )}
                <span className="text-xs text-slate-400 dark:text-slate-500">{date}</span>
                <span className="text-sm font-semibold text-slate-700 dark:text-slate-200 ml-1">{title}</span>
              </div>
              <ul className="space-y-1">
                {items.map((item, i) => (
                  <li key={i} className="text-xs text-slate-500 dark:text-slate-400">{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

    </div>
  );
}
