import { useEffect, useState } from 'react'
import { errorText, useNexus } from '../hooks/useNexus.tsx'
import { Dialog } from './Dialog.tsx'
import { ProgressBar } from './ProgressBar.tsx'

/** Offers a newer version of NEXUS itself. Nothing is downloaded until the person chooses to update. */
export function UpdateDialog() {
  const { version, nexusUpdate, closeNexusUpdate, queue, starting, attempt } = useNexus()
  const [percent, setPercent] = useState<number>()
  const [problem, setProblem] = useState<string>()
  useEffect(() => window.nexus.onNexusUpdateProgress(setPercent), [])
  if (!nexusUpdate) return null

  const downloading = percent !== undefined
  const busy = queue.running || starting
  const update = async () => {
    setProblem(undefined)
    setPercent(0)
    try {
      // When this succeeds, NEXUS closes and opens again as the new version.
      await window.nexus.installNexusUpdate()
    } catch (error) {
      setProblem(errorText(error))
      setPercent(undefined)
    }
  }

  return (
    <Dialog
      title={`NEXUS ${nexusUpdate.version} is available`}
      detail={`You have version ${version}.`}
      locked={downloading}
      onClose={closeNexusUpdate}
      actions={(close) =>
        downloading ? (
          <>
            <ProgressBar percent={percent} label="Downloading the update" />
            <p role="status" className="mt-3 text-[13px] text-dim tabular-nums">
              {percent < 100 ? `Downloading ${percent}%. ` : 'Checking the download. '}
              NEXUS restarts by itself when it is done.
            </p>
          </>
        ) : (
          <>
            {problem && (
              <p role="alert" className="mb-4 text-[13px] leading-relaxed text-bad select-text">
                The update did not work. {problem}{' '}
                <button
                  className="font-semibold underline underline-offset-2"
                  onClick={() => attempt(() => window.nexus.openLink('nexus-releases'))}
                >
                  Download it yourself
                </button>
              </p>
            )}
            {busy && <p className="mb-4 text-[13px] text-dim">You can update when NEXUS has finished working.</p>}
            <div className="flex items-center gap-2">
              <button
                className="mr-auto text-dim underline-offset-2 hover:text-ink hover:underline"
                onClick={async () => {
                  await attempt(() => window.nexus.skipNexusUpdate(nexusUpdate.version))
                  close()
                }}
              >
                Skip this version
              </button>
              <button className="btn" data-autofocus onClick={close}>
                Later
              </button>
              <button className="btn-primary" disabled={busy} onClick={update}>
                Update now
              </button>
            </div>
          </>
        )
      }
    >
      <div className="max-h-72 overflow-y-auto border-y border-line px-6 py-4">
        <h3 className="font-semibold">What's new</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 leading-relaxed text-dim">
          {nexusUpdate.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </div>
    </Dialog>
  )
}
