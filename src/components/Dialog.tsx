import { useEffect, useRef, type ReactNode } from 'react'

interface DialogProps {
  title: string
  detail: ReactNode
  /** Keeps the dialog open while something is being started. */
  locked?: boolean
  onClose: () => void
  children?: ReactNode
  /** Receives a function that closes the dialog. */
  actions: (close: () => void) => ReactNode
}

export function Dialog({ title, detail, locked, onClose, children, actions }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
    // Otherwise the first button gets it, whatever that button does.
    dialog.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [])
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onCancel={(event) => locked && event.preventDefault()}
      aria-labelledby="dialog-title"
      className="m-auto w-[480px] animate-rise rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl"
    >
      <div className="px-6 pt-6 pb-4">
        <h2 id="dialog-title" className="font-display text-xl font-semibold">
          {title}
        </h2>
        <p className="mt-1 text-dim">{detail}</p>
      </div>
      {children}
      <div className="px-6 pt-4 pb-6">{actions(() => dialog.current?.close())}</div>
    </dialog>
  )
}
