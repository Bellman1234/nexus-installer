import { Bug, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNexus } from '../hooks/useNexus.tsx'
import { Dialog } from './Dialog.tsx'

/** Shows the Problem report in full. Nothing leaves the PC until the person presses the button and sends it on GitHub. */
export function ReportDialog({ onClose }: { onClose: () => void }) {
  const { attempt } = useNexus()
  const [report, setReport] = useState<string>()
  useEffect(() => void attempt(async () => setReport(await window.nexus.createReport())), [attempt])
  return (
    <Dialog
      title="Report a problem"
      detail="NEXUS copies the text below and opens GitHub, where you paste it and send it yourself. You need a GitHub account."
      onClose={onClose}
      actions={(close) => (
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={!report}
            onClick={() =>
              attempt(async () => {
                await window.nexus.sendReport()
                close()
              })
            }
          >
            <Bug size={16} /> Copy and open GitHub
          </button>
        </div>
      )}
    >
      <div className="border-y border-line px-6 py-3">
        {report ? (
          <pre className="max-h-64 overflow-auto font-mono text-xs leading-relaxed whitespace-pre-wrap text-dim select-text">{report}</pre>
        ) : (
          <p role="status" className="flex items-center gap-2 py-6 text-dim">
            <LoaderCircle size={16} className="animate-spin" /> Getting the report ready
          </p>
        )}
        <p className="mt-2 text-xs text-dim">Your Windows user name and the name of this PC are replaced with &lt;user&gt; and &lt;pc&gt;.</p>
      </div>
    </Dialog>
  )
}
