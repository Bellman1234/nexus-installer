import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { applications } from '../../src/data/applications.ts'
import type { InstalledMap } from '../../src/types/index.ts'
import { isApplication, readPrograms, type ProgramEntry } from './programs.ts'
import { parseUpgrade, runWinget } from './winget.ts'

export interface WingetPackage {
  PackageIdentifier: string
  Version?: string
}

/** Fills in %NAME% the way Windows does. */
export function expandEnv(text: string): string {
  return text.replace(/%([^%]+)%/g, (whole, name: string) => process.env[name] ?? whole)
}

export function matchInstalled(packages: WingetPackage[]): InstalledMap {
  const installed: InstalledMap = {}
  for (const app of applications) {
    const found =
      packages.find((pkg) => pkg.PackageIdentifier === app.wingetId) ??
      packages.find((pkg) => app.replaces?.test(pkg.PackageIdentifier))
    if (found) {
      const version = found.Version && found.Version !== 'Unknown' ? found.Version : null
      installed[app.id] = { version, wingetId: app.updatesItself ? null : found.PackageIdentifier }
    }
  }
  return installed
}

/** Adds the applications that winget's full list leaves out, such as Discord, from Windows' own list. */
export function addFromPrograms(installed: InstalledMap, programs: ProgramEntry[]): InstalledMap {
  const all = { ...installed }
  for (const app of applications) {
    const found = all[app.id] ? undefined : programs.find((program) => isApplication(app, program))
    if (found) {
      const wingetId = app.source === 'msstore' || app.updatesItself ? null : (app.displayNameWingetId ?? app.wingetId)
      all[app.id] = { version: found.version || null, wingetId }
    }
  }
  return all
}

async function detectFromWinget(): Promise<InstalledMap> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'nexus-detect-'))
  try {
    const file = path.join(dir, 'installed.json')
    // Export writes JSON, so nothing depends on how winget lays out its tables.
    const { code } = await runWinget([
      'export', '--output', file, '--source', 'winget', '--include-versions', '--disable-interactivity',
    ])
    const json = await readFile(file, 'utf8').catch(() => {
      throw new Error(`winget could not list installed applications (code 0x${code.toString(16)})`)
    })
    const { Sources = [] } = JSON.parse(json) as { Sources?: { Packages: WingetPackage[] }[] }
    return matchInstalled(Sources.flatMap((source) => source.Packages))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** Read-only check of which catalog applications are on this PC. */
export async function detectInstalled(listed = detectFromWinget()): Promise<InstalledMap> {
  // Without the second list, the check still works as well as winget alone does.
  const [fromWinget, programs] = await Promise.all([listed, readPrograms().catch(() => [])])
  const installed = addFromPrograms(fromWinget, programs)
  for (const app of applications) {
    for (const file of installed[app.id] ? [] : (app.detectPaths ?? [])) {
      const exists = await access(expandEnv(file)).then(() => true, () => false)
      if (exists) installed[app.id] = { version: null, wingetId: null }
    }
  }
  return installed
}

/** Newer versions of the installed catalog applications, keyed by application id. */
export async function checkUpdates(): Promise<Record<string, string>> {
  const listed = detectFromWinget()
  const installed = await detectInstalled(listed)
  const fromWinget = await listed
  const { code, output } = await runWinget(['upgrade', '--source', 'winget', '--disable-interactivity'])
  // The two other codes mean there is nothing to update.
  if (![0, 0x8a150014, 0x8a15002b].includes(code)) throw new Error(`winget could not check for updates (code 0x${code.toString(16)})`)
  const updates: Record<string, string> = {}
  for (const [id, { wingetId }] of Object.entries(installed)) {
    if (!wingetId) continue
    // What the full list leaves out has to be asked for by name.
    const answer = fromWinget[id]
      ? output
      : (await runWinget([
          'list', '--id', wingetId, '--exact', '--source', 'winget', '--upgrade-available', '--disable-interactivity',
        ])).output
    const version = parseUpgrade(answer, wingetId)
    if (version) updates[id] = version
  }
  return updates
}
