import { CircleCheck, LoaderCircle, Moon, Sun } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { AppLogo, NexusMark } from '../components/Logos.tsx'
import { applicationById } from '../data/applications.ts'
import { useNexus } from '../hooks/useNexus.tsx'

export function SettingsPage() {
  const nexus = useNexus()
  const { settings, saveSettings, winget, updates, installed, queue, attempt } = nexus
  const updateIds = Object.keys(updates ?? {})
  const [isNewest, setIsNewest] = useState(false)
  const [saved, setSaved] = useState<{ applications: number; others: number } | null>(null)

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="font-display text-2xl font-semibold">Settings</h1>

      <Group title="General">
        <Row title="Theme">
          <div role="group" aria-label="Theme" className="flex rounded-lg border border-line bg-raised p-0.5">
            {([['dark', 'Dark', Moon], ['light', 'Light', Sun]] as const).map(([theme, label, Icon]) => (
              <button
                key={theme}
                aria-pressed={settings.theme === theme}
                onClick={() => saveSettings({ theme })}
                className={`flex h-8 items-center gap-2 rounded-md px-3 transition-colors ${
                  settings.theme === theme ? 'bg-card font-semibold shadow-lift' : 'text-dim hover:text-ink'
                }`}
              >
                <Icon size={15} /> {label}
              </button>
            ))}
          </div>
        </Row>
        <Row
          title="Start with Windows"
          detail={
            nexus.canStartWithWindows
              ? 'Open NEXUS when you sign in. If you move the NEXUS file, turn this on again.'
              : 'Not available in this development copy.'
          }
        >
          <Toggle
            label="Start with Windows"
            checked={settings.startWithWindows}
            disabled={!nexus.canStartWithWindows}
            onChange={(startWithWindows) => saveSettings({ startWithWindows })}
          />
        </Row>
      </Group>

      <Group title="Installation">
        <Row title="Log folder" detail={<span className="break-all select-text">{settings.logDir}</span>}>
          <button className="btn" onClick={() => attempt(() => window.nexus.openLogDir())}>
            Open
          </button>
          <button className="btn" onClick={nexus.chooseLogDir}>
            Change
          </button>
        </Row>
      </Group>

      <Group title="Software list">
        <Row
          title="Take your software to another PC"
          detail={
            <span role="status">
              {saved
                ? `Saved ${saved.applications} NEXUS ${saved.applications === 1 ? 'application' : 'applications'} and the names of ${saved.others} other ${saved.others === 1 ? 'program' : 'programs'}.`
                : 'Save a list of what is on this PC. Open it on another PC, or after reinstalling Windows, to select the same software.'}
            </span>
          }
        >
          <BusyButton
            label="Save list"
            busyLabel="Saving"
            disabled={!winget || queue.running}
            action={() => attempt(async () => setSaved(await window.nexus.saveList()))}
          />
          <BusyButton label="Open list" busyLabel="Opening" disabled={!winget || queue.running} action={nexus.openList} />
        </Row>
      </Group>

      <Group title="Application updates">
        <Row
          title="Check for application updates"
          detail={
            !updates
              ? 'Looks for newer versions of the NEXUS software on this PC.'
              : updateIds.length === 0
                ? 'Everything is up to date.'
                : `${updateIds.length} ${updateIds.length === 1 ? 'update is' : 'updates are'} available.`
          }
        >
          <BusyButton label="Check for updates" busyLabel="Checking" disabled={!winget || queue.running} action={nexus.checkUpdates} />
        </Row>
        {updateIds.length > 0 && (
          <div className="py-4">
            <ul className="grid gap-2">
              {updateIds.map((id) => (
                <li key={id} className="flex items-center gap-3">
                  <AppLogo id={id} size={30} />
                  <span className="flex-1 font-medium">{applicationById.get(id)?.name}</span>
                  <span className="text-[13px] text-dim tabular-nums">
                    {installed?.[id]?.version} → <span className="text-ink">{updates![id]}</span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex items-center justify-between gap-4">
              <p className="text-[13px] text-dim">Selecting them does not start anything. You confirm first.</p>
              <button className="btn" onClick={() => nexus.select(updateIds)}>
                Select these
              </button>
            </div>
          </div>
        )}
      </Group>

      <Group title="Windows Package Manager">
        <Row
          title="winget"
          detail={
            winget ? (
              <span className="flex items-center gap-1.5 text-good">
                <CircleCheck size={14} /> Ready, version {winget.replace(/^v/, '')}
              </span>
            ) : winget === null ? (
              <span className="text-warn">Not found on this PC</span>
            ) : (
              'Checking…'
            )
          }
        >
          <BusyButton label="Check winget" busyLabel="Checking" action={nexus.refresh} />
        </Row>
        {winget === null && (
          <div className="py-4 leading-relaxed">
            <p>NEXUS installs software through winget, which is part of Microsoft's free App Installer.</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-dim">
              <li>Open App Installer in the Microsoft Store, then choose Get or Update.</li>
              <li>
                If it is already installed, open Windows Settings, search for "App execution aliases", and turn on
                Windows Package Manager.
              </li>
              <li>Come back here and choose Check winget.</li>
            </ol>
            <div className="mt-4 flex gap-2">
              <button className="btn-primary" onClick={() => attempt(() => window.nexus.openLink('winget-store'))}>
                Open Microsoft Store
              </button>
              <button className="btn" onClick={() => attempt(() => window.nexus.openLink('winget-docs'))}>
                Read Microsoft's guide
              </button>
            </div>
          </div>
        )}
      </Group>

      <Group title="About">
        <div className="flex items-center gap-4 py-4">
          <NexusMark size={48} />
          <div className="flex-1">
            <p className="font-semibold">NEXUS Installer</p>
            <p role="status" className="text-dim">
              Version {nexus.version}
              {isNewest && '. This is the newest version.'}
            </p>
          </div>
          <BusyButton
            label="Check for new version"
            busyLabel="Checking"
            action={() => attempt(async () => setIsNewest(!(await nexus.findNexusUpdate())))}
          />
        </div>
        <p className="py-4 text-[13px] leading-relaxed text-dim">
          Your Windows setup, simplified. Software names and logos belong to their owners. NEXUS is not affiliated with
          them and does not include their installers.
        </p>
      </Group>
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 font-semibold">{title}</h2>
      <div className="panel divide-y divide-line px-5">{children}</div>
    </section>
  )
}

function Row({ title, detail, children }: { title: string; detail?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-16 items-center gap-6 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        {detail && <div className="mt-0.5 text-[13px] text-dim">{detail}</div>}
      </div>
      <div className="flex shrink-0 gap-2">{children}</div>
    </div>
  )
}

function Toggle(props: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.checked)}
      className={`h-6 w-11 rounded-full border p-0.5 transition-colors duration-150 disabled:opacity-50 ${
        props.checked ? 'border-accent bg-accent' : 'border-line-strong bg-raised'
      }`}
    >
      <span
        className={`block size-[18px] rounded-full transition-transform duration-150 ${
          props.checked ? 'translate-x-5 bg-on-accent' : 'bg-dim'
        }`}
      />
    </button>
  )
}

function BusyButton(props: { label: string; busyLabel: string; disabled?: boolean; action: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <button
      className="btn"
      disabled={busy || props.disabled}
      onClick={async () => {
        setBusy(true)
        await props.action()
        setBusy(false)
      }}
    >
      {busy && <LoaderCircle size={16} className="animate-spin" />}
      {busy ? props.busyLabel : props.label}
    </button>
  )
}
