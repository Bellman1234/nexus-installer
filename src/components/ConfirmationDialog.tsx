import { LoaderCircle } from 'lucide-react'
import { applications } from '../data/applications.ts'
import { useNexus } from '../hooks/useNexus.tsx'
import type { Application } from '../types/index.ts'
import { Dialog } from './Dialog.tsx'
import { AppLogo } from './Logos.tsx'

/** Nothing is installed until the person presses the button in here. */
export function ConfirmationDialog({ onClose }: { onClose: () => void }) {
  const { selected, installed, updates, settings, install, starting } = useNexus()

  const apps = applications.filter((app) => selected.has(app.id))
  const isSkipped = (app: Application) => {
    const found = installed?.[app.id]
    return !!found && (!settings.updateInstead || !found.wingetId || !!app.direct)
  }
  const plan = (app: Application) => {
    if (isSkipped(app)) return 'Already installed, will be skipped'
    if (installed?.[app.id]) return updates?.[app.id] ? `Update to ${updates[app.id]}` : 'Update if there is a newer version'
    return app.opensWindow ? 'Install, may open its own setup window' : 'Install'
  }
  const activeApps = apps.filter((app) => !isSkipped(app))
  const active = activeApps.length
  const verb = activeApps.every((app) => installed?.[app.id])
    ? 'Update'
    : activeApps.some((app) => installed?.[app.id])
      ? 'Install or update'
      : 'Install'

  return (
    <Dialog
      title={active === 0 ? 'Nothing to install' : `${verb} ${active} ${active === 1 ? 'application' : 'applications'}?`}
      detail={
        active === 0
          ? 'Everything you selected is already on this PC. To update instead of skipping, turn on "Update instead" in Settings.'
          : 'They are downloaded from their publishers or the Microsoft Store, and installed one at a time.'
      }
      locked={starting}
      onClose={onClose}
      actions={(close) => (
        <>
          {active > 0 && (
            <p className="mb-4 text-xs leading-relaxed text-dim">
              By continuing, you accept the license terms of these applications
              {activeApps.some((app) => app.source === 'msstore') && ' and of the Microsoft Store'}. Windows may ask for
              permission during some of the installations.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button className="btn" disabled={starting} onClick={close}>
              Go back
            </button>
            {active > 0 && (
              <button
                className="btn-primary"
                disabled={starting}
                onClick={async () => {
                  await install(apps.map((app) => app.id))
                  close()
                }}
              >
                {starting && <LoaderCircle size={16} className="animate-spin" />}
                {starting ? 'Getting ready' : verb === 'Update' ? 'Update now' : 'Install now'}
              </button>
            )}
          </div>
        </>
      )}
    >
      <ul className="max-h-72 overflow-y-auto border-y border-line px-6 py-2">
        {apps.map((app) => (
          <li key={app.id} className={`flex items-center gap-3 py-2 ${isSkipped(app) ? 'opacity-60' : ''}`}>
            <AppLogo id={app.id} size={34} />
            <div className="min-w-0">
              <div className="truncate font-medium">
                {app.name}
                {app.communityBuild && <span className="ml-2 text-xs text-warn">Community Build</span>}
              </div>
              <div className="text-xs text-dim">{plan(app)}</div>
            </div>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
