import { useEffect, useState } from 'react';
import { Outlet, NavLink, Link } from 'react-router-dom';
import SlidingNavPill from './SlidingNavPill';
import PageTransition from './PageTransition';
import { useWorkspaceStore } from '../lib/workspace';
import { getScriptUrl } from '../lib/api';

function DashboardIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}

function CreditCardIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1" y="4" width="22" height="16" rx="2" />
      <line x1="1" y1="10" x2="23" y2="10" />
    </svg>
  );
}

function MapGridIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="3" y1="9" x2="21" y2="9" />
      <line x1="3" y1="15" x2="21" y2="15" />
      <line x1="9" y1="3" x2="9" y2="21" />
      <line x1="15" y1="3" x2="15" y2="21" />
    </svg>
  );
}

function UploadCsvIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

function UsersIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function TrendingUpIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
      <polyline points="17 6 23 6 23 12" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

function SplitIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </svg>
  );
}

function SparkleIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5z"/>
      <path d="M19 15l.75 2.25L22 18l-2.25.75L19 21l-.75-2.25L16 18l2.25-.75z"/>
      <path d="M5 3l.5 1.5L7 5l-1.5.5L5 7l-.5-1.5L3 5l1.5-.5z"/>
    </svg>
  );
}

function CogIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

function BookIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      <line x1="9" y1="7" x2="15" y2="7" />
      <line x1="9" y1="11" x2="15" y2="11" />
    </svg>
  );
}

function CalculatorIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <line x1="8" y1="6" x2="16" y2="6" />
      <line x1="8" y1="10" x2="10" y2="10" />
      <line x1="14" y1="10" x2="16" y2="10" />
      <line x1="8" y1="14" x2="10" y2="14" />
      <line x1="14" y1="14" x2="16" y2="14" />
      <line x1="8" y1="18" x2="10" y2="18" />
      <line x1="14" y1="18" x2="16" y2="18" />
    </svg>
  );
}

function TaxIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <polyline points="14 2 14 8 20 8"/>
      <line x1="8" y1="13" x2="16" y2="13"/>
      <line x1="8" y1="17" x2="13" y2="17"/>
      <line x1="8" y1="9" x2="10" y2="9"/>
    </svg>
  );
}

function SunIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="5" />
      <line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" />
      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
      <line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" />
      <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

function ChevronLeftIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

const nav = [
  { to: '/', label: 'Dashboard', Icon: DashboardIcon },
  { to: '/transactions', label: 'Transactions', Icon: CreditCardIcon },
  { to: '/spending-map', label: 'Spending Map', Icon: MapGridIcon },
  { to: '/import', label: 'Zerodha / CSV', Icon: UploadCsvIcon },
  { to: '/family', label: 'Family Access', Icon: UsersIcon },
  { to: '/investments', label: 'Investments', Icon: TrendingUpIcon },
  { to: '/insurance', label: 'Insurance', Icon: ShieldIcon },
  { to: '/subscriptions', label: 'Subscriptions', Icon: RefreshIcon },
  { to: '/vault', label: 'Vault', Icon: LockIcon },
  { to: '/split', label: 'Split', Icon: SplitIcon },
  { to: '/ai', label: 'Google AI', Icon: SparkleIcon },
  { to: '/calculators', label: 'Calculators', Icon: CalculatorIcon },
  { to: '/tax', label: 'Income Tax', Icon: TaxIcon },
  { to: '/learn', label: 'Learn', Icon: BookIcon },
  { to: '/settings', label: 'Settings', Icon: CogIcon },
];

// Clean 5-item mobile bottom tab bar (all 15 pages remain in the mobile slide-out drawer)
const mobileBottomNav = [
  { to: '/', label: 'Home', Icon: DashboardIcon },
  { to: '/transactions', label: 'Tracker', Icon: CreditCardIcon },
  { to: '/spending-map', label: 'Map', Icon: MapGridIcon },
  { to: '/investments', label: 'Invest', Icon: TrendingUpIcon },
  { to: '/family', label: 'Family', Icon: UsersIcon },
];

interface LayoutProps {
  dark: boolean;
  onToggleDark: () => void;
}

export default function Layout({ dark, onToggleDark }: LayoutProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('sidebar_collapsed') === 'true'; } catch { return false; }
  });

  const { user, workspaces, activeWorkspaceId } = useWorkspaceStore();
  const activeWs = workspaces.find(w => w.workspaceId === activeWorkspaceId) || null;
  const hasSheets = Boolean(getScriptUrl());

  const syncLabel = activeWs
    ? `Cloud: ${activeWs.name}`
    : hasSheets
    ? 'Synced to Google Sheets'
    : 'Local Device Mode';

  useEffect(() => {
    try { localStorage.setItem('sidebar_collapsed', String(collapsed)); } catch { /* ignore */ }
  }, [collapsed]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const activeClass = 'bg-gradient-to-r from-violet-600 to-violet-500 text-white shadow-md shadow-amber-200/60/50';
  const inactiveClass = 'text-slate-500 dark:text-slate-400 hover:bg-violet-50 dark:hover:bg-violet-900/30 hover:text-violet-700 dark:hover:text-violet-400';

  const ThemeToggle = ({ showLabel }: { showLabel?: boolean }) => (
    <button
      onClick={onToggleDark}
      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors ${!showLabel ? 'justify-center' : ''}`}
      aria-label="Toggle dark mode"
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      {dark ? <SunIcon /> : <MoonIcon />}
      {showLabel && <span>{dark ? 'Light mode' : 'Dark mode'}</span>}
    </button>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 dark:bg-slate-900">
      {/* ── Desktop Sidebar ── */}
      <aside className={`hidden md:flex flex-shrink-0 bg-white dark:bg-slate-800 border-r border-slate-100 dark:border-slate-700 flex-col transition-all duration-200 ${collapsed ? 'w-16' : 'w-60'}`}>
        {/* Brand + collapse toggle */}
        <div className={`pt-5 pb-4 flex items-center ${collapsed ? 'justify-center px-2' : 'justify-between px-5'}`}>
          {!collapsed && (
            <div className="flex items-center gap-3 min-w-0">
              <img src="/icon.svg" alt="PanamKasu" className="w-9 h-9 rounded-xl shadow-lg shadow-amber-200/60 flex-shrink-0" />
              <div className="min-w-0">
                <p className="font-bold text-slate-800 dark:text-slate-100 text-sm leading-none truncate">PanamKasu</p>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 truncate">Daily &amp; Wealth Tracker</p>
              </div>
            </div>
          )}
          {collapsed && (
            <img src="/icon.svg" alt="PanamKasu" className="w-8 h-8 rounded-xl shadow-lg shadow-amber-200/60" />
          )}
          <button
            onClick={() => setCollapsed(c => !c)}
            className={`flex-shrink-0 p-1.5 rounded-lg text-slate-400 hover:text-violet-600 hover:bg-violet-50 dark:hover:bg-violet-900/30 dark:hover:text-violet-400 transition-colors ${collapsed ? 'mt-3' : ''}`}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRightIcon /> : <ChevronLeftIcon />}
          </button>
        </div>

        <div className="mx-3 h-px bg-slate-100 dark:bg-slate-700" />

        {/* Nav */}
        <SlidingNavPill items={nav} variant="sidebar" collapsed={collapsed} />

        <div className="mx-3 h-px bg-slate-100 dark:bg-slate-700" />

        {/* Footer */}
        <div className={`py-4 space-y-2 ${collapsed ? 'px-2' : 'px-4'}`}>
          <ThemeToggle showLabel={!collapsed} />
          {!collapsed && (
            <>
              <Link to="/family" className="flex items-center gap-2 px-3 py-1 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors">
                <span className="relative flex h-2 w-2 flex-shrink-0">
                  <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-60 ${activeWs ? 'bg-violet-400' : 'bg-emerald-400'}`} />
                  <span className={`relative inline-flex rounded-full h-2 w-2 ${activeWs ? 'bg-violet-500' : 'bg-emerald-500'}`} />
                </span>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate" title={syncLabel}>{syncLabel}</p>
              </Link>
              <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 pt-1">
                <a href="/privacy-policy.html" target="_blank" rel="noopener" className="text-xs text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-400 transition-colors">Privacy</a>
                <a href="/refund-policy.html" target="_blank" rel="noopener" className="text-xs text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-400 transition-colors">Refunds</a>
                <a href="mailto:pcbzmani@gmail.com" className="text-xs text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-400 transition-colors">Contact</a>
              </div>
              <div className="px-3 pt-1">
                <a
                  href="https://manikandanmuthiah.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-slate-400 dark:text-slate-500 hover:text-violet-600 dark:hover:text-violet-400 transition-colors"
                >
                  Built by Manikandan Muthiah
                </a>
              </div>
            </>
          )}
          {collapsed && (
            <Link to="/family" className="flex justify-center" title={syncLabel}>
              <span className="relative flex h-2 w-2">
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-60 ${activeWs ? 'bg-violet-400' : 'bg-emerald-400'}`} />
                <span className={`relative inline-flex rounded-full h-2 w-2 ${activeWs ? 'bg-violet-500' : 'bg-emerald-500'}`} />
              </span>
            </Link>
          )}
        </div>
      </aside>

      {/* ── Mobile Drawer overlay ── */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 md:hidden"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      {/* ── Mobile Drawer ── */}
      <aside
        role="dialog"
        aria-modal={drawerOpen}
        aria-label="Mobile navigation"
        aria-hidden={!drawerOpen}
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white dark:bg-slate-800 border-r border-slate-100 dark:border-slate-700 flex flex-col transform transition-transform duration-200 md:hidden ${drawerOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="px-5 pt-6 pb-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="PanamKasu" className="w-9 h-9 rounded-xl shadow-lg shadow-amber-200/60" />
            <div>
              <p className="font-bold text-slate-800 dark:text-slate-100 text-sm leading-none">PanamKasu</p>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">Daily &amp; Wealth Tracker</p>
            </div>
          </div>
          <button
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation menu"
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="mx-4 h-px bg-slate-100 dark:bg-slate-700" />

        <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
          {nav.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={() => setDrawerOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium transition-all duration-150 ${
                  isActive ? activeClass : inactiveClass
                }`
              }
            >
              <Icon />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="mx-4 h-px bg-slate-100 dark:bg-slate-700" />
        <div className="px-4 py-4 space-y-2">
          <ThemeToggle showLabel />
          <Link to="/family" onClick={() => setDrawerOpen(false)} className="flex items-center gap-2 px-3">
            <span className="relative flex h-2 w-2 flex-shrink-0">
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-60 ${activeWs ? 'bg-violet-400' : 'bg-emerald-400'}`} />
              <span className={`relative inline-flex rounded-full h-2 w-2 ${activeWs ? 'bg-violet-500' : 'bg-emerald-500'}`} />
            </span>
            <p className="text-xs text-slate-400 dark:text-slate-500 truncate">{syncLabel}</p>
          </Link>
          <div className="px-3 pt-1">
            <a
              href="https://manikandanmuthiah.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] text-slate-400 dark:text-slate-500 hover:text-violet-600 dark:hover:text-violet-400 transition-colors"
            >
              Built by Manikandan Muthiah
            </a>
          </div>
        </div>
      </aside>

      {/* ── Main area ── */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {/* Mobile top header */}
        <header className="md:hidden flex items-center justify-between px-4 py-3 bg-white dark:bg-slate-800 border-b border-slate-100 dark:border-slate-700 flex-shrink-0">
          <button
            onClick={() => setDrawerOpen(true)}
            className="p-2 -ml-2 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label="Open menu"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <div className="flex items-center gap-2">
            <img src="/icon.svg" alt="PanamKasu" className="w-7 h-7 rounded-lg shadow" />
            <p className="font-bold text-slate-800 dark:text-slate-100 text-sm">PanamKasu</p>
          </div>
          <button
            onClick={onToggleDark}
            className="p-2 -mr-2 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label="Toggle dark mode"
          >
            {dark ? <SunIcon /> : <MoonIcon />}
          </button>
        </header>

        {/* Active Shared Workspace Banner (visible whenever viewing a shared family workspace) */}
        {user && activeWs && !activeWs.isPersonal && (
          <div className="bg-violet-600 text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
            <div className="flex items-center gap-2">
              <span>🤝</span>
              <span className="font-semibold">Shared Workspace: {activeWs.name}</span>
              <span className="px-2 py-0.5 rounded-full bg-white/20 uppercase text-[10px] font-bold">
                {activeWs.role}{activeWs.role === 'viewer' ? ' (Read-Only)' : ''}
              </span>
            </div>
            <Link to="/family" className="underline font-semibold hover:text-violet-100">
              Switch Workspace
            </Link>
          </div>
        )}

        {/* Page content — keyed by activeWorkspaceId so switching workspaces reloads all views cleanly */}
        <main className="flex-1 overflow-auto pb-20 md:pb-0">
          <div key={activeWorkspaceId || 'local'} className="max-w-6xl mx-auto px-4 py-4 md:px-8 md:py-8">
            <PageTransition><Outlet /></PageTransition>
          </div>
        </main>
      </div>

      {/* ── Mobile Bottom Tab Bar ── */}
      <SlidingNavPill items={mobileBottomNav} variant="bottom-tabs" />
    </div>
  );
}
