import { create } from 'zustand';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { getFirebaseDb, isFirebaseConfigured, subscribeAuth } from './firebase';
import { isValidEmail, normalizeEmail } from './security';

export type WorkspaceRole = 'owner' | 'editor' | 'viewer';
export type FinanceModule = 'transactions' | 'investments' | 'insurance' | 'subscriptions' | 'vault';

export interface ModulePermissions {
  transactions: boolean;
  investments: boolean;
  insurance: boolean;
  subscriptions: boolean;
  vault: boolean;
}

export const ALL_MODULES: { key: FinanceModule; label: string; desc: string; defaultForGuest: boolean }[] = [
  { key: 'transactions',  label: 'Daily Expenses & Income', desc: 'Daily tracker, categories, spending map', defaultForGuest: true },
  { key: 'investments',   label: 'Investments & Zerodha',   desc: 'Stocks, mutual funds, gold, FD, portfolio', defaultForGuest: true },
  { key: 'insurance',     label: 'Insurance Policies',      desc: 'Health, term, vehicle policies & renewals', defaultForGuest: true },
  { key: 'subscriptions', label: 'Subscriptions',           desc: 'Recurring monthly/yearly bills', defaultForGuest: true },
  { key: 'vault',         label: 'Password Vault',          desc: 'Sensitive logins (keep OFF unless needed)', defaultForGuest: false },
];

export const FULL_MODULE_PERMISSIONS: ModulePermissions = {
  transactions: true,
  investments: true,
  insurance: true,
  subscriptions: true,
  vault: true,
};

export const DEFAULT_GUEST_PERMISSIONS: ModulePermissions = {
  transactions: true,
  investments: true,
  insurance: true,
  subscriptions: true,
  vault: false,
};

export interface WorkspaceMember {
  email: string;
  label: string;
  role: WorkspaceRole;
  status: 'active' | 'revoked';
  modules: ModulePermissions;
  invitedBy: string;
  invitedAt: string;
  updatedAt?: string;
  revokedAt?: string | null;
  revokedBy?: string | null;
}

export interface AccessibleWorkspace {
  workspaceId: string;
  name: string;
  ownerEmail: string;
  ownerUid?: string;
  role: WorkspaceRole;
  modules: ModulePermissions;
  isPersonal: boolean;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  actorEmail: string;
  targetEmail?: string;
  details: string;
  timestamp: string;
}

const ACTIVE_WS_KEY = 'panamkasu_active_workspace';

interface WorkspaceStoreState {
  configured: boolean;
  authReady: boolean;
  user: User | null;
  workspaces: AccessibleWorkspace[];
  activeWorkspaceId: string | null;
  loadingWorkspaces: boolean;
  error: string | null;
  initAuthListener: () => void;
  refreshWorkspaces: () => Promise<void>;
  setActiveWorkspace: (workspaceId: string) => void;
  getActiveWorkspace: () => AccessibleWorkspace | null;
}

let authUnsub: (() => void) | null = null;

export const useWorkspaceStore = create<WorkspaceStoreState>((set, get) => ({
  configured: isFirebaseConfigured(),
  authReady: false,
  user: null,
  workspaces: [],
  activeWorkspaceId: (() => {
    try { return localStorage.getItem(ACTIVE_WS_KEY); } catch { return null; }
  })(),
  loadingWorkspaces: false,
  error: null,

  initAuthListener: () => {
    if (authUnsub) return;
    if (!isFirebaseConfigured()) {
      set({ configured: false, authReady: true, user: null, workspaces: [] });
      return;
    }
    set({ configured: true });
    authUnsub = subscribeAuth(async (user) => {
      if (!user) {
        set({ user: null, authReady: true, workspaces: [], activeWorkspaceId: null, error: null });
        return;
      }
      set({ user, authReady: true });
      await get().refreshWorkspaces();
    });
  },

  refreshWorkspaces: async () => {
    const user = get().user;
    if (!user || !user.email) {
      set({ workspaces: [], activeWorkspaceId: null });
      return;
    }
    set({ loadingWorkspaces: true, error: null });
    try {
      const personal = await ensurePersonalWorkspace(user);
      const list = await fetchAccessibleWorkspaces(user, personal);
      const savedId = get().activeWorkspaceId;
      const validSaved = list.find(w => w.workspaceId === savedId);
      const chosenId = validSaved ? validSaved.workspaceId : personal.workspaceId;
      try { localStorage.setItem(ACTIVE_WS_KEY, chosenId); } catch { /* ignore */ }
      set({ workspaces: list, activeWorkspaceId: chosenId, loadingWorkspaces: false });
    } catch (err: any) {
      set({ loadingWorkspaces: false, error: err?.message || 'Failed to load workspaces.' });
    }
  },

  setActiveWorkspace: (workspaceId: string) => {
    const exists = get().workspaces.some(w => w.workspaceId === workspaceId);
    if (!exists) return;
    try { localStorage.setItem(ACTIVE_WS_KEY, workspaceId); } catch { /* ignore */ }
    set({ activeWorkspaceId: workspaceId });
  },

  getActiveWorkspace: () => {
    const { workspaces, activeWorkspaceId } = get();
    return workspaces.find(w => w.workspaceId === activeWorkspaceId) || null;
  },
}));

/** Returns the active Firebase workspace ID if user is signed in & Firebase is active */
export function getActiveFirebaseWorkspace(): AccessibleWorkspace | null {
  const state = useWorkspaceStore.getState();
  if (!state.user || !state.activeWorkspaceId) return null;
  return state.workspaces.find(w => w.workspaceId === state.activeWorkspaceId) || null;
}

export function canUserWriteModule(moduleName: FinanceModule): boolean {
  const ws = getActiveFirebaseWorkspace();
  if (!ws) return true; // Local or Google Sheets mode
  if (ws.role === 'owner') return true;
  if (ws.role === 'editor') return ws.modules[moduleName] === true;
  return false;
}

export function canUserReadModule(moduleName: FinanceModule): boolean {
  const ws = getActiveFirebaseWorkspace();
  if (!ws) return true;
  if (ws.role === 'owner') return true;
  return ws.modules[moduleName] === true;
}

// ── Firestore Operations ─────────────────────────────────────────────────────

export async function ensurePersonalWorkspace(user: User): Promise<AccessibleWorkspace> {
  const db = getFirebaseDb();
  if (!db) throw new Error('Firebase Firestore not initialized');
  const email = normalizeEmail(user.email || '');
  const workspaceId = `ws_${user.uid}`;
  const wsRef = doc(db, 'workspaces', workspaceId);
  const snap = await getDoc(wsRef);
  const now = new Date().toISOString();

  if (!snap.exists()) {
    const name = user.displayName ? `${user.displayName}'s Finance` : 'My Family Finance';
    await setDoc(wsRef, {
      name,
      ownerUid: user.uid,
      ownerEmail: email,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'workspaces', workspaceId, 'members', email), {
      email,
      label: user.displayName || 'Owner',
      role: 'owner',
      status: 'active',
      modules: FULL_MODULE_PERMISSIONS,
      invitedBy: email,
      invitedAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'userWorkspaces', email, 'list', workspaceId), {
      workspaceId,
      name,
      ownerEmail: email,
      role: 'owner',
      isPersonal: true,
      addedAt: now,
    });
    return {
      workspaceId,
      name,
      ownerEmail: email,
      ownerUid: user.uid,
      role: 'owner',
      modules: FULL_MODULE_PERMISSIONS,
      isPersonal: true,
    };
  }

  const data = snap.data();
  return {
    workspaceId,
    name: data.name || 'My Family Finance',
    ownerEmail: data.ownerEmail || email,
    ownerUid: data.ownerUid || user.uid,
    role: 'owner',
    modules: FULL_MODULE_PERMISSIONS,
    isPersonal: true,
  };
}

async function fetchAccessibleWorkspaces(
  user: User,
  personal: AccessibleWorkspace
): Promise<AccessibleWorkspace[]> {
  const db = getFirebaseDb();
  if (!db || !user.email) return [personal];
  const email = normalizeEmail(user.email);
  const result: AccessibleWorkspace[] = [personal];

  try {
    const indexSnap = await getDocs(collection(db, 'userWorkspaces', email, 'list'));
    for (const entry of indexSnap.docs) {
      const wsId = entry.id;
      if (wsId === personal.workspaceId) continue;
      const meta = entry.data();
      try {
        // Verify active membership live against the authoritative members subcollection
        const memberSnap = await getDoc(doc(db, 'workspaces', wsId, 'members', email));
        if (!memberSnap.exists()) continue;
        const m = memberSnap.data() as WorkspaceMember;
        if (m.status !== 'active') continue;

        let wsName = meta.name || 'Shared Finance';
        let ownerEmail = meta.ownerEmail || '';
        try {
          const wsSnap = await getDoc(doc(db, 'workspaces', wsId));
          if (wsSnap.exists()) {
            wsName = wsSnap.data().name || wsName;
            ownerEmail = wsSnap.data().ownerEmail || ownerEmail;
          }
        } catch {
          /* fallback to index metadata */
        }

        result.push({
          workspaceId: wsId,
          name: wsName,
          ownerEmail,
          role: m.role,
          modules: { ...DEFAULT_GUEST_PERMISSIONS, ...(m.modules || {}) },
          isPersonal: false,
        });
      } catch {
        // Access revoked or deleted — silently excluded
      }
    }
  } catch {
    /* ignore discovery failure and keep personal workspace */
  }

  return result;
}

export async function renameWorkspace(workspaceId: string, newName: string): Promise<void> {
  const db = getFirebaseDb();
  const user = useWorkspaceStore.getState().user;
  if (!db || !user?.email) throw new Error('Sign in required.');
  const trimmed = newName.trim().slice(0, 80);
  if (!trimmed) throw new Error('Workspace name cannot be empty.');
  const now = new Date().toISOString();
  await updateDoc(doc(db, 'workspaces', workspaceId), { name: trimmed, updatedAt: now });
  await setDoc(
    doc(db, 'userWorkspaces', normalizeEmail(user.email), 'list', workspaceId),
    { name: trimmed },
    { merge: true }
  );
  await logAuditEvent(workspaceId, 'workspace_renamed', `Renamed workspace to "${trimmed}"`);
  await useWorkspaceStore.getState().refreshWorkspaces();
}

export async function listWorkspaceMembers(workspaceId: string): Promise<WorkspaceMember[]> {
  const db = getFirebaseDb();
  if (!db) return [];
  const snap = await getDocs(collection(db, 'workspaces', workspaceId, 'members'));
  return snap.docs
    .map(d => d.data() as WorkspaceMember)
    .sort((a, b) => {
      if (a.role === 'owner') return -1;
      if (b.role === 'owner') return 1;
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      return a.email.localeCompare(b.email);
    });
}

export async function inviteWorkspaceMember(
  workspaceId: string,
  workspaceName: string,
  params: {
    email: string;
    label: string;
    role: 'editor' | 'viewer';
    modules: ModulePermissions;
  }
): Promise<void> {
  const db = getFirebaseDb();
  const user = useWorkspaceStore.getState().user;
  if (!db || !user?.email) throw new Error('Sign in required.');

  const memberEmail = normalizeEmail(params.email);
  const ownerEmail = normalizeEmail(user.email);
  if (!isValidEmail(memberEmail)) throw new Error('Please enter a valid email address.');
  if (memberEmail === ownerEmail) throw new Error('You are already the owner of this workspace.');

  const now = new Date().toISOString();
  const memberRecord: WorkspaceMember = {
    email: memberEmail,
    label: params.label.trim().slice(0, 40) || memberEmail.split('@')[0],
    role: params.role,
    status: 'active',
    modules: { ...params.modules },
    invitedBy: ownerEmail,
    invitedAt: now,
    updatedAt: now,
    revokedAt: null,
    revokedBy: null,
  };

  await setDoc(doc(db, 'workspaces', workspaceId, 'members', memberEmail), memberRecord);
  await setDoc(doc(db, 'userWorkspaces', memberEmail, 'list', workspaceId), {
    workspaceId,
    name: workspaceName,
    ownerEmail,
    role: params.role,
    isPersonal: false,
    addedAt: now,
  });

  const enabledMods = Object.entries(params.modules)
    .filter(([, v]) => v)
    .map(([k]) => k)
    .join(', ');
  await logAuditEvent(
    workspaceId,
    'member_invited',
    `Granted ${params.role.toUpperCase()} access to ${memberEmail} (${memberRecord.label}) for: ${enabledMods || 'none'}`,
    memberEmail
  );
}

export async function updateWorkspaceMember(
  workspaceId: string,
  workspaceName: string,
  memberEmail: string,
  updates: { role: 'editor' | 'viewer'; modules: ModulePermissions; label?: string }
): Promise<void> {
  const db = getFirebaseDb();
  const user = useWorkspaceStore.getState().user;
  if (!db || !user?.email) throw new Error('Sign in required.');
  const email = normalizeEmail(memberEmail);
  const now = new Date().toISOString();

  await updateDoc(doc(db, 'workspaces', workspaceId, 'members', email), {
    role: updates.role,
    modules: updates.modules,
    ...(updates.label ? { label: updates.label.trim().slice(0, 40) } : {}),
    updatedAt: now,
  });
  await setDoc(
    doc(db, 'userWorkspaces', email, 'list', workspaceId),
    { workspaceId, name: workspaceName, ownerEmail: normalizeEmail(user.email), role: updates.role, isPersonal: false },
    { merge: true }
  );
  const enabledMods = Object.entries(updates.modules)
    .filter(([, v]) => v)
    .map(([k]) => k)
    .join(', ');
  await logAuditEvent(
    workspaceId,
    'member_updated',
    `Updated ${email} → ${updates.role.toUpperCase()} (${enabledMods || 'no modules'})`,
    email
  );
}

/**
 * Instantly revokes a member's access at the Firestore Security Rules layer.
 * Any further reads or writes from that member are rejected immediately by Firebase.
 */
export async function revokeMemberAccess(workspaceId: string, memberEmail: string): Promise<void> {
  const db = getFirebaseDb();
  const user = useWorkspaceStore.getState().user;
  if (!db || !user?.email) throw new Error('Sign in required.');
  const email = normalizeEmail(memberEmail);
  const actor = normalizeEmail(user.email);
  const now = new Date().toISOString();

  await updateDoc(doc(db, 'workspaces', workspaceId, 'members', email), {
    status: 'revoked',
    revokedAt: now,
    revokedBy: actor,
    updatedAt: now,
  });

  // Remove from their discovery list so workspace vanishes on refresh
  try {
    await deleteDoc(doc(db, 'userWorkspaces', email, 'list', workspaceId));
  } catch {
    /* ignore if already deleted */
  }

  await logAuditEvent(
    workspaceId,
    'member_revoked',
    `Instantly revoked all access for ${email}`,
    email
  );
}

export async function restoreMemberAccess(
  workspaceId: string,
  workspaceName: string,
  member: WorkspaceMember
): Promise<void> {
  const db = getFirebaseDb();
  const user = useWorkspaceStore.getState().user;
  if (!db || !user?.email) throw new Error('Sign in required.');
  const email = normalizeEmail(member.email);
  const now = new Date().toISOString();

  await updateDoc(doc(db, 'workspaces', workspaceId, 'members', email), {
    status: 'active',
    revokedAt: null,
    revokedBy: null,
    updatedAt: now,
  });
  await setDoc(doc(db, 'userWorkspaces', email, 'list', workspaceId), {
    workspaceId,
    name: workspaceName,
    ownerEmail: normalizeEmail(user.email),
    role: member.role,
    isPersonal: false,
    addedAt: now,
  });
  await logAuditEvent(
    workspaceId,
    'member_restored',
    `Restored ${member.role.toUpperCase()} access for ${email}`,
    email
  );
}

export async function deleteMemberRecord(workspaceId: string, memberEmail: string): Promise<void> {
  const db = getFirebaseDb();
  const user = useWorkspaceStore.getState().user;
  if (!db || !user?.email) throw new Error('Sign in required.');
  const email = normalizeEmail(memberEmail);
  await deleteDoc(doc(db, 'workspaces', workspaceId, 'members', email));
  try {
    await deleteDoc(doc(db, 'userWorkspaces', email, 'list', workspaceId));
  } catch {
    /* ignore */
  }
  await logAuditEvent(workspaceId, 'member_removed', `Permanently removed ${email} from member list`, email);
}

export async function logAuditEvent(
  workspaceId: string,
  action: string,
  details: string,
  targetEmail?: string
): Promise<void> {
  try {
    const db = getFirebaseDb();
    const user = useWorkspaceStore.getState().user;
    if (!db || !user?.email) return;
    const id = `${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    await setDoc(doc(db, 'workspaces', workspaceId, 'auditLogs', id), {
      action,
      actorEmail: normalizeEmail(user.email),
      ...(targetEmail ? { targetEmail: normalizeEmail(targetEmail) } : {}),
      details: details.slice(0, 400),
      timestamp: new Date().toISOString(),
    });
  } catch {
    /* audit log failure shouldn't break user flow */
  }
}

export async function listAuditLogs(workspaceId: string, maxItems = 40): Promise<AuditLogEntry[]> {
  const db = getFirebaseDb();
  if (!db) return [];
  const q = query(
    collection(db, 'workspaces', workspaceId, 'auditLogs'),
    orderBy('timestamp', 'desc'),
    limit(maxItems)
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }));
}
