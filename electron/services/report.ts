import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

/** The most a report takes from the log. GitHub refuses an issue longer than 65,536 characters. */
const maxLines = 300

export interface ReportParts {
  nexus: string
  windows: string
  winget: string | null
  /** The newest log file's name and text, or null when NEXUS has not run a queue yet. */
  log: { name: string; text: string } | null
  /** The Windows user name and the PC's name, which never leave the PC. */
  user: string
  pc: string
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Puts <user> and <pc> where the person's names were. Short names are only replaced in folder paths, where they cannot be ordinary words. */
export function hidePerson(text: string, user: string, pc: string): string {
  let hidden = text.replace(new RegExp(`(\\\\Users\\\\)${escape(user)}(?=\\\\|\\b)`, 'gi'), '$1<user>')
  for (const [name, mark] of [[user, '<user>'], [pc, '<pc>']]) {
    if (name.length >= 3) hidden = hidden.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, 'giu'), mark)
  }
  return hidden
}

/** The text a person sees before choosing to copy it. */
export function createReport({ nexus, windows, winget, log, user, pc }: ReportParts): string {
  const lines = log?.text.trimEnd().split(/\r?\n/) ?? []
  const shown = lines.slice(-maxLines)
  return hidePerson(
    [
      `NEXUS Installer ${nexus}`,
      `Windows ${windows}`,
      `winget ${winget ?? 'not found'}`,
      '',
      log ? `Log ${log.name}` : 'No log yet.',
      ...(lines.length > shown.length ? [`(The first ${lines.length - shown.length} lines are left out.)`] : []),
      ...shown,
    ].join('\n'),
    user,
    pc,
  )
}

/** The newest log NEXUS wrote, by the time in its name. */
export async function readNewestLog(dir: string): Promise<{ name: string; text: string } | null> {
  const names = (await readdir(dir).catch(() => [])).filter((name) => /^nexus-(install|uninstall)_[\d_-]+\.log$/.test(name))
  const name = names.sort((a, b) => a.slice(a.indexOf('_')).localeCompare(b.slice(b.indexOf('_')))).at(-1)
  return name ? { name, text: await readFile(path.join(dir, name), 'utf8') } : null
}
