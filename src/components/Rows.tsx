import type { ReactNode } from 'react'

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 font-semibold">{title}</h2>
      <div className="panel divide-y divide-line px-5">{children}</div>
    </section>
  )
}

export function Row({ title, detail, children }: { title: string; detail?: ReactNode; children: ReactNode }) {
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

export function Toggle(props: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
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
