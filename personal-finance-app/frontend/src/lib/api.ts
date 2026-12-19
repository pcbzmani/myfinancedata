import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
} from 'firebase/firestore';
import { idbGetRows, idbAddRow, idbDeleteRow, idbUpdateRow, idbExportAll } from './idb';
import { getFirebaseDb } from './firebase';
import {
  FinanceModule,
  getActiveFirebaseWorkspace,
  canUserReadModule,
  canUserWriteModule,
  logAuditEvent,
  useWorkspaceStore,
} from './workspace';

const STORAGE_KEY = 'myfinance_script_url';

/** Absolute base URL for Netlify functions — needed in Capacitor where relative URLs resolve to localhost */
export const NETLIFY_BASE = typeof (window as any).Capacitor !== 'undefined'
  ? 'https://panamkasu.netlify.app'
  : '';

export function getScriptUrl(): string {
  return localStorage.getItem(STORAGE_KEY) || '';
}

export function setScriptUrl(url: string) {
  localStorage.setItem(STORAGE_KEY, url);
}

export type StorageBackend = 'firebase' | 'sheets' | 'local';

export function getStorageBackend(): StorageBackend {
  if (getActiveFirebaseWorkspace() && getFirebaseDb()) return 'firebase';
  if (getScriptUrl()) return 'sheets';
  return 'local';
}

/** True when running in local-only mode (neither Firebase nor Apps Script active) */
export function isLocalMode(): boolean {
  return getStorageBackend() === 'local';
}

function isFinanceModule(sheet: string): sheet is FinanceModule {
  return ['transactions', 'investments', 'insurance', 'subscriptions', 'vault'].includes(sheet);
}

function stripUndefined(obj: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

async function call(params: Record<string, string>, overrideBase?: string): Promise<any> {
  const base = (overrideBase ?? getScriptUrl()).trim();
  if (!base) throw new Error('Google Sheets not configured.');
  const qs = new URLSearchParams({ ...params, _t: String(Date.now()) }).toString();
  const sep = base.includes('?') ? '&' : '?';
  const res = await fetch(`${base}${sep}${qs}`, { cache: 'no-store' });
  const text = await res.text();
  let json: any;
  try { json = JSON.parse(text); } catch { throw new Error(`Invalid response: ${text.slice(0, 200)}`); }
  if (json.error) throw new Error(json.error);
  return json;
}

/**
 * Parse YYYY-MM-DD strings in LOCAL timezone (avoiding UTC midnight shifting across days/months),
 * while still handling ISO timestamps returned by Google Sheets Date cells.
 */
export function parseLocalDate(raw: any): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
  const s = String(raw).trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (ymd) {
    return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
  }
  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? null : parsed;
}

export async function getRows(sheet: string): Promise<any[]> {
  const backend = getStorageBackend();

  if (backend === 'firebase') {
    const ws = getActiveFirebaseWorkspace()!;
    const db = getFirebaseDb()!;
    if (isFinanceModule(sheet) && !canUserReadModule(sheet)) {
      throw new Error(`Access denied: You don't have permission to view "${sheet}" in ${ws.name}.`);
    }
    const snap = await getDocs(collection(db, 'workspaces', ws.workspaceId, sheet));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }

  if (backend === 'local') return idbGetRows(sheet);
  const r = await call({ action: 'read', sheet });
  return r.data || [];
}

export async function addRow(sheet: string, data: Record<string, any>): Promise<void> {
  const rowId = String(data.id || crypto.randomUUID());
  const payload: Record<string, any> = { ...data, id: rowId };
  const backend = getStorageBackend();

  if (backend === 'firebase') {
    const ws = getActiveFirebaseWorkspace()!;
    const db = getFirebaseDb()!;
    if (isFinanceModule(sheet) && !canUserWriteModule(sheet)) {
      throw new Error(`Read-only access: You cannot add items to "${sheet}" in ${ws.name}.`);
    }
    const actor = useWorkspaceStore.getState().user?.email?.toLowerCase() || '';
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'workspaces', ws.workspaceId, sheet, rowId),
      stripUndefined({
        ...payload,
        createdBy: payload.createdBy || actor,
        updatedBy: actor,
        updatedAt: now,
      })
    );
    return;
  }

  if (backend === 'local') return idbAddRow(sheet, payload);
  await call({ action: 'add', sheet, data: JSON.stringify(payload) });
}

/**
 * High-speed bulk insert used by Zerodha / Bank CSV Importer & Cloud Migration.
 * Uses Firestore writeBatch in chunks of 450 documents to stay safely within Spark limits.
 */
export async function addRowsBulk(sheet: string, rows: Record<string, any>[]): Promise<number> {
  if (!rows.length) return 0;
  const backend = getStorageBackend();

  if (backend === 'firebase') {
    const ws = getActiveFirebaseWorkspace()!;
    const db = getFirebaseDb()!;
    if (isFinanceModule(sheet) && !canUserWriteModule(sheet)) {
      throw new Error(`Read-only access: You cannot import into "${sheet}" in ${ws.name}.`);
    }
    const actor = useWorkspaceStore.getState().user?.email?.toLowerCase() || '';
    const now = new Date().toISOString();
    const CHUNK = 450;
    let written = 0;

    for (let i = 0; i < rows.length; i += CHUNK) {
      const slice = rows.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const r of slice) {
        const id = String(r.id || crypto.randomUUID());
        const ref = doc(db, 'workspaces', ws.workspaceId, sheet, id);
        batch.set(
          ref,
          stripUndefined({
            ...r,
            id,
            createdBy: r.createdBy || actor,
            updatedBy: actor,
            updatedAt: now,
          })
        );
        written++;
      }
      await batch.commit();
    }

    await logAuditEvent(ws.workspaceId, 'bulk_import', `Imported ${written} record(s) into ${sheet}`);
    return written;
  }

  let count = 0;
  for (const r of rows) {
    await addRow(sheet, r);
    count++;
  }
  return count;
}

export async function deleteRow(sheet: string, id: string): Promise<void> {
  const backend = getStorageBackend();

  if (backend === 'firebase') {
    const ws = getActiveFirebaseWorkspace()!;
    const db = getFirebaseDb()!;
    if (isFinanceModule(sheet) && !canUserWriteModule(sheet)) {
      throw new Error(`Read-only access: You cannot delete items from "${sheet}" in ${ws.name}.`);
    }
    await deleteDoc(doc(db, 'workspaces', ws.workspaceId, sheet, id));
    return;
  }

  if (backend === 'local') return idbDeleteRow(sheet, id);
  await call({ action: 'delete', sheet, id });
}

export async function updateRow(sheet: string, id: string, data: Record<string, any>): Promise<void> {
  const backend = getStorageBackend();

  if (backend === 'firebase') {
    const ws = getActiveFirebaseWorkspace()!;
    const db = getFirebaseDb()!;
    if (isFinanceModule(sheet) && !canUserWriteModule(sheet)) {
      throw new Error(`Read-only access: You cannot edit items in "${sheet}" in ${ws.name}.`);
    }
    const actor = useWorkspaceStore.getState().user?.email?.toLowerCase() || '';
    await setDoc(
      doc(db, 'workspaces', ws.workspaceId, sheet, id),
      stripUndefined({
        ...data,
        id,
        updatedBy: actor,
        updatedAt: new Date().toISOString(),
      }),
      { merge: true }
    );
    return;
  }

  if (backend === 'local') return idbUpdateRow(sheet, id, data);
  await call({ action: 'update', sheet, id, data: JSON.stringify(data) });
}

/**
 * Migrates all Local IndexedDB records into the currently active Firebase Cloud Workspace.
 */
export async function migrateLocalToFirebase(): Promise<{ migrated: number; byStore: Record<string, number> }> {
  const ws = getActiveFirebaseWorkspace();
  if (!ws) throw new Error('Please sign in to Firebase Cloud Sync first.');
  const dump = await idbExportAll();
  const byStore: Record<string, number> = {};
  let migrated = 0;

  for (const [store, rows] of Object.entries(dump)) {
    if (!Array.isArray(rows) || rows.length === 0) continue;
    if (isFinanceModule(store) && !canUserWriteModule(store)) continue;
    const count = await addRowsBulk(store, rows);
    byStore[store] = count;
    migrated += count;
  }
  return { migrated, byStore };
}

/**
 * Migrates existing PanamKasu v2 data from a Google Sheet (Apps Script Web App URL)
 * into the currently active Firebase Cloud Workspace so shared family members can see it.
 * Uses stable row IDs so re-running updates existing docs instead of creating duplicates.
 */
export async function migrateGoogleSheetsToFirebase(options?: {
  scriptUrl?: string;
  includeVault?: boolean;
}): Promise<{ migrated: number; byStore: Record<string, number> }> {
  const ws = getActiveFirebaseWorkspace();
  if (!ws) throw new Error('Please sign in to Firebase Cloud Sync first.');

  const base = (options?.scriptUrl ?? getScriptUrl()).trim();
  if (!base) throw new Error('Please enter your Google Apps Script Web App URL (from Settings).');

  // Persist URL if user pasted a new one
  if (base !== getScriptUrl()) setScriptUrl(base);

  const sheets: FinanceModule[] = options?.includeVault
    ? ['transactions', 'investments', 'insurance', 'subscriptions', 'vault']
    : ['transactions', 'investments', 'insurance', 'subscriptions'];

  const byStore: Record<string, number> = {};
  let migrated = 0;

  for (const sheet of sheets) {
    if (!canUserWriteModule(sheet)) continue;
    const qs = new URLSearchParams({ action: 'read', sheet }).toString();
    const res = await fetch(`${base}?${qs}`);
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Invalid response from Google Sheet for "${sheet}". Check your Apps Script Web App URL.`);
    }
    if (json.error) throw new Error(json.error);

    const rows: any[] = Array.isArray(json.data) ? json.data : [];
    if (rows.length === 0) continue;

    // Ensure stable IDs so re-syncing from Google Sheets never duplicates records
    const normalized = rows.map((r, idx) => ({
      ...r,
      id: r.id ? String(r.id) : `gs_${sheet}_${idx}_${String(r.date || r.name || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 20)}`,
    }));

    const count = await addRowsBulk(sheet, normalized);
    byStore[sheet] = count;
    migrated += count;
  }

  return { migrated, byStore };
}

export async function ping(overrideUrl?: string): Promise<boolean> {
  const targetUrl = (overrideUrl ?? getScriptUrl()).trim();
  if (targetUrl) {
    try { await call({ action: 'ping' }, targetUrl); return true; }
    catch { return false; }
  }
  const backend = getStorageBackend();
  if (backend === 'firebase' || backend === 'local') return true;
  return false;
}

export async function getMarketRates(): Promise<Record<string, { price: number; change: number; changePct: number }>> {
  const backend = getStorageBackend();
  if (backend !== 'sheets') {
    try {
      const r = await fetch(`${NETLIFY_BASE}/api/market-rates`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) return {};
      const json = await r.json();
      return json.data || {};
    } catch { return {}; }
  }
  const r = await call({ action: 'readMarket' });
  return r.data || {};
}

export async function syncVaultPin(rawPin: string): Promise<void> {
  if (getStorageBackend() !== 'sheets') return;
  await call({ action: 'setVaultPin', pin: rawPin });
}
