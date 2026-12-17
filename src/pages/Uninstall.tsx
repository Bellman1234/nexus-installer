import { LoaderCircle, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ProgramRow } from '../components/ProgramRow.tsx'
import { useNexus } from '../hooks/useNexus.tsx'

/** Programs on this PC. The search field at the top filters this list. */
export function Uninstall() {
  const { removable, loadPrograms, loadingPrograms, query } = useNexus()
  useEffect(() => void loadPrograms(), [loadPrograms])
  const [order, setOrder] = useState<'name' | 'size'>('name')
  const search = query.trim().toLowerCase()
  const shown = removable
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
            <ProgramRow key={program.id} program={program} />
          ))}
        </ul>
      )}
    </div>
  )
}
