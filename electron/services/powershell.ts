import { spawn } from 'node:child_process'
import path from 'node:path'

const exe = path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
// Names can hold any letter, and progress bars would end up among the errors.
const preamble =
  "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8\n"

/**
 * Runs a script in Windows PowerShell and returns what it printed. Rejects when it fails.
 * Scripts are constants. Anything that varies goes in through `values`, as environment variables, never into the script text.
 */
export function runPowerShell(script: string, values: Record<string, string> = {}, signal?: AbortSignal): Promise<string> {
  // PowerShell 7 leaves a module path behind that Windows PowerShell cannot use.
  const { PSModulePath: _, ...env } = process.env
  return new Promise((resolve, reject) => {
    const child = spawn(exe, ['-NoProfile', '-NonInteractive', '-Command', preamble + script], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...env, ...values },
    })
    let output = ''
    let problem = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (output += chunk))
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (problem += chunk))
    const stop = () => child.kill()
    signal?.addEventListener('abort', stop, { once: true })
    child.on('error', reject)
    child.on('close', (code) => {
      signal?.removeEventListener('abort', stop)
      if (code === 0) resolve(output.trim())
      else reject(new Error(problem.trim().split(/[\r\n]+/)[0] || 'Windows PowerShell stopped unexpectedly'))
    })
  })
}
