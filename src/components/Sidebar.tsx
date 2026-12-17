import {
  Activity, BrushCleaning, CodeXml, Gamepad2, Globe, LayoutDashboard, LayoutGrid, MessagesSquare, MonitorCog, Mouse, Music,
  Settings, ShieldCheck, Trash2, Wrench,
  type LucideIcon,
} from 'lucide-react'
import { applications, categories } from '../data/applications.ts'
import { useNexus, type View } from '../hooks/useNexus.tsx'
import type { CategoryId } from '../types/index.ts'
import { NexusMark } from './Logos.tsx'

export const categoryIcons: Record<CategoryId, LucideIcon> = {
  browsers: Globe,
  communications: MessagesSquare,
  development: CodeXml,
  devices: Mouse,
  games: Gamepad2,
  music: Music,
  security: ShieldCheck,
  system: MonitorCog,
  utilities: Wrench,
}

export function Sidebar() {
  const { selected, marked, programs = [] } = useNexus()
  const ticked = programs.filter((program) => marked.has(program.id))
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5 border-r border-line bg-side px-3 pb-4">
      <div className="drag -mx-3 mb-3 flex h-[52px] shrink-0 items-center gap-2.5 px-5">
        <NexusMark size={26} />
        <span className="font-display text-[15px] font-semibold tracking-wide">NEXUS</span>
      </div>
      <NavItem view="dashboard" icon={LayoutDashboard} label="Dashboard" />
      <NavItem view="all" icon={LayoutGrid} label="All software" />
      <hr className="mx-3 my-2 border-line" />
      {categories.map(({ id, name }) => (
        <NavItem
          key={id}
          view={id}
          icon={categoryIcons[id]}
          label={name}
          count={applications.filter((app) => app.category === id && selected.has(app.id)).length}
        />
      ))}
      <div className="mt-auto flex flex-col gap-0.5">
        <NavItem view="checkup" icon={Activity} label="Checkup" />
        <NavItem view="cleanup" icon={BrushCleaning} label="Windows Cleanup" count={ticked.filter((program) => program.preinstalled).length} />
        <NavItem view="uninstall" icon={Trash2} label="Uninstall" count={ticked.filter((program) => !program.preinstalled).length} />
        <NavItem view="settings" icon={Settings} label="Settings" />
      </div>
    </nav>
  )
}

function NavItem({ view, icon: Icon, label, count = 0 }: { view: View; icon: LucideIcon; label: string; count?: number }) {
  const { view: current, query, go } = useNexus()
  const active = current === view && (view === 'uninstall' || query.trim() === '')
  return (
    <button
      onClick={() => go(view)}
      aria-current={active ? 'page' : undefined}
      className={`relative flex h-9 shrink-0 items-center [@media(max-height:680px)]:h-[30px] gap-2.5 rounded-lg px-3 text-left whitespace-nowrap transition-colors duration-150 ${
        active ? 'bg-accent-soft font-semibold text-ink' : 'text-dim hover:bg-raised hover:text-ink'
      }`}
    >
      {active && <span className="absolute inset-y-2.5 left-0 w-[3px] rounded-full bg-accent" />}
      <Icon size={17} className={`shrink-0 ${active ? 'text-accent' : ''}`} />
      {label}
      {count > 0 && (
        <span
          aria-label={`${count} selected`}
          className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs font-semibold text-on-accent tabular-nums"
        >
          {count}
        </span>
      )}
    </button>
  )
}
