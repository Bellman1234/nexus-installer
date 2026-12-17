import { ArrowUpCircle, Download, LoaderCircle, Trash2 } from 'lucide-react'
import { applications, planFor } from '../data/applications.ts'
import { useNexus } from '../hooks/useNexus.tsx'
import { AppLogo } from './Logos.tsx'

/** Always visible at the bottom of the window. */
export function InstallBar({ onInstall, onUninstall }: { onInstall: () => void; onUninstall: () => void }) {
  const { selected, clearSelection, removable, marked, clearMarked, queue, view, go, winget, installed, starting } = useNexus()

  if (queue.running) {
    const finished = queue.items.filter((item) => ['success', 'failed', 'skipped'].includes(item.status)).length
    const current = queue.items.find((item) => ['downloading', 'installing', 'uninstalling'].includes(item.status))
    return (
      <Bar>
        <LoaderCircle size={18} className="animate-spin text-accent" />
        <span className="font-medium">
          {queue.kind === 'uninstall' ? 'Uninstalling' : current?.updating ? 'Updating' : 'Installing'} {current?.name}
        </span>
        <span className="text-dim tabular-nums">
          {finished} of {queue.items.length} done
        </span>
        {view !== 'queue' && (
          <button className="btn ml-auto" onClick={() => go('queue')}>
            View progress
          </button>
        )}
      </Bar>
    )
  }

  if (view === 'uninstall' || view === 'cleanup') {
    const amount = removable?.filter((program) => marked.has(program.id)).length ?? 0
    return (
      <Bar>
        <Count amount={amount} noun={view === 'cleanup' ? 'app' : 'program'} total={removable?.length} onClear={clearMarked} />
        <button className="btn-primary ml-auto" disabled={amount === 0 || starting} onClick={onUninstall}>
          <Trash2 size={16} /> Uninstall Selected
        </button>
      </Bar>
    )
  }

  const apps = applications.filter((app) => selected.has(app.id))
  const plans = new Set(apps.map((app) => planFor(app, installed?.[app.id])))
  const installs = plans.has('install') || apps.length === 0
  const updates = plans.has('update')
  return (
    <Bar>
      {apps.length > 0 && (
        <span className="flex gap-1">
          {apps.slice(0, 6).map(({ id }) => (
            <AppLogo key={id} id={id} size={30} />
          ))}
        </span>
      )}
      <Count amount={apps.length} noun="application" total={applications.length} onClear={clearSelection} />
      {!installs && !updates && (
        <span className="text-dim">Already installed. {apps.length === 1 ? 'It updates itself.' : 'They update themselves.'}</span>
      )}
      {/* Until NEXUS knows what is installed, it cannot say what the button would do. */}
      <button
        className="btn-primary ml-auto"
        disabled={apps.length === 0 || (!installs && !updates) || !winget || !installed || starting}
        onClick={onInstall}
      >
        {installs ? <Download size={16} /> : <ArrowUpCircle size={16} />}
        {!installs ? 'Update Selected' : updates ? 'Install and Update' : 'Install Selected'}
      </button>
    </Bar>
  )
}

function Count(props: { amount: number; noun: string; total?: number; onClear: () => void }) {
  return (
    <>
      <span role="status">
        <span className="font-semibold">
          {props.amount || 'No'} {props.noun}
          {props.amount !== 1 && 's'} selected
        </span>
        {props.total !== undefined && <span className="ml-2 text-dim">of {props.total}</span>}
      </span>
      {props.amount > 0 && (
        <button className="text-dim underline-offset-2 hover:text-ink hover:underline" onClick={props.onClear}>
          Clear
        </button>
      )}
    </>
  )
}

function Bar({ children }: { children: React.ReactNode }) {
  return (
    <footer className="flex h-16 shrink-0 items-center gap-4 border-t border-line bg-side px-8">{children}</footer>
  )
}
