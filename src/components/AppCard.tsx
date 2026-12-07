import { ArrowUpCircle, CircleCheck, Users } from 'lucide-react'
import { planFor } from '../data/applications.ts'
import { useNexus } from '../hooks/useNexus.tsx'
import type { Application } from '../types/index.ts'
import { Checkbox } from './Checkbox.tsx'
import { AppLogo } from './Logos.tsx'

export function AppCard({ app }: { app: Application }) {
  const { selected, toggle, installed } = useNexus()
  const checked = selected.has(app.id)
  const updatesItself = checked && planFor(app, installed?.[app.id]) === 'none'

  return (
    <label
      className={`group flex min-h-[132px] flex-col rounded-xl border p-4 shadow-lift transition duration-150 hover:-translate-y-0.5 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${
        checked ? 'border-accent bg-[linear-gradient(var(--color-accent-soft),var(--color-accent-soft))] bg-card' : 'border-line bg-card hover:border-line-strong'
      }`}
    >
      <span className="flex items-start gap-3">
        <AppLogo id={app.id} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{app.name}</span>
          <span className="block text-[13px] leading-snug text-dim">{app.description}</span>
        </span>
        <Checkbox label={app.name} describedBy={`${app.id}-status`} checked={checked} onChange={() => toggle(app.id)} />
      </span>
      {app.communityBuild && (
        <span className="mt-3 flex items-center gap-1.5 rounded-md bg-raised px-2 py-1 text-xs text-warn">
          <Users size={13} className="shrink-0" />
          <span>
            <strong className="font-semibold">Community Build.</strong> {app.communityBuild}
          </span>
        </span>
      )}
      <span id={`${app.id}-status`} className="mt-auto flex items-center justify-between gap-2 pt-3 text-xs">
        <InstallStatus id={app.id} />
        <span className="truncate text-dim">{updatesItself ? 'Updates itself' : app.publisher}</span>
      </span>
    </label>
  )
}

function InstallStatus({ id }: { id: string }) {
  const { installed, updates, winget } = useNexus()
  if (!installed) return <span className="text-dim">{winget === null ? 'Status unknown' : 'Checking…'}</span>
  const found = installed[id]
  if (!found) return <span className="text-dim">Not installed</span>
  if (updates?.[id]) {
    return (
      <span className="flex items-center gap-1.5 font-medium text-accent">
        <ArrowUpCircle size={14} /> Update to {updates[id]}
      </span>
    )
  }
  return (
    <span className="flex min-w-0 items-center gap-1.5 font-medium text-good">
      <CircleCheck size={14} className="shrink-0" />
      <span className="truncate">Installed {found.version && <span className="font-normal">{found.version}</span>}</span>
    </span>
  )
}
