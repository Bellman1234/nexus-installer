import { useNexus } from '../hooks/useNexus.tsx'
import type { Program } from '../types/index.ts'
import { Checkbox } from './Checkbox.tsx'
import { ProgramIcon } from './Logos.tsx'

function formatSize(sizeKb: number): string {
  const megabytes = sizeKb / 1024
  return megabytes >= 1024 ? `${(megabytes / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(megabytes))} MB`
}

/** A program that can be ticked for uninstalling. */
export function ProgramRow({ program }: { program: Program }) {
  const { marked, toggleMarked } = useNexus()
  return (
    <li>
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
  )
}
