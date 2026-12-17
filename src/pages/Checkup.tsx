import { Cable, CircleAlert, CircleCheck, Gpu, LoaderCircle, MemoryStick, Monitor, RefreshCw, Thermometer, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { useNexus } from '../hooks/useNexus.tsx'
import type { CheckResult } from '../types/index.ts'

const subjects: Record<CheckResult['id'], { name: string; icon: LucideIcon }> = {
  displays: { name: 'Displays', icon: Monitor },
  cable: { name: 'Display cable', icon: Cable },
  memory: { name: 'Memory', icon: MemoryStick },
  driver: { name: 'Graphics driver', icon: Gpu },
  temperature: { name: 'Graphics temperature', icon: Thermometer },
}

/** What can slow games down on this PC. Nothing here changes anything. */
export function Checkup() {
  const { checkup, checking, runCheckup, devices, installed, go, attempt } = useNexus()
  useEffect(() => void runCheckup(), [runCheckup])

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex items-end justify-between gap-6">
        <div>
          <h1 className="font-display text-2xl font-semibold">Checkup</h1>
          <p className="mt-1 text-dim">What can slow games down on this PC. NEXUS only looks, and changes nothing.</p>
        </div>
        <button className="btn" disabled={checking} onClick={runCheckup}>
          <RefreshCw size={16} className={checking ? 'animate-spin' : ''} /> Check again
        </button>
      </div>

      {!checkup ? (
        <p role="status" className="panel mt-6 flex items-center justify-center gap-2 p-10 text-dim">
          {checking && <LoaderCircle size={16} className="animate-spin" />}
          {checking ? 'Looking at your PC' : 'The checkup could not be finished.'}
        </p>
      ) : (
        <ul className="panel mt-6 divide-y divide-line px-5">
          {checkup.map(({ id, good, result, detail }) => {
            const { name, icon: Icon } = subjects[id]
            const Mark = good ? CircleCheck : CircleAlert
            return (
              <li key={id} className="flex min-h-[70px] items-center gap-4 py-3">
                <Icon size={20} className="shrink-0 text-accent" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{name}</span>
                  <span className="block text-[13px] text-dim">{detail}</span>
                </span>
                {!good && id === 'displays' && (
                  <button className="btn" onClick={() => attempt(() => window.nexus.openLink('display-settings'))}>
                    Open display settings
                  </button>
                )}
                {!good && id === 'driver' && installed && !installed.nvidia && devices.some(({ app }) => app === 'nvidia') && (
                  <button className="btn" onClick={() => go('devices')}>
                    See Device Apps
                  </button>
                )}
                <span className={`flex items-center gap-1.5 text-[13px] font-medium ${good ? 'text-good' : 'text-warn'}`}>
                  <Mark size={15} /> {result}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
