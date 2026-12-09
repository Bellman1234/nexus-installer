import { LoaderCircle, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Checkbox } from '../components/Checkbox.tsx'
import { ProgramIcon } from '../components/Logos.tsx'
import { useNexus } from '../hooks/useNexus.tsx'

function formatSize(sizeKb: number): string {
  const megabytes = sizeKb / 1024
  return megabytes >= 1024 ? `${(megabytes / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(megabytes))} MB`
}

/** Programs on this PC. The search field at the top filters this list. */
export function Uninstall() {
  const { programs, loadPrograms, loadingPrograms, marked, toggleMarked, query } = useNexus()
  useEffect(() => void loadPrograms(), [loadPrograms])
  const [order, setOrder] = useState<'name' | 'size'>('name')
  const search = query.trim().toLowerCase()
  const shown = programs
    ?.filter(({ name, publisher }) => `${name}\n${publisher}`.toLowerCase().includes(search))
    // The list comes sorted by name, which sort() keeps among programs of the same size.
    .sort((a, b) => (order === 'size' ? (b.sizeKb ?? -1) - (a.sizeKb ?? -1) : 0))

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex items-end justify-between gap-6">
        <div>
          <h1 className="font-display text-2xl font-semibold">Uninstall</h1>
          <p className="mt-1 text-dim">
            Programs on this PC. Drivers and everything from Microsoft are left out, so Windows keeps working.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <div role="group" aria-label="Sort by" className="flex rounded-lg border border-line bg-raised p-0.5">
            {([['name', 'Name'], ['size', 'Size']] as const).map(([value, label]) => (
              <button
                key={value}
                aria-pressed={order === value}
                onClick={() => setOrder(value)}
                className={`flex h-8 items-center rounded-md px-3 transition-colors ${
                  order === value ? 'bg-card font-semibold shadow-lift' : 'text-dim hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button className="btn" disabled={loadingPrograms} onClick={loadPrograms}>
            <RefreshCw size={16} className={loadingPrograms ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {!shown ? (
        <p role="status" className="panel mt-6 flex items-center justify-center gap-2 p-10 text-dim">
          {loadingPrograms ? <LoaderCircle size={16} className="animate-spin" /> : null}
          {loadingPrograms ? 'Looking for programs' : 'The list could not be loaded.'}
        </p>
      ) : shown.length === 0 ? (
        <p className="panel mt-6 p-10 text-center text-dim">
          {search ? `No program matches "${query.trim()}".` : 'There is nothing to uninstall.'}
        </p>
      ) : (
        <ul className="panel mt-6 divide-y divide-line overflow-hidden">
          {shown.map((program) => (
            <li key={program.id}>
              <label
                className={`group flex items-center gap-4 px-5 py-3 transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-accent ${
                  marked.has(program.id) ? 'bg-accent-soft' : 'hover:bg-raised'
                }`}
              >
                <Checkbox label={program.name} checked={marked.has(program.id)} onChange={() => toggleMarked(program.id)} />
                <ProgramIcon icon={program.icon} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{program.name}</span>
                  <span className="block truncate text-[13px] text-dim">
                    {[program.publisher, program.version].filter(Boolean).join(', ')}
                  </span>
                </span>
                {program.sizeKb && <span className="text-[13px] text-dim tabular-nums">{formatSize(program.sizeKb)}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
