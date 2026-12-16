import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import WelcomeModal from './components/WelcomeModal';
import { useDarkMode } from './hooks/useDarkMode';
import { useWorkspaceStore } from './lib/workspace';
import {
  notificationsGranted,
  isNotifDisabled,
  registerPeriodicSync,
  scheduleInAppReminder,
} from './lib/notifications';

const Dashboard     = lazy(() => import('./pages/Dashboard'));
const Transactions  = lazy(() => import('./pages/Transactions'));
const SpendingMap   = lazy(() => import('./pages/SpendingMap'));
const ImportCenter  = lazy(() => import('./pages/ImportCenter'));
const FamilyAccess  = lazy(() => import('./pages/FamilyAccess'));
const Investments   = lazy(() => import('./pages/Investments'));
const Insurance     = lazy(() => import('./pages/Insurance'));
const Subscriptions = lazy(() => import('./pages/Subscriptions'));
const Vault         = lazy(() => import('./pages/Vault'));
const Split         = lazy(() => import('./pages/Split'));
const Settings      = lazy(() => import('./pages/Settings'));
const AIReport      = lazy(() => import('./pages/AIReport'));
const Calculators   = lazy(() => import('./pages/Calculators'));
const Learn         = lazy(() => import('./pages/Learn'));
const Admin         = lazy(() => import('./pages/Admin'));
const IncomeTax     = lazy(() => import('./pages/IncomeTax'));

function PageLoader() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[50vh] text-slate-400 dark:text-slate-500" role="status" aria-label="Loading page">
      <div className="w-7 h-7 border-2 border-violet-500 border-t-transparent rounded-full animate-spin mb-2" />
      <p className="text-xs font-medium">Loading…</p>
    </div>
  );
}

export default function App() {
  const { dark, toggle } = useDarkMode();
  const initAuthListener = useWorkspaceStore(s => s.initAuthListener);

  useEffect(() => {
    initAuthListener();
    // Re-register sync + schedule in-app reminder on load if already granted and not disabled
    if (notificationsGranted() && !isNotifDisabled()) {
      registerPeriodicSync();
      scheduleInAppReminder();
    }
  }, [initAuthListener]);

  return (
    <ErrorBoundary>
      <WelcomeModal />
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<Layout dark={dark} onToggleDark={toggle} />}>
              <Route index element={<Dashboard />} />
              <Route path="transactions" element={<Transactions />} />
              <Route path="spending-map" element={<SpendingMap />} />
              <Route path="import" element={<ImportCenter />} />
              <Route path="family" element={<FamilyAccess />} />
              <Route path="investments" element={<Investments />} />
              <Route path="insurance" element={<Insurance />} />
              <Route path="subscriptions" element={<Subscriptions />} />
              <Route path="vault" element={<Vault />} />
              <Route path="split" element={<Split />} />
              <Route path="ai" element={<AIReport />} />
              <Route path="calculators" element={<Calculators />} />
              <Route path="tax" element={<IncomeTax />} />
              <Route path="learn" element={<Learn />} />
              <Route path="settings" element={<Settings />} />
            </Route>
            {/* Admin — hidden route, password-protected at page level */}
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
