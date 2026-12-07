import { Package } from 'lucide-react'
import markUrl from '../assets/nexus.svg'

const files = import.meta.glob<string>('../assets/logos/*', { eager: true, query: '?url', import: 'default' })
const logos = new Map(Object.entries(files).map(([file, url]) => [/([^/]+)\.\w+$/.exec(file)![1], url]))

/** An image, or a neutral icon when there is none. Decorative: the name is always beside it. */
export function ProgramIcon({ icon, size }: { icon: string | null; size: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-[26%] bg-raised" style={{ width: size, height: size }}>
      {icon ? (
        <img src={icon} alt="" draggable={false} className="size-[66%] object-contain" />
      ) : (
        <Package size={size / 2} className="text-dim" />
      )}
    </span>
  )
}

/** A catalog application's logo. */
export function AppLogo({ id, size = 44 }: { id: string; size?: number }) {
  return <ProgramIcon icon={logos.get(id) ?? null} size={size} />
}

export function NexusMark({ size = 24 }: { size?: number }) {
  return <img src={markUrl} alt="" width={size} height={size} draggable={false} />
}
