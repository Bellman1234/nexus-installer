import { Check } from 'lucide-react'

/** A checkbox for use inside a <label className="group">, which makes the whole label clickable. */
export function Checkbox(props: { label: string; describedBy?: string; checked: boolean; onChange: () => void }) {
  return (
    // Without "relative", the hidden input lies outside the scrolling list, and ticking it scrolls all of NEXUS out of view.
    <span className="relative shrink-0">
      <input
        type="checkbox"
        className="sr-only"
        checked={props.checked}
        onChange={props.onChange}
        aria-label={props.label}
        aria-describedby={props.describedBy}
      />
      <span
        aria-hidden
        className={`grid size-5 place-items-center rounded-md border transition-colors duration-150 ${
          props.checked ? 'border-accent bg-accent text-on-accent' : 'border-line-strong group-hover:border-accent'
        }`}
      >
        {props.checked && <Check size={14} strokeWidth={3} />}
      </span>
    </span>
  )
}
