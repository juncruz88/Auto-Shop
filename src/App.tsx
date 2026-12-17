import { useEffect, useState } from 'react';
import { ShopProvider, useShop } from './store';
import type { TabId } from './types';
import Sidebar from './components/Sidebar';
import InstallApp from './components/InstallApp';
import BackupFolderPrompt from './components/BackupFolderPrompt';
import LockScreen from './components/LockScreen';
import Dashboard from './components/Dashboard';
import Jobs from './components/Jobs';
import Payments from './components/Payments';
import CashUp from './components/CashUp';
import Customers from './components/Customers';
import Inventory from './components/Inventory';
import Schedule from './components/Schedule';
import Settings from './components/Settings';
import StorageWarning from './components/StorageWarning';
import { RELOCK_AFTER_MS, SCREEN_LOCK_EVENT, hasPin } from './lib/pin';

function Shell() {
  const [tab, setTab] = useState<TabId>('dashboard');
  const { state, startupNotice, dismissStartupNotice, storageIssue } = useShop();

  useEffect(() => {
    document.title = `${state.settings.shopName} — Shop Manager`;
  }, [state.settings.shopName]);

  return (
    <div className="app">
      <Sidebar tab={tab} onChange={setTab} />
      <main className="main">
        {storageIssue ? (
          <StorageWarning issue={storageIssue} onOpenSettings={() => setTab('settings')} />
        ) : null}
        {startupNotice ? (
          <div
            className={`startup-notice ${startupNotice.tone}`}
            role={startupNotice.tone === 'warning' ? 'alert' : 'status'}
          >
            <span>{startupNotice.message}</span>
            <button
              type="button"
              className="startup-notice-dismiss"
              onClick={dismissStartupNotice}
            >
              Dismiss
            </button>
          </div>
        ) : null}
        {tab === 'dashboard' ? <Dashboard navigate={setTab} /> : null}
        {tab === 'jobs' ? <Jobs /> : null}
        {tab === 'payments' ? <Payments /> : null}
        {tab === 'cashup' ? <CashUp /> : null}
        {tab === 'customers' ? <Customers /> : null}
        {tab === 'inventory' ? <Inventory /> : null}
        {tab === 'schedule' ? <Schedule /> : null}
        {tab === 'settings' ? <Settings /> : null}
      </main>
      <BackupFolderPrompt />
      <InstallApp />
    </div>
  );
}

export default function App() {
  const [locked, setLocked] = useState(() => hasPin());

  useEffect(() => {
    let hiddenAt = 0;

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt > 0 && Date.now() - hiddenAt >= RELOCK_AFTER_MS && hasPin()) {
        setLocked(true);
      }
      hiddenAt = 0;
    };

    const onLockRequest = () => {
      if (hasPin()) setLocked(true);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(SCREEN_LOCK_EVENT, onLockRequest);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(SCREEN_LOCK_EVENT, onLockRequest);
    };
  }, []);

  if (locked) return <LockScreen onUnlocked={() => setLocked(false)} />;

  return (
    <ShopProvider>
      <Shell />
    </ShopProvider>
  );
}
