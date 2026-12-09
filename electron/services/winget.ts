import { spawn } from 'node:child_process'
import path from 'node:path'

/** Splits winget's output into readable lines. Spinners and progress bars, which some versions print, are left out. */
export function createLineReader(onLine: (line: string) => void) {
  let pending = ''
  const emit = (raw: string) => {
    const line = raw.trim()
    if (line && !/^[-\\|/\s]+$/.test(line) && !/[█▒]/.test(line)) onLine(line)
  }
  return {
    push(chunk: string) {
      const parts = (pending + chunk).split(/[\r\n\b]+/)
      pending = parts.pop()!
      parts.forEach(emit)
    },
    end() {
      emit(pending)
      pending = ''
    },
  }
}

// The full path stops another winget.exe on PATH from being picked up.
export const wingetExe = path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WindowsApps', 'winget.exe')

/** Runs winget without a shell. Rejects only when winget itself cannot start. */
export function runWinget(
  args: string[],
  onLine: (line: string) => void = () => {},
  signal?: AbortSignal,
): Promise<{ code: number; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(wingetExe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    signal?.addEventListener('abort', () => child.kill(), { once: true })
    const reader = createLineReader(onLine)
    let output = ''
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8')
      stream.on('data', (chunk: string) => {
        output += chunk
        reader.push(chunk)
      })
    }
    child.on('error', reject)
    child.on('close', (code) => {
      reader.end()
      resolve({ code: (code ?? 1) >>> 0, output })
    })
  })
}

export async function wingetVersion(): Promise<string | null> {
  try {
    const { code, output } = await runWinget(['--version'])
    return code === 0 ? output.trim() : null
  } catch {
    return null
  }
}

/** Finds one ID in `winget upgrade` output. The newest version is the last column in every Windows language. */
export function parseUpgrade(output: string, wingetId: string): string | null {
  for (const line of output.split(/[\r\n]+/)) {
    const columns = line.trim().split(/\s+/)
    const index = columns.indexOf(wingetId, 1)
    if (index > 0 && columns.length >= index + 3) return columns[columns.length - 1]
  }
  return null
}
