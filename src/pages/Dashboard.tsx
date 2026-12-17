import { ArrowRight, Gpu, Headphones, Keyboard, Mouse, Usb, type LucideIcon } from 'lucide-react'
import { Checkbox } from '../components/Checkbox.tsx'
import { AppLogo } from '../components/Logos.tsx'
import { categoryIcons } from '../components/Sidebar.tsx'
import { applicationById, applications, categories } from '../data/applications.ts'
import { useNexus } from '../hooks/useNexus.tsx'
import type { DeviceKind } from '../types/index.ts'

const featured = [
  'firefox', 'discord', 'steam', 'vscode', 'brave', 'telegram', 'git', 'epic', 'nodejs', 'everything', 'chrome', 'claude',
]

export function Dashboard() {
  const { selected, installed, winget, history, go } = useNexus()
  return (
    <div className="mx-auto max-w-6xl">
      <p className="text-dim">Welcome to NEXUS</p>

      <section className="relative mt-3 grid grid-cols-[1fr_auto] items-center gap-8 overflow-hidden rounded-2xl border border-line bg-card bg-[radial-gradient(90%_140%_at_100%_0%,var(--color-accent-soft),transparent_65%)] p-9 shadow-lift">
        <div>
          <h1 className="max-w-md font-display text-[34px] leading-[1.15] font-semibold tracking-tight text-balance">
            Your Windows setup, simplified.
          </h1>
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-dim">
            Tick the software you want and install it all in one go. Nothing is installed until you confirm it.
          </p>
          <button className="btn-primary mt-6 h-11 px-5 text-[15px]" onClick={() => go('all')}>
            Browse software <ArrowRight size={18} />
          </button>
        </div>
        <div aria-hidden className="grid grid-cols-4 gap-3">
          {featured.map((id) => (
            <AppLogo key={id} id={id} size={60} />
          ))}
        </div>
      </section>

      <dl className="panel mt-4 grid grid-cols-3 divide-x divide-line">
        <Stat label="Available" value={applications.length} />
        <Stat label="Selected" value={selected.size} />
        <Stat
          label="Already on this PC"
          value={installed ? Object.keys(installed).length : winget === null ? 'Unknown' : 'Checking…'}
        />
      </dl>

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)_minmax(220px,300px)] gap-6">
        <section>
          <h2 className="mb-3 text-base font-semibold">Categories</h2>
          <div className="grid gap-2">
            {categories.map(({ id, name, description }) => {
              const Icon = categoryIcons[id]
              const apps = applications.filter((app) => app.category === id)
              return (
                <button
                  key={id}
                  onClick={() => go(id)}
                  className="panel group flex items-center gap-4 px-4 py-3 text-left transition duration-150 hover:border-line-strong"
                >
                  <Icon size={20} className="shrink-0 text-accent" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{name}</span>
                    <span className="block truncate text-[13px] text-dim">{description}</span>
                  </span>
                  <span className="text-dim tabular-nums">{apps.length}</span>
                  <ArrowRight size={16} className="text-dim transition-transform duration-150 group-hover:translate-x-0.5" />
                </button>
              )
            })}
          </div>
        </section>
        <div className="grid content-start gap-8">
          <Devices />
          <section>
            <h2 className="mb-3 text-base font-semibold">Recently installed</h2>
            {history.length === 0 ? (
              <p className="panel p-4 leading-relaxed text-dim">Software you install with NEXUS will show up here.</p>
            ) : (
              <ul className="panel divide-y divide-line px-4">
                {history.slice(0, 5).map(({ id, at }) => (
                  <li key={id} className="flex items-center gap-3 py-2.5">
                    <AppLogo id={id} size={32} />
                    <span className="min-w-0 flex-1 truncate font-medium">{applicationById.get(id)?.name}</span>
                    <time className="text-xs text-dim">
                      {new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

const deviceIcons: Record<DeviceKind, LucideIcon> = {
  graphics: Gpu,
  mouse: Mouse,
  keyboard: Keyboard,
  headset: Headphones,
  other: Usb,
}

/** Applications for the hardware on this PC. Gone once they are all installed. */
function Devices() {
  const { devices, installed, selected, toggle } = useNexus()
  const missing = installed ? devices.filter(({ app }) => !installed[app]) : []
  if (missing.length === 0) return null
  return (
    <section>
      <h2 className="mb-3 text-base font-semibold">For your devices</h2>
      <ul className="panel divide-y divide-line px-4">
        {missing.map(({ app, name, kind }) => {
          const Icon = deviceIcons[kind]
          const label = applicationById.get(app)?.name ?? name
          return (
            <li key={app}>
              <label className="group flex items-center gap-4 py-2.5 has-focus-visible:outline-2 has-focus-visible:outline-accent">
                <Icon size={20} className="shrink-0 text-accent" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{label}</span>
                  <span className="block truncate text-xs text-dim">{name}</span>
                </span>
                <Checkbox label={label} checked={selected.has(app)} onChange={() => toggle(app)} />
              </label>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex flex-col-reverse px-6 py-4">
      <dt className="text-[13px] text-dim">{label}</dt>
      <dd className={`font-display font-semibold tabular-nums ${typeof value === 'number' ? 'text-2xl' : 'text-base leading-8 text-dim'}`}>
        {value}
      </dd>
    </div>
  )
}
