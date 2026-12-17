import { LoaderCircle } from 'lucide-react'
import { useNexus } from '../hooks/useNexus.tsx'
import { Dialog } from './Dialog.tsx'
import { ProgramIcon } from './Logos.tsx'

/** Nothing is uninstalled until the person presses the button in here. */
export function UninstallDialog({ onClose }: { onClose: () => void }) {
  const { removable = [], marked, uninstall, starting, view } = useNexus()
  const chosen = removable.filter((program) => marked.has(program.id))
  const preinstalled = view === 'cleanup'
  const noun = preinstalled ? 'app' : 'program'
  return (
    <Dialog
      title={`Uninstall ${chosen.length} ${chosen.length === 1 ? noun : `${noun}s`}?`}
      detail={
        preinstalled
          ? 'Windows removes what you picked from your account only.'
          : "NEXUS opens each program's own uninstaller, one at a time. Follow the steps in the windows that open."
      }
      locked={starting}
      onClose={onClose}
      actions={(close) => (
        <>
          <p className="mb-4 text-xs leading-relaxed text-dim">
            {preinstalled
              ? 'What you saved only in these apps is deleted with them. The apps can be installed again from the Microsoft Store.'
              : 'Save your work in these programs first. Afterwards, NEXUS looks for files they left behind and lets you choose what to remove.'}
          </p>
          <div className="flex justify-end gap-2">
            <button className="btn" disabled={starting} onClick={close}>
              Go back
            </button>
            <button
              className="btn-primary"
              disabled={starting}
              onClick={async () => {
                await uninstall(chosen.map((program) => program.id))
                close()
              }}
            >
              {starting && <LoaderCircle size={16} className="animate-spin" />}
              {starting ? 'Getting ready' : 'Uninstall now'}
            </button>
          </div>
        </>
      )}
    >
      <ul className="max-h-72 overflow-y-auto border-y border-line px-6 py-2">
        {chosen.map((program) => (
          <li key={program.id} className="flex items-center gap-3 py-2">
            <ProgramIcon icon={program.icon} size={34} />
            <div className="min-w-0">
              <div className="truncate font-medium">{program.name}</div>
              <div className="truncate text-xs text-dim">{program.publisher}</div>
            </div>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
