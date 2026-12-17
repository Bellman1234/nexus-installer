import { CircleAlert, X } from 'lucide-react'
import { useState } from 'react'
import { ConfirmationDialog } from './components/ConfirmationDialog.tsx'
import { InstallBar } from './components/InstallBar.tsx'
import { ListDialog } from './components/ListDialog.tsx'
import { SearchBar } from './components/SearchBar.tsx'
import { Sidebar } from './components/Sidebar.tsx'
import { UninstallDialog } from './components/UninstallDialog.tsx'
import { UpdateDialog } from './components/UpdateDialog.tsx'
import { useNexus } from './hooks/useNexus.tsx'
import { Catalog } from './pages/Catalog.tsx'
import { Checkup } from './pages/Checkup.tsx'
import { Cleanup } from './pages/Cleanup.tsx'
import { Dashboard } from './pages/Dashboard.tsx'
import { QueueView } from './pages/QueueView.tsx'
import { SettingsPage } from './pages/Settings.tsx'
import { Uninstall } from './pages/Uninstall.tsx'

export function App() {
  const { view, query, winget, error, dismissError, go, nexusUpdate, openedList } = useNexus()
  const [confirming, setConfirming] = useState<'install' | 'uninstall'>()
  // The Uninstall page filters its own list instead.
  const searching = query.trim() !== '' && view !== 'uninstall'

  return (
    <div className="grid h-screen grid-cols-[268px_1fr]">
      <Sidebar />
      <div className="flex min-w-0 flex-col overflow-hidden">
        <SearchBar />
        {winget === null && view !== 'settings' && view !== 'uninstall' && (
          <Notice>
            <span>NEXUS needs Windows Package Manager (winget), which is missing on this PC.</span>
            <button className="font-semibold underline underline-offset-2" onClick={() => go('settings')}>
              See how to get it
            </button>
          </Notice>
        )}
        {error && (
          <Notice>
            <span className="select-text">{error}</span>
            <button className="ml-auto rounded p-1 hover:bg-raised" aria-label="Dismiss" onClick={dismissError}>
              <X size={16} />
            </button>
          </Notice>
        )}
        <main key={searching ? 'search' : view} className="min-h-0 flex-1 animate-rise overflow-y-auto px-8 pt-6 pb-10">
          {searching ? (
            <Catalog />
          ) : view === 'dashboard' ? (
            <Dashboard />
          ) : view === 'settings' ? (
            <SettingsPage />
          ) : view === 'queue' ? (
            <QueueView />
          ) : view === 'checkup' ? (
            <Checkup />
          ) : view === 'cleanup' ? (
            <Cleanup />
          ) : view === 'uninstall' ? (
            <Uninstall />
          ) : (
            <Catalog category={view === 'all' ? undefined : view} />
          )}
        </main>
        <InstallBar onInstall={() => setConfirming('install')} onUninstall={() => setConfirming('uninstall')} />
      </div>
      {confirming === 'install' && <ConfirmationDialog onClose={() => setConfirming(undefined)} />}
      {confirming === 'uninstall' && <UninstallDialog onClose={() => setConfirming(undefined)} />}
      {nexusUpdate && <UpdateDialog />}
      {openedList && <ListDialog list={openedList} />}
    </div>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="mx-8 mt-4 flex items-center gap-3 rounded-lg border border-line bg-card px-4 py-3">
      <CircleAlert size={18} className="shrink-0 text-warn" />
      {children}
    </div>
  )
}
