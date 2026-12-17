import { Bug, CircleCheck, CircleMinus, CircleX, Clock, LoaderCircle, RotateCcw, ScrollText, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Checkbox } from '../components/Checkbox.tsx'
import { Dialog } from '../components/Dialog.tsx'
import { AppLogo, ProgramIcon } from '../components/Logos.tsx'
import { ProgressBar } from '../components/ProgressBar.tsx'
import { ReportDialog } from '../components/ReportDialog.tsx'
import { useNexus } from '../hooks/useNexus.tsx'
import type { ItemStatus, QueueItem } from '../types/index.ts'

/** The queue while it runs, and its result afterwards. */
export function QueueView() {
  const { queue, go, install, uninstall, attempt, starting } = useNexus()
  const installing = queue.kind === 'install'
  const [showLogs, setShowLogs] = useState(false)
  const [reporting, setReporting] = useState(false)
  const count = (status: ItemStatus) => queue.items.filter((item) => item.status === status).length
  const success = count('success')
  const failed = count('failed')
  const skipped = count('skipped')
  const finished = success + failed + skipped
  const updates = queue.items.filter((item) => item.updating)
  const updated = updates.filter((item) => item.status === 'success').length
  const onlyUpdates = updates.length === queue.items.length
  const done = !installing ? 'uninstalled' : onlyUpdates ? 'updated' : 'installed'
  const result =
    updates.length > 0 && !onlyUpdates ? `${success - updated} installed, ${updated} updated` : `${success} ${done}`

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex items-end justify-between gap-6">
        <div role="status">
          <h1 className="font-display text-2xl font-semibold">
            {queue.running
              ? !installing
                ? 'Uninstalling selected programs'
                : `${onlyUpdates ? 'Updating' : 'Installing'} selected applications`
              : success === 0 && failed > 0
                ? `Nothing was ${done}`
                : `${!installing ? 'Uninstall' : onlyUpdates ? 'Update' : 'Installation'} completed!`}
          </h1>
          <p className="mt-1 text-dim tabular-nums">
            {queue.running
              ? `${finished} of ${queue.items.length} done${failed ? `, ${failed} failed` : ''}`
              : `${result}, ${failed} failed, ${skipped} skipped`}
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn" aria-expanded={showLogs} onClick={() => setShowLogs(!showLogs)}>
            <ScrollText size={16} /> {showLogs ? 'Hide Logs' : 'View Logs'}
          </button>
          {queue.running && !installing && (
            <button className="btn" onClick={() => attempt(() => window.nexus.skipCurrent())}>
              Skip this one
            </button>
          )}
          {queue.running ? (
            <button className="btn" disabled={queue.stopping} onClick={() => attempt(() => window.nexus.stopQueue())}>
              {queue.stopping ? 'Stopping after this one' : 'Stop after this one'}
            </button>
          ) : (
            <>
              {failed > 0 && (
                <button className="btn" onClick={() => setReporting(true)}>
                  <Bug size={16} /> Report a Problem
                </button>
              )}
              {failed > 0 && (
                <button
                  className="btn"
                  disabled={starting}
                  onClick={() => (installing ? install : uninstall)(queue.items.filter((item) => item.status === 'failed').map((item) => item.id))}
                >
                  {starting ? <LoaderCircle size={16} className="animate-spin" /> : <RotateCcw size={16} />} Retry Failed
                </button>
              )}
              <button className="btn-primary" onClick={() => go('dashboard')}>
                Return to Dashboard
              </button>
            </>
          )}
        </div>
      </div>

      {queue.running && (
        <div className="mt-5">
          <ProgressBar percent={Math.round((finished / queue.items.length) * 100)} label="Everything in the queue" />
        </div>
      )}
      {showLogs && <Logs />}
      <ul className="panel mt-5 divide-y divide-line px-5">
        {queue.items.map((item) => (
          <Row key={item.id} item={item} />
        ))}
      </ul>
      {!queue.running && !installing && success > 0 && <Leftovers />}
      {reporting && <ReportDialog onClose={() => setReporting(false)} />}
    </div>
  )
}

const states: Record<ItemStatus, { label: string; icon: typeof Clock; tone: string }> = {
  waiting: { label: 'Waiting', icon: Clock, tone: 'text-dim' },
  downloading: { label: 'Downloading', icon: LoaderCircle, tone: 'text-accent' },
  installing: { label: 'Installing', icon: LoaderCircle, tone: 'text-accent' },
  uninstalling: { label: 'Uninstalling', icon: LoaderCircle, tone: 'text-accent' },
  success: { label: 'Installed', icon: CircleCheck, tone: 'text-good' },
  failed: { label: 'Failed', icon: CircleX, tone: 'text-bad' },
  skipped: { label: 'Skipped', icon: CircleMinus, tone: 'text-dim' },
}
const updateLabels: Partial<Record<ItemStatus, string>> = { installing: 'Updating', success: 'Updated' }
const uninstallLabels: Partial<Record<ItemStatus, string>> = { success: 'Uninstalled' }

function Row({ item }: { item: QueueItem }) {
  const { queue, programIcon } = useNexus()
  const { label, icon: Icon, tone } = states[item.status]
  const active = item.status === 'downloading' || item.status === 'installing' || item.status === 'uninstalling'
  return (
    <li className="flex items-center gap-4 py-3.5">
      {queue.kind === 'install' ? <AppLogo id={item.id} size={40} /> : <ProgramIcon icon={programIcon(item.id)} size={40} />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-4">
          <span className="truncate font-semibold">{item.name}</span>
          <span className={`flex shrink-0 items-center gap-1.5 text-[13px] font-medium tabular-nums ${tone}`}>
            <Icon size={15} className={active ? 'animate-spin' : ''} />
            {(item.updating ? updateLabels : queue.kind === 'uninstall' ? uninstallLabels : {})[item.status] ?? label}
            {item.percent !== null && ` ${item.percent}%`}
          </span>
        </div>
        {active && (
          <div className="mt-2">
            <ProgressBar percent={item.percent} label={item.name} />
          </div>
        )}
        {item.message && <p className="mt-0.5 text-[13px] text-dim select-text">{item.message}</p>}
        {item.broken && !queue.running && <RemoveFromList item={item} />}
      </div>
    </li>
  )
}

/** For a Broken program. Nothing changes until the person confirms. */
function RemoveFromList({ item }: { item: QueueItem }) {
  const { removeFromList, starting } = useNexus()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <button className="btn mt-2" disabled={starting} onClick={() => setAsking(true)}>
        <Trash2 size={16} /> Remove from list
      </button>
      {asking && (
        <Dialog
          title={`Remove ${item.name} from the list?`}
          detail="Its uninstaller is gone, so NEXUS can only take it off Windows' list of programs. A copy is saved in the log folder first, and opening that copy puts it back. Afterwards, NEXUS looks for files it left behind."
          locked={busy}
          onClose={() => setAsking(false)}
          actions={(close) => (
            <div className="flex justify-end gap-2">
              <button className="btn" data-autofocus disabled={busy} onClick={close}>
                Go back
              </button>
              <button
                className="btn-primary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  await removeFromList(item.id)
                  setBusy(false)
                  close()
                }}
              >
                {busy && <LoaderCircle size={16} className="animate-spin" />}
                Remove from list
              </button>
            </div>
          )}
        />
      )}
    </>
  )
}

/** Files that uninstalled programs left behind. Nothing is ticked until the person ticks it. */
function Leftovers() {
  const { queue, attempt, starting } = useNexus()
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [failed, setFailed] = useState<string[]>([])
  const [moved, setMoved] = useState(0)
  const [busy, setBusy] = useState(false)
  const groups = queue.items.filter((item) => item.leftovers?.length)
  const all = groups.flatMap((item) => item.leftovers!)
  const chosen = all.filter((file) => ticked.has(file))

  const move = () =>
    attempt(async () => {
      setBusy(true)
      try {
        const problems = await window.nexus.removeLeftovers(chosen)
        setFailed(problems)
        setMoved((total) => total + chosen.length - problems.length)
        setTicked(new Set())
      } finally {
        setBusy(false)
      }
    })

  return (
    <section aria-label="Leftover files" className="mt-8">
      <h2 className="text-base font-semibold">Leftover files</h2>
      <p role="status" className="mt-1 text-dim">
        {moved > 0 && `${moved} moved to the Recycle Bin. `}
        {all.length > 0
          ? 'These look like they belong to what you uninstalled. They can hold saved settings and data, so tick only what you no longer need.'
          : moved === 0 && 'Nothing was left behind in the usual places.'}
      </p>
      {all.length > 0 && (
        <div className="panel mt-3 overflow-hidden">
          {groups.map((item) => (
            <div key={item.id} className="border-b border-line px-5 py-3">
              <h3 className="mb-1 font-medium">{item.name}</h3>
              {item.leftovers!.map((file) => (
                <label key={file} className="group flex items-center gap-3 rounded-md py-1.5 has-focus-visible:outline-2 has-focus-visible:outline-accent">
                  <Checkbox
                    label={file}
                    checked={ticked.has(file)}
                    onChange={() => setTicked(new Set(ticked.has(file) ? chosen.filter((other) => other !== file) : [...chosen, file]))}
                  />
                  <span className="min-w-0 text-[13px] break-all text-dim group-hover:text-ink">
                    {file}
                    {failed.includes(file) && (
                      <span className="block text-bad">Could not be moved. It may be in use or need administrator permission.</span>
                    )}
                  </span>
                </label>
              ))}
            </div>
          ))}
          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <button
              className="text-dim underline-offset-2 hover:text-ink hover:underline"
              onClick={() => setTicked(new Set(chosen.length === all.length ? [] : all))}
            >
              {chosen.length === all.length ? 'Select none' : 'Select all'}
            </button>
            <button className="btn" disabled={chosen.length === 0 || busy || starting} onClick={move}>
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Trash2 size={16} />}
              Move {chosen.length || ''} to Recycle Bin
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function Logs() {
  const { logs, attempt } = useNexus()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Braces matter: scrollTo returns a promise here, and React would try to call it as a cleanup function.
    box.current?.scrollTo(0, box.current.scrollHeight)
  }, [logs])
  return (
    <section aria-label="Log" className="panel mt-5 overflow-hidden">
      <div
        ref={box}
        tabIndex={0}
        className="h-56 overflow-y-auto px-4 py-3 font-mono text-xs leading-relaxed break-words select-text"
      >
        {logs.length === 0 && <p className="text-dim">No log lines yet.</p>}
        {logs.map((entry, index) => (
          <p key={index}>
            <span className="mr-3 text-dim">{new Date(entry.at).toLocaleTimeString()}</span>
            {entry.text}
          </p>
        ))}
      </div>
      <div className="flex justify-end border-t border-line px-4 py-2">
        <button className="text-[13px] text-accent hover:underline" onClick={() => attempt(() => window.nexus.openLogDir())}>
          Open log folder
        </button>
      </div>
    </section>
  )
}
