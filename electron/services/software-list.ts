import { applicationById, applications } from '../../src/data/applications.ts'
import type { InstalledMap } from '../../src/types/index.ts'
import { isApplication, isPreinstalled, isProtected, type ProgramEntry } from './programs.ts'

export interface SoftwareList {
  /** Catalog ids. */
  applications: string[]
  /** Names only, as a reminder, because NEXUS cannot install them. */
  otherPrograms: string[]
}

/** Describes what is on this PC, for a file that NEXUS can open on another one. */
export function createList(installed: InstalledMap, programs: ProgramEntry[]): SoftwareList {
  const others = programs.filter(
    (program) => !isProtected(program) && !isPreinstalled(program) && !applications.some((app) => isApplication(app, program)),
  )
  return {
    applications: Object.keys(installed),
    otherPrograms: [...new Set(others.map(({ name }) => name))].sort((a, b) => a.localeCompare(b)),
  }
}

/** Reads such a file, which anyone may have edited. Applications outside the catalog become plain names. */
export function readList(text: string): SoftwareList {
  let raw: Partial<Record<keyof SoftwareList, unknown>> | null = null
  try {
    // Notepad may put an invisible mark at the start.
    raw = JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    // Refused below.
  }
  if (!Array.isArray(raw?.applications)) throw new Error('That file is not a NEXUS software list')
  const texts = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter((entry) => typeof entry === 'string'))] : [])
  const ids = texts(raw.applications)
  return {
    applications: ids.filter((id) => applicationById.has(id)),
    otherPrograms: [...ids.filter((id) => !applicationById.has(id)), ...texts(raw.otherPrograms)],
  }
}
