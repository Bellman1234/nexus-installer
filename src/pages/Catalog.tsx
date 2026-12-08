import { useState } from 'react'
import { AppCard } from '../components/AppCard.tsx'
import { applications, categories } from '../data/applications.ts'
import { useNexus } from '../hooks/useNexus.tsx'
import type { Application, CategoryId } from '../types/index.ts'

const filters = ['All', 'Installed', 'Not installed', 'Selected'] as const

/** One category, or every category when none is given. Searching always covers every category. */
export function Catalog({ category }: { category?: CategoryId }) {
  const { query, installed, selected, openedList } = useNexus()
  // Opening a software list leads here, to look through what it selected.
  const [filter, setFilter] = useState<(typeof filters)[number]>(openedList ? 'Selected' : 'All')
  const search = query.trim().toLowerCase()

  const passes = (app: Application, name: (typeof filters)[number]) =>
    name === 'All' ||
    (name === 'Selected' && selected.has(app.id)) ||
    (name === 'Installed' && !!installed?.[app.id]) ||
    (name === 'Not installed' && !!installed && !installed[app.id])
  const scope = applications.filter(
    (app) => (!category || app.category === category) && app.name.toLowerCase().includes(search),
  )
  const shown = scope.filter((app) => passes(app, filter))
  const current = categories.find(({ id }) => id === category)

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-display text-2xl font-semibold">
        {search ? `Results for "${query.trim()}"` : (current?.name ?? 'All software')}
      </h1>
      <p className="mt-1 text-dim">{search ? 'From every category.' : (current?.description ?? 'Everything in the NEXUS catalog.')}</p>

      <div role="group" aria-label="Filter" className="mt-5 flex gap-1.5">
        {filters.map((name) => (
          <button
            key={name}
            aria-pressed={filter === name}
            onClick={() => setFilter(name)}
            className={`h-8 rounded-full border px-3.5 text-[13px] transition-colors duration-150 ${
              filter === name
                ? 'border-accent bg-accent-soft font-semibold text-ink'
                : 'border-line text-dim hover:border-line-strong hover:text-ink'
            }`}
          >
            {name} <span className="ml-1 font-normal text-dim tabular-nums">{scope.filter((app) => passes(app, name)).length}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 && (
        <p className="panel mt-6 p-10 text-center text-dim">
          {search && scope.length === 0 ? `No software matches "${query.trim()}".` : 'Nothing here with this filter.'}
        </p>
      )}
      {categories.map(({ id, name }) => {
        const apps = shown.filter((app) => app.category === id)
        if (apps.length === 0) return null
        return (
          <section key={id} aria-label={name} className="mt-6">
            {!category && <h2 className="mb-3 font-semibold">{name}</h2>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
              {apps.map((app) => (
                <AppCard key={app.id} app={app} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}
