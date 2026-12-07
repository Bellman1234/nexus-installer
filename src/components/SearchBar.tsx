import { Search, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useNexus } from '../hooks/useNexus.tsx'

export function SearchBar() {
  const { query, setQuery, view } = useNexus()
  const label = view === 'uninstall' ? 'Search programs on this PC' : 'Search all software'
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key.toLowerCase() === 'f') input.current?.focus()
    }
    window.addEventListener('keydown', focus)
    return () => window.removeEventListener('keydown', focus)
  }, [])

  return (
    // The right padding leaves room for the Windows minimize, maximize and close buttons.
    <header className="drag flex h-[52px] shrink-0 items-center border-b border-line pr-40 pl-8">
      <div className="no-drag relative w-full max-w-md">
        <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-dim" />
        <input
          ref={input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => event.key === 'Escape' && setQuery('')}
          aria-label={label}
          placeholder={label}
          spellCheck={false}
          className="h-8 w-full rounded-lg border border-line bg-card pr-9 pl-9 transition-colors placeholder:text-dim hover:border-line-strong focus:border-accent focus:outline-none"
        />
        {query ? (
          <button
            aria-label="Clear search"
            onClick={() => setQuery('')}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-dim hover:text-ink"
          >
            <X size={14} />
          </button>
        ) : (
          <kbd className="absolute top-1/2 right-3 -translate-y-1/2 font-sans text-xs text-dim">Ctrl F</kbd>
        )}
      </div>
    </header>
  )
}
