import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { applicationById } from '../../src/data/applications.ts'
import type { HistoryEntry, QueueState, Settings } from '../../src/types/index.ts'

export interface Stored extends Pick<Settings, 'theme' | 'logDir'> {
  history: HistoryEntry[]
  /** The version of NEXUS the person chose to skip, or an empty string. */
  skippedVersion: string
  /** NEXUS offers its desktop shortcut only once, so a deleted one stays away. */
  shortcutMade: boolean
}

/** Keeps only valid values, so a damaged or hand-edited file can never break startup. */
export function cleanStored(value: unknown, defaults: Stored): Stored {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const history = Array.isArray(raw.history) ? raw.history : []
  return {
    theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : defaults.theme,
    logDir: typeof raw.logDir === 'string' && path.isAbsolute(raw.logDir) ? raw.logDir : defaults.logDir,
    history: history
      .filter((entry) => applicationById.has(entry?.id) && typeof entry.at === 'number')
      .slice(0, 20),
    skippedVersion: typeof raw.skippedVersion === 'string' ? raw.skippedVersion : defaults.skippedVersion,
    shortcutMade: raw.shortcutMade === true,
  }
}

export function loadStored(file: string, defaults: Stored): Stored {
  try {
    return cleanStored(JSON.parse(readFileSync(file, 'utf8')), defaults)
  } catch {
    return defaults
  }
}

export function saveStored(file: string, stored: Stored) {
  mkdirSync(path.dirname(file), { recursive: true })
  // Writing beside the file and renaming means a crash cannot leave half a file.
  writeFileSync(`${file}.tmp`, JSON.stringify(stored, null, 2))
  renameSync(`${file}.tmp`, file)
}

/** Starts a new log file and returns a function that adds a line to it. */
export function createLog(dir: string, kind: QueueState['kind'], now = new Date()): (line: string) => void {
  mkdirSync(dir, { recursive: true })
  const stamp = now.toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-')
  const file = path.join(dir, `nexus-${kind}_${stamp}.log`)
  return (line) => appendFileSync(file, `${new Date().toISOString()}  ${line}\r\n`)
}
