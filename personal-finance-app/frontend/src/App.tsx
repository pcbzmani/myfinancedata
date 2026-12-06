import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import WelcomeModal from './components/WelcomeModal';
import { useDarkMode } from './hooks/useDarkMode';
import { useWorkspaceStore } from './lib/workspace';
import Dashboard from './pages/Dashboard';
import Transactions from './pages/Transactions';
import SpendingMap from './pages/SpendingMap';
import ImportCenter from './pages/ImportCenter';
import FamilyAccess from './pages/FamilyAccess';
import Investments from './pages/Investments';
import Insurance from './pages/Insurance';
import Subscriptions from './pages/Subscriptions';
import Vault from './pages/Vault';
import Split from './pages/Split';
import Settings from './pages/Settings';
import AIReport from './pages/AIReport';
import Calculators from './pages/Calculators';
import Learn from './pages/Learn';
import Admin from './pages/Admin';
import IncomeTax from './pages/IncomeTax';
import {
  notificationsGranted,
  isNotifDisabled,
  registerPeriodicSync,
  scheduleInAppReminder,
} from './lib/notifications';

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
    </BrowserRouter>
    </ErrorBoundary>
  );
}
