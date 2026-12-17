import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type {
  CategoryId, CheckResult, Device, HistoryEntry, InstalledMap, LogEntry, NexusApi, NexusUpdate, OpenedList, Program, QueueState, Settings, Snapshot,
} from '../types/index.ts'

declare global {
  interface Window {
    nexus: NexusApi
  }
}

export type View = 'dashboard' | 'all' | CategoryId | 'checkup' | 'cleanup' | 'uninstall' | 'settings' | 'queue'

/** Electron wraps errors from the main process in text that means nothing to a reader. */
export function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

function toggled(current: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(current)
  if (!next.delete(id)) next.add(id)
  return next
}

function useNexusState(snapshot: Snapshot) {
  const [view, setView] = useState<View>('dashboard')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  /** Programs ticked on the Uninstall page. */
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const [programs, setPrograms] = useState<Program[]>()
  const [loadingPrograms, setLoadingPrograms] = useState(false)
  const [nexusUpdate, setNexusUpdate] = useState<NexusUpdate | null>(null)
  /** The software list that was just opened, while its dialog shows. */
  const [openedList, setOpenedList] = useState<OpenedList | null>(null)
  const [settings, setSettings] = useState(snapshot.settings)
  const [history, setHistory] = useState<HistoryEntry[]>(snapshot.history)
  const [queue, setQueue] = useState<QueueState>(snapshot.queue)
  const [logs, setLogs] = useState<LogEntry[]>([])
  /** undefined while checking, null when missing. */
  const [winget, setWinget] = useState<string | null>()
  const [installed, setInstalled] = useState<InstalledMap>()
  const [updates, setUpdates] = useState<Record<string, string>>()
  const [devices, setDevices] = useState<Device[]>([])
  const [checkup, setCheckup] = useState<CheckResult[]>()
  const [checking, setChecking] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string>()

  /** Runs a request and shows its error, if any, at the top of the window. */
  const attempt = useCallback(async (action: () => Promise<void>) => {
    setError(undefined)
    try {
      await action()
    } catch (problem) {
      setError(errorText(problem))
    }
  }, [])

  const refresh = useCallback(
    () =>
      attempt(async () => {
        const version = await window.nexus.checkWinget()
        setWinget(version)
        if (version) setInstalled(await window.nexus.detectInstalled())
      }),
    [attempt],
  )

  // Kept for programs that are no longer in the list, because the queue still shows them.
  const icons = useRef(new Map<string, string | null>())
  const loadPrograms = useCallback(
    () =>
      attempt(async () => {
        setLoadingPrograms(true)
        try {
          const found = await window.nexus.listPrograms()
          setPrograms(found)
          for (const { id, icon } of found) icons.current.set(id, icon)
          setMarked((current) => new Set([...current].filter((id) => found.some((program) => program.id === id))))
        } finally {
          setLoadingPrograms(false)
        }
      }),
    [attempt],
  )

  const runCheckup = useCallback(
    () =>
      attempt(async () => {
        setChecking(true)
        try {
          setCheckup(await window.nexus.runCheckup())
        } finally {
          setChecking(false)
        }
      }),
    [attempt],
  )

  useEffect(() => void refresh(), [refresh])
  // Without an answer, the Dashboard simply has nothing to suggest.
  useEffect(() => void window.nexus.findDevices().then(setDevices, () => {}), [])
  useEffect(() => void window.nexus.checkNexusUpdate(true).then(setNexusUpdate), [])
  useEffect(() => window.nexus.onLog((entry) => setLogs((all) => [...all.slice(-999), entry])), [])
  const wasRunning = useRef(snapshot.queue.running)
  useEffect(
    () =>
      window.nexus.onQueue((next) => {
        setQueue(next)
        const justFinished = wasRunning.current && !next.running
        wasRunning.current = next.running
        if (!justFinished) return
        // Finished: whatever failed stays selected, so it is easy to try again.
        const failed = new Set(next.items.filter((item) => item.status === 'failed').map((item) => item.id))
        const done = new Set(next.items.filter((item) => !failed.has(item.id)).map((item) => item.id))
        const keepOpen = (current: ReadonlySet<string>) => new Set([...current].filter((id) => !done.has(id)))
        if (next.kind === 'uninstall') setMarked(keepOpen)
        else setSelected(keepOpen)
        setUpdates((current) => current && Object.fromEntries(Object.entries(current).filter(([id]) => !done.has(id))))
        void window.nexus.getSnapshot().then((latest) => setHistory(latest.history))
        void refresh()
      }),
    [refresh],
  )

  const begin = (start: () => Promise<void>) =>
    attempt(async () => {
      setStarting(true)
      try {
        setLogs([])
        await start()
        setQuery('')
        setView('queue')
      } finally {
        setStarting(false)
      }
    })

  // Uninstall and Windows Cleanup share one queue, but each only removes what it shows.
  const removable = programs?.filter((program) => !!program.preinstalled === (view === 'cleanup'))

  return {
    version: snapshot.version,
    canStartWithWindows: snapshot.canStartWithWindows,
    view, query, selected, settings, history, queue, logs, winget, installed, updates, starting, error,
    marked, programs, removable, loadingPrograms, nexusUpdate, openedList, devices, checkup, checking,
    setQuery, refresh, attempt, loadPrograms, runCheckup,
    dismissError: () => setError(undefined),
    go(next: View) {
      setQuery('')
      setView(next)
    },
    toggle: (id: string) => setSelected((current) => toggled(current, id)),
    toggleMarked: (id: string) => setMarked((current) => toggled(current, id)),
    select: (ids: string[]) => setSelected((current) => new Set([...current, ...ids])),
    clearSelection: () => setSelected(new Set()),
    programIcon: (id: string) => icons.current.get(id) ?? null,
    clearMarked: () => setMarked(new Set()),
    closeNexusUpdate: () => setNexusUpdate(null),
    /** Selects what is missing on this PC. */
    openList: () =>
      attempt(async () => {
        const list = await window.nexus.openList()
        setOpenedList(list)
        if (!list?.missing.length) return
        setSelected((current) => new Set([...current, ...list.missing]))
        setQuery('')
        setView('all')
      }),
    closeList: () => setOpenedList(null),
    removeFromList: (id: string) =>
      attempt(async () => {
        await window.nexus.removeFromList(id)
        void loadPrograms()
      }),
    saveSettings: (patch: Partial<Pick<Settings, 'theme' | 'startWithWindows'>>) =>
      attempt(async () => setSettings(await window.nexus.saveSettings(patch))),
    chooseLogDir: () => attempt(async () => setSettings(await window.nexus.chooseLogDir())),
    checkUpdates: () => attempt(async () => setUpdates(await window.nexus.checkUpdates())),
    /** Resolves to false when this is already the newest version. Otherwise the update dialog opens. */
    async findNexusUpdate() {
      const found = await window.nexus.checkNexusUpdate(false)
      setNexusUpdate(found)
      return found !== null
    },
    /** Call these two only after the person has confirmed. */
    install: (ids: string[]) => begin(() => window.nexus.install(ids)),
    uninstall: (ids: string[]) => begin(() => window.nexus.uninstall(ids)),
  }
}

const NexusContext = createContext<ReturnType<typeof useNexusState> | null>(null)

export function NexusProvider({ snapshot, children }: { snapshot: Snapshot; children: ReactNode }) {
  return <NexusContext value={useNexusState(snapshot)}>{children}</NexusContext>
}

export function useNexus() {
  const nexus = useContext(NexusContext)
  if (!nexus) throw new Error('useNexus needs a NexusProvider')
  return nexus
}
