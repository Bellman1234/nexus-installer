import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'

const ownName = 'NEXUS Installer.lnk'

/** Decides which desktop shortcut to create or repair, or null when there is nothing to do. */
export function planShortcut(
  desktop: string,
  alreadyMade: boolean,
  readTarget: (link: string) => string,
): { file: string; operation: 'create' | 'update' } | null {
  const toNexus: { file: string; works: boolean }[] = []
  for (const name of readdirSync(desktop).filter((entry) => /\.lnk$/i.test(entry))) {
    const file = path.join(desktop, name)
    try {
      const target = readTarget(file)
      // People also make shortcuts themselves, and browsers save a second download as "NEXUS-Installer (1).exe".
      if (name === ownName || /^NEXUS-Installer.*\.exe$/i.test(path.basename(target))) {
        toNexus.push({ file, works: existsSync(target) })
      }
    } catch {
      // Some shortcuts do not lead to a file. Those are not for NEXUS.
    }
  }
  if (toNexus.length === 0) return alreadyMade ? null : { file: path.join(desktop, ownName), operation: 'create' }
  return toNexus.some(({ works }) => works) ? null : { file: toNexus[0].file, operation: 'update' }
}
