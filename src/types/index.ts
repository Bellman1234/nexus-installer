export type CategoryId = 'browsers' | 'communications' | 'development' | 'devices' | 'games' | 'music' | 'security' | 'system' | 'utilities'

/** For an application whose winget package does not really install it. */
export interface DirectDownload {
  url: string
  fileName: string
  /** The download must end up on one of these hosts. */
  hosts: string[]
  /** Exact name on the installer's digital signature. */
  signer: string
  args: string[]
}

export interface Application {
  /** Also the file name of its logo in src/assets/logos. */
  id: string
  name: string
  publisher: string
  description: string
  category: CategoryId
  wingetId: string
  /** Set when winget gets it from the Microsoft Store, which then keeps it up to date. */
  source?: 'msstore'
  /**
   * The only addresses its files may come from, including those of anything winget installs along with it.
   * Left out when the Microsoft Store itself delivers the files, or when direct says where they are.
   */
  sources?: string[]
  /** Its name in Windows' own list of installed programs. winget's full list leaves some of them out. */
  displayName?: RegExp
  /** Package name, when it can be a Microsoft Store style app. */
  storePackage?: string
  /** The winget ID of a copy found by displayName, when it differs from wingetId. */
  displayNameWingetId?: string
  /** Other winget IDs that installing this application would replace, so they count as installed. */
  replaces?: RegExp
  /** Places the application lives when it was installed without winget knowing. */
  detectPaths?: string[]
  /** Install folder, for packages that refuse to install without one. */
  location?: string
  /** The installer has no silent mode. */
  opensWindow?: boolean
  /** Its publisher does not let winget update it. */
  updatesItself?: boolean
  direct?: DirectDownload
}

export interface InstalledInfo {
  /** null when the application does not report one. */
  version: string | null
  /** null when winget does not manage this copy. */
  wingetId: string | null
}
export type InstalledMap = Record<string, InstalledInfo>

/** Software on this PC, whether or not it is in the catalog. */
export interface Program {
  id: string
  name: string
  publisher: string
  version: string | null
  sizeKb: number | null
  /** Image data, or null when it has no icon. */
  icon: string | null
  /** It came with Windows. Windows Cleanup shows it instead of Uninstall. */
  preinstalled?: boolean
}

export type ItemStatus = 'waiting' | 'downloading' | 'installing' | 'uninstalling' | 'success' | 'failed' | 'skipped'

export interface QueueItem {
  id: string
  name: string
  /** The application is already on this PC, so this is an update. */
  updating?: boolean
  status: ItemStatus
  /** Real download percentage, or null when it is unknown. */
  percent: number | null
  message?: string
  /** Full paths of what an uninstalled program left behind. */
  leftovers?: string[]
  /** A Broken program, which can only be removed from Windows' list. */
  broken?: boolean
}

export interface QueueState {
  kind: 'install' | 'uninstall'
  running: boolean
  stopping: boolean
  items: QueueItem[]
}

export interface Settings {
  theme: 'dark' | 'light'
  logDir: string
  startWithWindows: boolean
}

export interface HistoryEntry {
  id: string
  at: number
}

export interface LogEntry {
  at: number
  text: string
}

export interface Snapshot {
  version: string
  settings: Settings
  /** False in development, where Windows would start the bare Electron program. */
  canStartWithWindows: boolean
  history: HistoryEntry[]
  queue: QueueState
}

export type DeviceKind = 'graphics' | 'mouse' | 'keyboard' | 'headset' | 'other'

/** Hardware on this PC that an application in the catalog belongs to. */
export interface Device {
  kind: DeviceKind
  name: string
  /** Catalog id of its application. */
  app: string
}

/** One thing the Checkup looked at. NEXUS never changes any of it. */
export interface CheckResult {
  id: 'displays' | 'cable' | 'memory' | 'driver' | 'temperature'
  /** false when it can slow games down. */
  good: boolean
  /** A few words, such as "Full speed". */
  result: string
  detail: string
}

/** Something in Windows that shows ads or suggestions, and can be switched back on at any time. */
export interface WindowsSetting {
  id: string
  name: string
  description: string
  on: boolean
}

/** A Program that Windows starts when someone signs in. */
export interface StartupApp {
  id: string
  name: string
  publisher: string
  on: boolean
  /** It starts for everyone on this PC, so Windows asks for permission to change it. */
  everyone: boolean
}

/** A newer version of NEXUS itself. */
export interface NexusUpdate {
  version: string
  notes: string[]
}

/** What a software list holds, compared with this PC. */
export interface OpenedList {
  /** Ids of the applications that are not on this PC. */
  missing: string[]
  alreadyHere: number
  /** Names of programs that are not in the catalog. */
  others: string[]
}

export type ExternalLink = 'winget-store' | 'winget-docs' | 'nexus-releases' | 'display-settings' | 'startup-settings'

/** Everything the interface can ask the main process to do. */
export interface NexusApi {
  getSnapshot(): Promise<Snapshot>
  /** Resolves to winget's version, or null when it is missing. */
  checkWinget(): Promise<string | null>
  detectInstalled(): Promise<InstalledMap>
  /** Newer versions, keyed by application id. */
  checkUpdates(): Promise<Record<string, string>>
  install(ids: string[]): Promise<void>
  /** Programs on this PC that are safe to remove. */
  listPrograms(): Promise<Program[]>
  uninstall(ids: string[]): Promise<void>
  /** Moves leftovers to the Recycle Bin. Resolves to the paths that could not be moved. */
  removeLeftovers(paths: string[]): Promise<string[]>
  /** Takes a Broken program off Windows' list after saving a copy, then looks for its leftovers. */
  removeFromList(id: string): Promise<void>
  /** Hardware that has its own application in the catalog. */
  findDevices(): Promise<Device[]>
  /** Looks for what can slow games down. Reads only. */
  runCheckup(): Promise<CheckResult[]>
  listWindowsSettings(): Promise<WindowsSetting[]>
  /** Resolves to what Windows says afterwards. */
  setWindowsSetting(id: string, on: boolean): Promise<WindowsSetting[]>
  /** The Problem report, for the person to read before choosing to send it. */
  createReport(): Promise<string>
  /** Copies the report that was last created and opens a new issue on GitHub. */
  sendReport(): Promise<void>
  listStartupApps(): Promise<StartupApp[]>
  /** Resolves to what Windows says afterwards. */
  setStartupApp(id: string, on: boolean): Promise<StartupApp[]>
  stopQueue(): Promise<void>
  /** Stops waiting for the program that is being uninstalled. */
  skipCurrent(): Promise<void>
  /** Resolves to null when there is nothing newer. The automatic check leaves out a skipped version. */
  checkNexusUpdate(automatic: boolean): Promise<NexusUpdate | null>
  skipNexusUpdate(version: string): Promise<void>
  /** Downloads the version that was last found, then restarts NEXUS. */
  installNexusUpdate(): Promise<void>
  saveSettings(patch: Partial<Pick<Settings, 'theme' | 'startWithWindows'>>): Promise<Settings>
  chooseLogDir(): Promise<Settings>
  /** Asks where, then saves what is on this PC. Resolves to the number of each, or null when the person cancels. */
  saveList(): Promise<{ applications: number; others: number } | null>
  /** Asks which file. Resolves to null when the person cancels. */
  openList(): Promise<OpenedList | null>
  openLogDir(): Promise<void>
  openLink(link: ExternalLink): Promise<void>
  onQueue(listener: (queue: QueueState) => void): () => void
  onLog(listener: (entry: LogEntry) => void): () => void
  onNexusUpdateProgress(listener: (percent: number) => void): () => void
}
