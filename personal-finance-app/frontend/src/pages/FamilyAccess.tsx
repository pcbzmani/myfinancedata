import { useEffect, useState } from 'react';
import {
  clearRuntimeFirebaseConfig,
  FirebaseWebConfig,
  formatAuthError,
  getFirebaseConfig,
  logoutFirebase,
  resendVerificationEmail,
  resetPassword,
  saveRuntimeFirebaseConfig,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../lib/firebase';
import {
  ALL_MODULES,
  AuditLogEntry,
  DEFAULT_GUEST_PERMISSIONS,
  deleteMemberRecord,
  FinanceModule,
  inviteWorkspaceMember,
  listAuditLogs,
  listWorkspaceMembers,
  ModulePermissions,
  renameWorkspace,
  restoreMemberAccess,
  revokeMemberAccess,
  updateWorkspaceMember,
  useWorkspaceStore,
  WorkspaceMember,
} from '../lib/workspace';
import { getScriptUrl, migrateGoogleSheetsToFirebase, migrateLocalToFirebase } from '../lib/api';
import { idbTotalCount } from '../lib/idb';

const EMPTY_FB_CFG: FirebaseWebConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};

export default function FamilyAccess() {
  const {
    configured,
    authReady,
    user,
    workspaces,
    activeWorkspaceId,
    loadingWorkspaces,
    error: storeError,
    setActiveWorkspace,
    refreshWorkspaces,
  } = useWorkspaceStore();

  const activeWs = workspaces.find(w => w.workspaceId === activeWorkspaceId) || null;
  const isOwner = activeWs?.role === 'owner';

  // Auth form state
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authMsg, setAuthMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Runtime Firebase config setup form (when env vars aren't set yet)
  const [fbForm, setFbForm] = useState<FirebaseWebConfig>(() => getFirebaseConfig() || EMPTY_FB_CFG);
  const [pasteRaw, setPasteRaw] = useState('');
  const [showSetupWizard, setShowSetupWizard] = useState(false);

  // Workspace rename
  const [editingName, setEditingName] = useState(false);
  const [wsNameInput, setWsNameInput] = useState('');

  // Members & Invite
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteLabel, setInviteLabel] = useState('');
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor');
  const [inviteModules, setInviteModules] = useState<ModulePermissions>({ ...DEFAULT_GUEST_PERMISSIONS });
  const [inviting, setInviting] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Inline member editing
  const [editingMemberEmail, setEditingMemberEmail] = useState<string | null>(null);
  const [editMemberRole, setEditMemberRole] = useState<'editor' | 'viewer'>('editor');
  const [editMemberModules, setEditMemberModules] = useState<ModulePermissions>({ ...DEFAULT_GUEST_PERMISSIONS });

  // Audit logs
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [showAudit, setShowAudit] = useState(false);

  // Local -> Cloud migration
  const [localCount, setLocalCount] = useState(0);
  const [migrating, setMigrating] = useState(false);

  // Google Sheets -> Cloud migration
  const [sheetUrlInput, setSheetUrlInput] = useState(() => getScriptUrl());
  const [includeVaultInSheetSync, setIncludeVaultInSheetSync] = useState(false);
  const [migratingSheets, setMigratingSheets] = useState(false);

  // Invite link copied feedback
  const [copiedInvite, setCopiedInvite] = useState(false);

  useEffect(() => {
    idbTotalCount().then(setLocalCount).catch(() => {});
  }, []);

  const loadOwnerData = async (wsId: string) => {
    setLoadingMembers(true);
    try {
      const [mList, logs] = await Promise.all([
        listWorkspaceMembers(wsId),
        listAuditLogs(wsId, 30).catch(() => []),
      ]);
      setMembers(mList);
      setAuditLogs(logs);
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err?.message || 'Could not load members.' });
    } finally {
      setLoadingMembers(false);
    }
  };

  useEffect(() => {
    if (activeWs && isOwner) {
      setWsNameInput(activeWs.name);
      loadOwnerData(activeWs.workspaceId);
    } else {
      setMembers([]);
      setAuditLogs([]);
    }
  }, [activeWs?.workspaceId, isOwner]);

  // ── Parse pasted Firebase JS snippet ──────────────────────────────────────
  const handleParseSnippet = () => {
    const extract = (key: string) => {
      const m = pasteRaw.match(new RegExp(`${key}\\s*[:=]\\s*["'\`]([^"'\`]+)["'\`]`));
      return m ? m[1].trim() : '';
    };
    const parsed: FirebaseWebConfig = {
      apiKey: extract('apiKey') || fbForm.apiKey,
      authDomain: extract('authDomain') || fbForm.authDomain,
      projectId: extract('projectId') || fbForm.projectId,
      storageBucket: extract('storageBucket') || fbForm.storageBucket,
      messagingSenderId: extract('messagingSenderId') || fbForm.messagingSenderId,
      appId: extract('appId') || fbForm.appId,
    };
    setFbForm(parsed);
  };

  const handleSaveFirebaseConfig = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbForm.apiKey || !fbForm.authDomain || !fbForm.projectId || !fbForm.appId) {
      setAuthMsg({ type: 'err', text: 'Please fill apiKey, authDomain, projectId, and appId.' });
      return;
    }
    saveRuntimeFirebaseConfig(fbForm);
    window.location.reload();
  };

  // ── Auth Handlers ─────────────────────────────────────────────────────────
  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthMsg(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthMsg({ type: 'err', text: formatAuthError(err) });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthMsg(null);
    try {
      if (authMode === 'signin') {
        await signInWithEmail(email, password);
      } else if (authMode === 'signup') {
        await signUpWithEmail(email, password, displayName);
        setAuthMsg({ type: 'ok', text: 'Account created! Check your inbox for a verification email.' });
      } else {
        await resetPassword(email);
        setAuthMsg({ type: 'ok', text: 'Password reset link sent to your email.' });
      }
    } catch (err) {
      setAuthMsg({ type: 'err', text: formatAuthError(err) });
    } finally {
      setAuthLoading(false);
    }
  };

  // ── Member Handlers ───────────────────────────────────────────────────────
  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWs) return;
    setInviting(true);
    setActionMsg(null);
    try {
      await inviteWorkspaceMember(activeWs.workspaceId, activeWs.name, {
        email: inviteEmail,
        label: inviteLabel,
        role: inviteRole,
        modules: inviteModules,
      });
      setActionMsg({
        type: 'ok',
        text: `Granted ${inviteRole.toUpperCase()} access to ${inviteEmail.trim().toLowerCase()}. They will see "${activeWs.name}" as soon as they sign in!`,
      });
      setInviteEmail('');
      setInviteLabel('');
      setInviteRole('editor');
      setInviteModules({ ...DEFAULT_GUEST_PERMISSIONS });
      await loadOwnerData(activeWs.workspaceId);
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err?.message || 'Failed to invite member.' });
    } finally {
      setInviting(false);
    }
  };

  const handleRevoke = async (member: WorkspaceMember) => {
    if (!activeWs) return;
    if (!confirm(`Immediately revoke ALL access for ${member.label} (${member.email})?\n\nFirebase Security Rules will block their access right away.`)) {
      return;
    }
    setActionMsg(null);
    try {
      await revokeMemberAccess(activeWs.workspaceId, member.email);
      setActionMsg({ type: 'ok', text: `Access revoked instantly for ${member.email}.` });
      await loadOwnerData(activeWs.workspaceId);
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err?.message || 'Failed to revoke access.' });
    }
  };

  const handleRestore = async (member: WorkspaceMember) => {
    if (!activeWs) return;
    setActionMsg(null);
    try {
      await restoreMemberAccess(activeWs.workspaceId, activeWs.name, member);
      setActionMsg({ type: 'ok', text: `Access restored for ${member.email}.` });
      await loadOwnerData(activeWs.workspaceId);
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err?.message || 'Failed to restore access.' });
    }
  };

  const handleDeleteMember = async (member: WorkspaceMember) => {
    if (!activeWs) return;
    if (!confirm(`Permanently remove ${member.email} from the member list?`)) return;
    try {
      await deleteMemberRecord(activeWs.workspaceId, member.email);
      setActionMsg({ type: 'ok', text: `Removed ${member.email}.` });
      await loadOwnerData(activeWs.workspaceId);
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err?.message || 'Failed to remove member.' });
    }
  };

  const startEditMember = (m: WorkspaceMember) => {
    setEditingMemberEmail(m.email);
    setEditMemberRole(m.role === 'viewer' ? 'viewer' : 'editor');
    setEditMemberModules({ ...DEFAULT_GUEST_PERMISSIONS, ...(m.modules || {}) });
  };

  const saveEditMember = async (memberEmail: string) => {
    if (!activeWs) return;
    try {
      await updateWorkspaceMember(activeWs.workspaceId, activeWs.name, memberEmail, {
        role: editMemberRole,
        modules: editMemberModules,
      });
      setEditingMemberEmail(null);
      setActionMsg({ type: 'ok', text: `Permissions updated for ${memberEmail}.` });
      await loadOwnerData(activeWs.workspaceId);
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err?.message || 'Failed to update permissions.' });
    }
  };

  const handleRenameWorkspace = async () => {
    if (!activeWs || !wsNameInput.trim()) return;
    try {
      await renameWorkspace(activeWs.workspaceId, wsNameInput);
      setEditingName(false);
      setActionMsg({ type: 'ok', text: 'Workspace renamed.' });
      await loadOwnerData(activeWs.workspaceId);
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err?.message || 'Failed to rename workspace.' });
    }
  };

  const handleMigrateLocal = async () => {
    if (!activeWs) return;
    if (!confirm(`Upload ${localCount} local record(s) from this device into "${activeWs.name}" on Firebase Cloud?`)) return;
    setMigrating(true);
    setActionMsg(null);
    try {
      const res = await migrateLocalToFirebase();
      setActionMsg({
        type: 'ok',
        text: `Migrated ${res.migrated} record(s) to Firebase Cloud! (${Object.entries(res.byStore).map(([k, v]) => `${k}: ${v}`).join(', ')})`,
      });
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err?.message || 'Migration failed.' });
    } finally {
      setMigrating(false);
    }
  };

  const handleMigrateSheets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWs) return;
    if (!sheetUrlInput.trim()) {
      setActionMsg({ type: 'err', text: 'Paste your Google Apps Script Web App URL first (found in Settings → Google Sheets).' });
      return;
    }
    setMigratingSheets(true);
    setActionMsg(null);
    try {
      const res = await migrateGoogleSheetsToFirebase({
        scriptUrl: sheetUrlInput.trim(),
        includeVault: includeVaultInSheetSync,
      });
      const summary = Object.entries(res.byStore).map(([k, v]) => `${k}: ${v}`).join(', ');
      setActionMsg({
        type: 'ok',
        text: res.migrated > 0
          ? `Synced ${res.migrated} record(s) from Google Sheets into "${activeWs.name}"! (${summary}) Your invited family members can now view them immediately.`
          : 'Connected to Google Sheets, but no rows were found to import.',
      });
      if (isOwner) await loadOwnerData(activeWs.workspaceId);
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err?.message || 'Google Sheets migration failed.' });
    } finally {
      setMigratingSheets(false);
    }
  };

  const copyShareMessage = () => {
    const appUrl = window.location.origin + '/family';
    const text = `Hi! I've shared our family finance tracker "${activeWs?.name || 'PanamKasu'}" with you.\n\n1. Open: ${appUrl}\n2. Sign in with your invited Google / Email account\n3. Select "${activeWs?.name || 'Shared Finance'}" in the workspace switcher.`;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2500);
    });
  };

  const toggleModule = (
    setter: React.Dispatch<React.SetStateAction<ModulePermissions>>,
    mod: FinanceModule
  ) => {
    setter(prev => ({ ...prev, [mod]: !prev[mod] }));
  };

  const activeMembers = members.filter(m => m.status === 'active');
  const revokedMembers = members.filter(m => m.status === 'revoked');

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-violet-100 dark:bg-violet-900/40 text-violet-600 dark:text-violet-400">
              👨‍👩‍👧
            </span>
            Family &amp; Shared Access
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Firebase Spark (Free) Cloud Sync · Grant role-based access to your wife or family &amp; revoke anytime instantly.
          </p>
        </div>

        {user && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => refreshWorkspaces()}
              className="px-3 py-2 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              ↻ Refresh
            </button>
            <button
              onClick={() => logoutFirebase()}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors"
            >
              Sign Out
            </button>
          </div>
        )}
      </div>

      {/* Security Architecture Banner */}
      <div className="bg-gradient-to-r from-violet-50 to-emerald-50 dark:from-violet-950/40 dark:to-emerald-950/30 border border-violet-200/70 dark:border-violet-800/50 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="text-2xl">🛡️</div>
        <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5 flex-1">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            Zero-Trust Database Security (Firebase Spark Free Plan)
          </p>
          <p>
            Permissions &amp; instant revocation are enforced on Firebase servers via <code className="px-1 py-0.5 rounded bg-white/70 dark:bg-slate-800">firestore.rules</code> — not just hidden in the UI. Revoking a member blocks their access in milliseconds.
          </p>
        </div>
      </div>

      {/* ── Case 1: Firebase Not Yet Configured ── */}
      {!configured && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-5 shadow-sm">
          <div>
            <span className="inline-block text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 mb-2">
              5-Minute Free Setup
            </span>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Connect Your Free Firebase Project
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Firebase Spark Plan is 100% free (no credit card required: 50K reads/day, 20K writes/day, 1 GiB storage, unlimited Auth).
            </p>
          </div>

          <ol className="text-sm text-slate-600 dark:text-slate-300 space-y-2 list-decimal ml-5">
            <li>Go to <a href="https://console.firebase.google.com" target="_blank" rel="noopener noreferrer" className="text-violet-600 dark:text-violet-400 font-medium underline">console.firebase.google.com</a> → <strong>Create a project</strong> (Spark Free plan).</li>
            <li>Enable <strong>Authentication</strong> → Sign-in methods → turn on <strong>Google</strong> and <strong>Email/Password</strong>.</li>
            <li>Enable <strong>Cloud Firestore</strong> → Create database (Production mode) → paste the repo&apos;s <code className="text-xs bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 rounded">firestore.rules</code> into the Rules tab &amp; click <strong>Publish</strong>.</li>
            <li>In <strong>Project Settings → Your apps → Web (&lt;/&gt;)</strong>, copy your <code className="text-xs bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 rounded">firebaseConfig</code> and either set <code className="text-xs bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 rounded">VITE_FIREBASE_*</code> in Netlify/<code>.env</code> OR paste it below to connect right now!</li>
          </ol>

          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-700">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Quick Paste — paste your Firebase <code>firebaseConfig</code> snippet:
            </label>
            <div className="flex gap-2">
              <textarea
                rows={3}
                value={pasteRaw}
                onChange={e => setPasteRaw(e.target.value)}
                placeholder={`const firebaseConfig = {\n  apiKey: "AIza...",\n  authDomain: "your-app.firebaseapp.com",\n  projectId: "your-app",\n  appId: "1:..."\n};`}
                className="flex-1 text-xs font-mono px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-violet-400"
              />
              <button
                type="button"
                onClick={handleParseSnippet}
                className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 self-start"
              >
                Auto-Fill
              </button>
            </div>
          </div>

          <form onSubmit={handleSaveFirebaseConfig} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(['apiKey', 'authDomain', 'projectId', 'appId', 'storageBucket', 'messagingSenderId'] as const).map(k => (
              <div key={k}>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  {k}{['apiKey', 'authDomain', 'projectId', 'appId'].includes(k) ? ' *' : ''}
                </label>
                <input
                  type="text"
                  value={fbForm[k] || ''}
                  onChange={e => setFbForm(prev => ({ ...prev, [k]: e.target.value }))}
                  placeholder={`VITE_FIREBASE_${k.replace(/([A-Z])/g, '_$1').toUpperCase()}`}
                  className="w-full px-3 py-2 rounded-xl text-sm border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-400"
                />
              </div>
            ))}
            {authMsg && (
              <p className="sm:col-span-2 text-xs text-rose-600 dark:text-rose-400 font-medium">{authMsg.text}</p>
            )}
            <div className="sm:col-span-2 flex items-center gap-3 pt-1">
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold shadow-sm transition-colors"
              >
                Connect Firebase &amp; Reload
              </button>
              <span className="text-xs text-slate-400">
                Saved in your browser. For production, add the same keys to Netlify Environment Variables.
              </span>
            </div>
          </form>
        </div>
      )}

      {/* ── Case 2: Configured, Waiting for Sign In ── */}
      {configured && authReady && !user && (
        <div className="max-w-md mx-auto bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 shadow-sm space-y-5">
          <div className="text-center">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {authMode === 'signin' && 'Sign in to Cloud Sync'}
              {authMode === 'signup' && 'Create Free Account'}
              {authMode === 'reset' && 'Reset Password'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Sync across devices and securely share workspaces with your family.
            </p>
          </div>

          <button
            type="button"
            disabled={authLoading}
            onClick={handleGoogleSignIn}
            className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-100 transition-colors disabled:opacity-50"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/>
              <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"/>
              <path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"/>
              <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/>
            </svg>
            Continue with Google
          </button>

          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
            <span className="text-xs text-slate-400">or with email</span>
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
          </div>

          <form onSubmit={handleEmailAuth} className="space-y-3">
            {authMode === 'signup' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Your Name</label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={e => setDisplayName(e.target.value)}
                  placeholder="e.g., Mani"
                  className="w-full px-3 py-2.5 rounded-xl text-sm border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-400"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="w-full px-3 py-2.5 rounded-xl text-sm border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-400"
              />
            </div>
            {authMode !== 'reset' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="w-full px-3 py-2.5 rounded-xl text-sm border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-400"
                />
              </div>
            )}

            {authMsg && (
              <div className={`text-xs px-3 py-2 rounded-xl ${authMsg.type === 'ok' ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300' : 'bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300'}`}>
                {authMsg.text}
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
            >
              {authLoading ? 'Please wait...' : authMode === 'signin' ? 'Sign In' : authMode === 'signup' ? 'Create Account' : 'Send Reset Link'}
            </button>
          </form>

          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1">
            {authMode === 'signin' ? (
              <>
                <button onClick={() => { setAuthMode('signup'); setAuthMsg(null); }} className="text-violet-600 dark:text-violet-400 hover:underline">
                  Create account
                </button>
                <button onClick={() => { setAuthMode('reset'); setAuthMsg(null); }} className="hover:underline">
                  Forgot password?
                </button>
              </>
            ) : (
              <button onClick={() => { setAuthMode('signin'); setAuthMsg(null); }} className="text-violet-600 dark:text-violet-400 hover:underline">
                ← Back to Sign In
              </button>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-700 flex justify-between items-center text-xs">
            <button
              type="button"
              onClick={() => setShowSetupWizard(s => !s)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              {showSetupWizard ? 'Hide' : 'Edit'} Firebase config
            </button>
            {localStorage.getItem('panamkasu_firebase_config') && (
              <button
                type="button"
                onClick={() => { clearRuntimeFirebaseConfig(); window.location.reload(); }}
                className="text-rose-500 hover:underline"
              >
                Reset local config
              </button>
            )}
          </div>

          {showSetupWizard && (
            <form onSubmit={handleSaveFirebaseConfig} className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-700">
              {(['apiKey', 'authDomain', 'projectId', 'appId'] as const).map(k => (
                <input
                  key={k}
                  type="text"
                  value={fbForm[k] || ''}
                  onChange={e => setFbForm(prev => ({ ...prev, [k]: e.target.value }))}
                  placeholder={k}
                  className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900"
                />
              ))}
              <button type="submit" className="w-full py-1.5 rounded-lg bg-slate-800 dark:bg-violet-600 text-white text-xs font-semibold">
                Save &amp; Reload
              </button>
            </form>
          )}
        </div>
      )}

      {/* ── Case 3: Signed In — Workspace Switcher & Family Management ── */}
      {configured && user && (
        <div className="space-y-6">
          {(storeError || actionMsg) && (
            <div className={`px-4 py-3 rounded-xl text-sm font-medium border ${
              actionMsg?.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-900/20 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
            }`}>
              {actionMsg?.text || storeError}
            </div>
          )}

          {!user.emailVerified && (
            <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-200">
              <div>
                <p className="font-semibold">Verify your email to access invited family workspaces</p>
                <p className="mt-0.5 text-amber-700 dark:text-amber-300">
                  Your personal workspace works right away, but shared workspaces require a verified email address to protect family invites.
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await resendVerificationEmail();
                    setActionMsg({ type: 'ok', text: 'Verification email sent! Check your inbox and reload once verified.' });
                  } catch (err) {
                    setActionMsg({ type: 'err', text: formatAuthError(err) });
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold whitespace-nowrap transition-colors"
              >
                Resend Verification Email
              </button>
            </div>
          )}

          {/* Signed-in Profile & Workspace Switcher */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-violet-600 to-indigo-500 text-white font-bold flex items-center justify-center text-base shadow">
                  {(user.displayName || user.email || 'U')[0].toUpperCase()}
                </div>
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                    {user.displayName || 'PanamKasu User'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    {user.email}
                    {user.emailVerified && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                        Verified
                      </span>
                    )}
                  </p>
                </div>
              </div>

              {localCount > 0 && activeWs && activeWs.role !== 'viewer' && (
                <button
                  onClick={handleMigrateLocal}
                  disabled={migrating}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50"
                >
                  {migrating ? 'Migrating...' : `☁️ Migrate ${localCount} Local Record(s) to Cloud`}
                </button>
              )}
            </div>

            {/* Workspace cards */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-700">
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2.5">
                Active Workspace ({workspaces.length})
              </p>
              {loadingWorkspaces ? (
                <p className="text-sm text-slate-400">Loading workspaces...</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {workspaces.map(ws => {
                    const selected = ws.workspaceId === activeWorkspaceId;
                    return (
                      <button
                        key={ws.workspaceId}
                        onClick={() => setActiveWorkspace(ws.workspaceId)}
                        className={`text-left p-4 rounded-xl border transition-all ${
                          selected
                            ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-900/25 ring-2 ring-violet-500/20'
                            : 'border-slate-200 dark:border-slate-700 hover:border-violet-300 dark:hover:border-violet-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                            {ws.isPersonal ? '🏠 ' : '🤝 '}{ws.name}
                          </span>
                          <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full ${
                            ws.role === 'owner'
                              ? 'bg-violet-100 dark:bg-violet-900/50 text-violet-700 dark:text-violet-300'
                              : ws.role === 'editor'
                              ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300'
                          }`}>
                            {ws.role}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                          {ws.isPersonal ? 'Your personal cloud ledger' : `Shared by ${ws.ownerEmail}`}
                        </p>
                        {selected && (
                          <p className="text-[11px] text-violet-600 dark:text-violet-400 font-medium mt-1.5">
                            ✓ Currently active across all pages
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Owner workspace rename + share link */}
            {activeWs && isOwner && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
                {editingName ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={wsNameInput}
                      onChange={e => setWsNameInput(e.target.value)}
                      className="px-3 py-1.5 rounded-lg text-sm border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                    <button onClick={handleRenameWorkspace} className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-semibold">
                      Save
                    </button>
                    <button onClick={() => setEditingName(false)} className="px-2.5 py-1.5 rounded-lg text-xs text-slate-500">
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setEditingName(true)}
                    className="text-xs text-slate-500 hover:text-violet-600 dark:text-slate-400 dark:hover:text-violet-400 font-medium"
                  >
                    ✏️ Rename workspace &ldquo;{activeWs.name}&rdquo;
                  </button>
                )}

                <button
                  onClick={copyShareMessage}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                >
                  {copiedInvite ? '✓ Invite Message Copied!' : '📋 Copy WhatsApp Invite Instructions'}
                </button>
              </div>
            )}
          </div>

          {/* ── Non-Owner Info View ── */}
          {activeWs && !isOwner && (
            <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl p-5 space-y-2">
              <p className="font-semibold text-amber-900 dark:text-amber-200 text-sm">
                Viewing Shared Workspace: {activeWs.name}
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300">
                Your role is <strong className="uppercase">{activeWs.role}</strong>. Allowed sections:{' '}
                {ALL_MODULES.filter(m => activeWs.modules[m.key]).map(m => m.label).join(', ') || 'None'}.
                Switch back to your personal workspace above to invite members of your own.
              </p>
            </div>
          )}

          {/* ── Owner: Sync Existing Google Sheet Data into Firebase Cloud ── */}
          {activeWs && isOwner && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 p-5 shadow-sm space-y-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  📊 Import Existing Google Sheet Data → Firebase Cloud
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Already tracking in Google Sheets? Pull all your Transactions, Investments, Insurance &amp; Subscriptions into this Firebase Cloud workspace so your wife &amp; family can see them right away. Safe to re-run (no duplicates).
                </p>
              </div>

              <form onSubmit={handleMigrateSheets} className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    required
                    value={sheetUrlInput}
                    onChange={e => setSheetUrlInput(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="flex-1 px-3 py-2 rounded-xl text-xs font-mono border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                  />
                  <button
                    type="submit"
                    disabled={migratingSheets}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    {migratingSheets ? 'Importing from Sheet...' : '☁️ Sync Sheet to Cloud'}
                  </button>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeVaultInSheetSync}
                    onChange={e => setIncludeVaultInSheetSync(e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  Also import Vault passwords (keep unchecked to leave passwords only in your Sheet/device)
                </label>
              </form>
            </div>
          )}

          {/* ── Owner: Grant Access Form ── */}
          {activeWs && isOwner && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  ➕ Grant Access to Wife, Family, or Trusted Person
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Invite by email even before they create an account. Choose exactly which sections they can see or edit.
                </p>
              </div>

              <form onSubmit={handleInvite} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Person&apos;s Email *
                    </label>
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={e => setInviteEmail(e.target.value)}
                      placeholder="wife@gmail.com"
                      className="w-full px-3 py-2 rounded-xl text-sm border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Relation / Label
                    </label>
                    <input
                      type="text"
                      value={inviteLabel}
                      onChange={e => setInviteLabel(e.target.value)}
                      placeholder="e.g., Wife, Dad, CA"
                      className="w-full px-3 py-2 rounded-xl text-sm border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Permission Level
                    </label>
                    <select
                      value={inviteRole}
                      onChange={e => setInviteRole(e.target.value as 'editor' | 'viewer')}
                      className="w-full px-3 py-2 rounded-xl text-sm border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-400"
                    >
                      <option value="editor">Editor (View + Add / Edit)</option>
                      <option value="viewer">Viewer (Read-Only)</option>
                    </select>
                  </div>
                </div>

                {/* Module toggles */}
                <div>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                    Allowed Financial Modules:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {ALL_MODULES.map(mod => {
                      const checked = inviteModules[mod.key];
                      return (
                        <label
                          key={mod.key}
                          className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                            checked
                              ? 'border-violet-400 bg-violet-50/60 dark:bg-violet-900/20'
                              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/40'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleModule(setInviteModules, mod.key)}
                            className="mt-0.5 rounded text-violet-600 focus:ring-violet-500"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{mod.label}</p>
                            <p className="text-[11px] text-slate-400 dark:text-slate-500">{mod.desc}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={inviting}
                  className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
                >
                  {inviting ? 'Granting Access...' : 'Grant Access Now'}
                </button>
              </form>
            </div>
          )}

          {/* ── Owner: Active Members & Instant Revoke ── */}
          {activeWs && isOwner && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  👥 People with Access ({activeMembers.length})
                </h2>
                {loadingMembers && <span className="text-xs text-slate-400">Refreshing...</span>}
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-700">
                {activeMembers.map(m => {
                  const isEditingThis = editingMemberEmail === m.email;
                  return (
                    <div key={m.email} className="py-3.5 first:pt-0 last:pb-0 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                              {m.label}
                            </span>
                            <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full ${
                              m.role === 'owner'
                                ? 'bg-violet-100 dark:bg-violet-900/50 text-violet-700 dark:text-violet-300'
                                : m.role === 'editor'
                                ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300'
                            }`}>
                              {m.role}
                            </span>
                            <span className="text-xs text-slate-400 truncate">{m.email}</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {ALL_MODULES.filter(mod => m.modules?.[mod.key]).map(mod => (
                              <span
                                key={mod.key}
                                className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                              >
                                {mod.label}
                              </span>
                            ))}
                          </div>
                        </div>

                        {m.role !== 'owner' && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              onClick={() => isEditingThis ? setEditingMemberEmail(null) : startEditMember(m)}
                              className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                            >
                              {isEditingThis ? 'Cancel' : 'Edit'}
                            </button>
                            <button
                              onClick={() => handleRevoke(m)}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition-colors"
                            >
                              🚫 Revoke Access
                            </button>
                          </div>
                        )}
                      </div>

                      {isEditingThis && (
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-3">
                          <div className="flex items-center gap-3">
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Role:</label>
                            <select
                              value={editMemberRole}
                              onChange={e => setEditMemberRole(e.target.value as 'editor' | 'viewer')}
                              className="px-2.5 py-1 rounded-lg text-xs border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                            >
                              <option value="editor">Editor (View + Add/Edit)</option>
                              <option value="viewer">Viewer (Read-Only)</option>
                            </select>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {ALL_MODULES.map(mod => (
                              <label key={mod.key} className="inline-flex items-center gap-1.5 text-xs bg-white dark:bg-slate-800 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editMemberModules[mod.key]}
                                  onChange={() => toggleModule(setEditMemberModules, mod.key)}
                                />
                                {mod.label}
                              </label>
                            ))}
                          </div>
                          <button
                            onClick={() => saveEditMember(m.email)}
                            className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold"
                          >
                            Save Permissions
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Revoked members */}
              {revokedMembers.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-700 space-y-2.5">
                  <p className="text-xs font-semibold text-rose-500 uppercase tracking-wider">
                    Revoked Access ({revokedMembers.length})
                  </p>
                  {revokedMembers.map(m => (
                    <div key={m.email} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/50">
                      <div>
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-300 line-through">
                          {m.label} ({m.email})
                        </p>
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">
                          Revoked {m.revokedAt ? new Date(m.revokedAt).toLocaleString() : ''} · Blocked by Firestore Security Rules
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleRestore(m)}
                          className="px-3 py-1 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          Restore
                        </button>
                        <button
                          onClick={() => handleDeleteMember(m)}
                          className="px-2.5 py-1 rounded-lg text-xs text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-900/40"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── Owner: Immutable Security Audit Log ── */}
          {activeWs && isOwner && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    📜 Security Audit Log
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Append-only log of all access grants, revocations, permission edits, and bulk imports.
                  </p>
                </div>
                <button
                  onClick={() => setShowAudit(s => !s)}
                  className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline"
                >
                  {showAudit ? 'Hide Log' : `Show (${auditLogs.length})`}
                </button>
              </div>

              {showAudit && (
                <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-700 max-h-72 overflow-y-auto">
                  {auditLogs.length === 0 ? (
                    <p className="text-xs text-slate-400 py-3">No audit events recorded yet.</p>
                  ) : (
                    auditLogs.map(log => (
                      <div key={log.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                        <div>
                          <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 mr-2">
                            {log.action}
                          </span>
                          <span className="text-slate-700 dark:text-slate-200">{log.details}</span>
                          <p className="text-[11px] text-slate-400 mt-0.5">by {log.actorEmail}</p>
                        </div>
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">
                          {new Date(log.timestamp).toLocaleString()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
