import { useNexus } from '../hooks/useNexus.tsx'
import type { OpenedList } from '../types/index.ts'
import { Dialog } from './Dialog.tsx'

/** Says what opening a software list did. It only selects, so nothing is installed from here. */
export function ListDialog({ list }: { list: OpenedList }) {
  const { closeList } = useNexus()
  const { missing, alreadyHere, others } = list
  return (
    <Dialog
      title={
        missing.length > 0
          ? `${missing.length} ${missing.length === 1 ? 'application' : 'applications'} selected`
          : 'Nothing to select'
      }
      detail={
        missing.length > 0
          ? `${alreadyHere > 0 ? `${alreadyHere} more from your list ${alreadyHere === 1 ? 'is' : 'are'} already on this PC. ` : ''}Nothing is installed until you confirm.`
          : alreadyHere > 0
            ? 'All the NEXUS software in your list is already on this PC.'
            : 'There is no NEXUS software in this list.'
      }
      onClose={closeList}
      actions={(close) => (
        <div className="flex justify-end">
          <button className="btn-primary" data-autofocus onClick={close}>
            {missing.length > 0 ? 'Show selected' : 'Close'}
          </button>
        </div>
      )}
    >
      {others.length > 0 && (
        <section aria-labelledby="others-title">
          <h3 id="others-title" className="px-6 pb-3 font-medium">
            You also had these, which NEXUS cannot install:
          </h3>
          <ul tabIndex={0} aria-labelledby="others-title" className="max-h-60 overflow-y-auto border-y border-line px-6 py-3 text-dim select-text">
            {others.map((name) => (
              <li key={name} className="py-0.5 break-words">
                {name}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Dialog>
  )
}
