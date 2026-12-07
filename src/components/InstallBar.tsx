import { Download, LoaderCircle, Trash2 } from 'lucide-react'
import { applications } from '../data/applications.ts'
import { useNexus } from '../hooks/useNexus.tsx'
import { AppLogo } from './Logos.tsx'

/** Always visible at the bottom of the window. */
export function InstallBar({ onInstall, onUninstall }: { onInstall: () => void; onUninstall: () => void }) {
  const { selected, clearSelection, programs, marked, clearMarked, queue, view, go, winget, starting } = useNexus()
  const ids = applications.filter((app) => selected.has(app.id)).map((app) => app.id)

  if (queue.running) {
    const finished = queue.items.filter((item) => ['success', 'failed', 'skipped'].includes(item.status)).length
    const current = queue.items.find((item) => ['downloading', 'installing', 'uninstalling'].includes(item.status))
    return (
      <Bar>
        <LoaderCircle size={18} className="animate-spin text-accent" />
        <span className="font-medium">
          {queue.kind === 'install' ? 'Installing' : 'Uninstalling'} {current?.name}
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

  if (view === 'uninstall') {
    return (
      <Bar>
        <Count amount={marked.size} noun="program" total={programs?.length} onClear={clearMarked} />
        <button className="btn-primary ml-auto" disabled={marked.size === 0 || starting} onClick={onUninstall}>
          <Trash2 size={16} /> Uninstall Selected
        </button>
      </Bar>
    )
  }

  return (
    <Bar>
      {ids.length > 0 && (
        <span className="flex gap-1">
          {ids.slice(0, 6).map((id) => (
            <AppLogo key={id} id={id} size={30} />
          ))}
        </span>
      )}
      <Count amount={ids.length} noun="application" total={applications.length} onClear={clearSelection} />
      <button className="btn-primary ml-auto" disabled={ids.length === 0 || !winget || starting} onClick={onInstall}>
        <Download size={16} /> Install Selected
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
