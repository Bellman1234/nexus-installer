import { LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ProgramRow } from '../components/ProgramRow.tsx'
import { Group, Row, Toggle } from '../components/Rows.tsx'
import { useNexus } from '../hooks/useNexus.tsx'
import type { WindowsSetting } from '../types/index.ts'

/** Ads, suggestions and apps that came with Windows. */
export function Cleanup() {
  const { attempt, removable, loadPrograms, loadingPrograms } = useNexus()
  const [windows, setWindows] = useState<WindowsSetting[]>()
  useEffect(() => void attempt(async () => setWindows(await window.nexus.listWindowsSettings())), [attempt])
  useEffect(() => void loadPrograms(), [loadPrograms])

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="font-display text-2xl font-semibold">Windows Cleanup</h1>
      <p className="mt-1 text-dim">Turn off what Windows promotes, and remove apps you never asked for.</p>

      {windows && (
        <Group title="Ads and suggestions">
          {windows.map(({ id, name, description, on }) => (
            <Row key={id} title={name} detail={description}>
              <Toggle
                label={name}
                checked={on}
                onChange={(next) => attempt(async () => setWindows(await window.nexus.setWindowsSetting(id, next)))}
              />
            </Row>
          ))}
        </Group>
      )}

      <section className="mt-6">
        <h2 className="font-semibold">Apps that came with Windows</h2>
        <p className="mt-0.5 mb-2 text-[13px] text-dim">You can install them again from the Microsoft Store.</p>
        {removable?.length ? (
          <ul className="panel divide-y divide-line overflow-hidden">
            {removable.map((program) => (
              <ProgramRow key={program.id} program={program} />
            ))}
          </ul>
        ) : (
          <p role="status" className="panel flex items-center justify-center gap-2 p-6 text-dim">
            {loadingPrograms && <LoaderCircle size={16} className="animate-spin" />}
            {loadingPrograms ? 'Looking for apps' : removable ? 'There is nothing to remove.' : 'The list could not be loaded.'}
          </p>
        )}
      </section>
    </div>
  )
}
