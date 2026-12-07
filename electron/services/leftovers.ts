import type { Dirent } from 'node:fs'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { expandEnv } from './detection.ts'
import type { ProgramEntry } from './programs.ts'

export interface SearchRoot {
  dir: string
  /** Looks for shortcuts as well as folders. */
  shortcuts: boolean
}

const defaultRoots: SearchRoot[] = [
  ...[
    '%APPDATA%', '%LOCALAPPDATA%', '%LOCALAPPDATA%\\Programs', '%USERPROFILE%\\AppData\\LocalLow',
    '%ProgramData%', '%ProgramFiles%', '%ProgramFiles(x86)%',
  ].map((dir) => ({ dir, shortcuts: false })),
  ...[
    '%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs', '%ProgramData%\\Microsoft\\Windows\\Start Menu\\Programs',
    '%USERPROFILE%\\Desktop', '%PUBLIC%\\Desktop',
  ].map((dir) => ({ dir, shortcuts: true })),
].map((root) => ({ ...root, dir: expandEnv(root.dir) }))

/** Folders that belong to Windows or to many programs at once, whatever a program happens to be called. */
const sharedNames = new Set(
  (
    'microsoft windows windowsapps windowsnt windowspowershell windowsdefender packages packagecache programs temp ' +
    'commonfiles common cache data apps games tools update updates startup accessories accessibility administrativetools ' +
    'systemtools windowstools maintenance templates desktop documents publishers virtualstore crashdumps history ' +
    'internetexplorer dotnet squirreltemp google intel nvidia nvidiacorporation amd adobe'
  ).split(' '),
)

const simplify = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}+]/gu, '')
const unquote = (text: string) => text.replaceAll('"', '').trim()

function vendorName(program: ProgramEntry): string {
  return simplify(program.publisher.replace(/[\s,]+(inc|llc|ltd|limited|gmbh|corp|corporation|company|co|ag|ab|pbc|s\.?r\.?o|b\.?v)\b.*$/i, ''))
}

/** The folder names a program is likely to use, such as "notepad++" for "Notepad++ (64-bit x64)". */
function folderNames(program: ProgramEntry): Set<string> {
  const key = program.storePackage ? '' : program.id.slice(program.id.lastIndexOf('\\') + 1).replace(/_is1$/, '')
  const names = [program.name, /^\{|^Steam App \d|^[0-9a-f-]{36}$/i.test(key) ? '' : key].flatMap((name) => [
    name,
    name.replace(/\(.*?\)/g, '').replace(/\s+(version\s+)?v?\d+(\.\d+)+\w*\s*$/i, ''),
  ])
  return new Set(names.map(simplify).filter((name) => name.length >= 3))
}

/** The same names without the publisher in front, for folders such as Google\Chrome. */
function namesInsideVendor(program: ProgramEntry): Set<string> {
  const vendor = vendorName(program)
  const names = [...folderNames(program)]
  return new Set([...names, ...names.filter((name) => name.startsWith(vendor)).map((name) => name.slice(vendor.length))].filter(Boolean))
}

/**
 * Finds folders and shortcuts that an uninstalled program left behind. Reads only names, and errs towards finding too little:
 * a name has to match exactly, and nothing that another program uses is included.
 */
export async function findLeftovers(
  program: ProgramEntry,
  installed: ProgramEntry[],
  roots: SearchRoot[] = defaultRoots,
): Promise<string[]> {
  const others = installed.filter((other) => other.id !== program.id)
  const vendor = vendorName(program)
  const names = folderNames(program)
  const insideNames = namesInsideVendor(program)
  const takenNames = new Set(others.flatMap((other) => [...folderNames(other)]))
  const takenInside = new Set(others.filter((other) => vendorName(other) === vendor).flatMap((other) => [...namesInsideVendor(other)]))
  const takenPaths = others
    .flatMap((other) => [other.location, other.icon, /^"?([a-z]:\\.+?\.exe)/i.exec(other.uninstall)?.[1] ?? ''])
    .map((file) => `${path.normalize(unquote(file)).toLowerCase()}\\`)
    .filter((file) => /^[a-z]:\\./.test(file))

  const found: string[] = []
  const consider = (dir: string, entry: Dirent, wanted: Set<string>, taken: Set<string>, shortcuts: boolean) => {
    const shortcut = shortcuts && entry.isFile() && /\.(lnk|url)$/i.test(entry.name)
    // A link is neither a folder nor a file here, so what it points to is never touched.
    if (!entry.isDirectory() && !shortcut) return
    const name = simplify(shortcut ? entry.name.replace(/\.\w+$/, '') : entry.name)
    // Many programs keep downloaded updates in "<name>-updater".
    const base = wanted.has(name) ? name : name.replace(/updater$/, '')
    if (!wanted.has(base) || taken.has(base) || sharedNames.has(base)) return
    const file = path.join(dir, entry.name)
    const inUse = takenPaths.some((taken) => taken.startsWith(`${file.toLowerCase()}\\`))
    if (!inUse) found.push(file)
  }

  // The program may have been installed somewhere else, such as on another drive.
  const parent = path.dirname(path.normalize(unquote(program.location)))
  const everywhere = roots.some(({ dir }) => dir.toLowerCase() === parent.toLowerCase()) ? roots : [...roots, { dir: parent, shortcuts: false }]
  for (const { dir, shortcuts } of everywhere) {
    for (const entry of await list(dir)) {
      const inside = path.join(dir, entry.name)
      const children = vendor && simplify(entry.name) === vendor && entry.isDirectory() ? await list(inside) : []
      // A folder named after the publisher stays when another of its programs keeps something in there.
      if (!children.some((child) => takenInside.has(simplify(child.name)))) consider(dir, entry, names, takenNames, shortcuts)
      if (!found.includes(inside)) {
        for (const child of children) consider(inside, child, insideNames, takenInside, shortcuts)
      }
    }
  }
  return [...new Set(found)]
}

function list(dir: string): Promise<Dirent[]> {
  return path.isAbsolute(dir) ? readdir(dir, { withFileTypes: true }).catch(() => []) : Promise.resolve([])
}
