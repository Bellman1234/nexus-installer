import { createHash, verify } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import type { NexusUpdate } from '../../src/types/index.ts'
import { saveDownload } from './installer.ts'
import { runPowerShell } from './powershell.ts'

export const repository = 'Bellman1234/nexus-installer'
/** Only updates signed with the matching private key are accepted, so a stolen GitHub account is not enough to send one out. */
const publicKey = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAtGwXWTBMdR2/U9Eo4ogn2XhOuk+b+hygwN6wnUnge+w=
-----END PUBLIC KEY-----`

export interface Release extends NexusUpdate {
  sha256: string
  size: number
}

/** Compares versions such as 1.10.0 and 1.9.2. */
export function isNewer(version: string, current: string): boolean {
  const [a, b] = [version, current].map((text) => text.split('.').map(Number))
  const index = a.findIndex((part, position) => part !== b[position])
  return index >= 0 && a[index] > b[index]
}

/** Reads latest.json, and throws unless NEXUS's own key signed it. */
export function readRelease(text: string, key = publicKey): Release {
  const { manifest, signature } = JSON.parse(text) as { manifest: unknown; signature: unknown }
  if (
    typeof manifest !== 'string' ||
    typeof signature !== 'string' ||
    !verify(null, Buffer.from(manifest), key, Buffer.from(signature, 'base64'))
  ) {
    throw new Error('The update is not signed by NEXUS, so it was not used')
  }
  const release = JSON.parse(manifest) as Release
  // The version becomes part of the download address.
  if (!/^\d+\.\d+\.\d+$/.test(release.version)) throw new Error('The update has an invalid version')
  return release
}

/** The newest release on GitHub, or null when this version is already the newest. */
export async function findUpdate(current: string): Promise<Release | null> {
  const response = await fetch(`https://github.com/${repository}/releases/latest/download/latest.json`, {
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`GitHub answered with HTTP ${response.status}`)
  const release = readRelease(await response.text())
  return isNewer(release.version, current) ? release : null
}

/** Downloads a release beside the running file, and throws unless it is exactly the signed one. */
export async function downloadUpdate(release: Release, target: string, onPercent: (percent: number | null) => void): Promise<void> {
  const file = `${target}.new`
  try {
    const response = await fetch(`https://github.com/${repository}/releases/download/v${release.version}/NEXUS-Installer.exe`)
    await saveDownload(response, file, onPercent)
    const bytes = await readFile(file)
    if (bytes.length !== release.size || createHash('sha256').update(bytes).digest('hex') !== release.sha256) {
      throw new Error('The downloaded update is damaged, so it was not used. Try again.')
    }
  } catch (error) {
    await rm(file, { force: true }).catch(() => {})
    throw error
  }
}

// Windows locks NEXUS-Installer.exe until NEXUS has closed, so this waits for that. If the new file cannot take its place, the old one goes back.
const swapScript = `
$target = $env:NEXUS_TARGET
$moved = $false
for ($try = 0; $try -lt 120 -and -not $moved; $try++) {
  Start-Sleep -Milliseconds 500
  try {
    [IO.File]::Delete("$target.old")
    [IO.File]::Move($target, "$target.old")
    $moved = $true
  } catch { }
}
if ($moved) {
  try { [IO.File]::Move("$target.new", $target) } catch { [IO.File]::Move("$target.old", $target) }
}
Start-Process -FilePath $target
`

/** Puts a downloaded update in place once NEXUS has closed, and opens it. Quit right after this. */
export async function swapAfterExit(target: string): Promise<void> {
  // Windows ends the processes NEXUS started when NEXUS closes, but not the ones those started. So this one starts the one that waits.
  await runPowerShell(
    "Start-Process -WindowStyle Hidden -FilePath (Join-Path $PSHOME 'powershell.exe') " +
      "-ArgumentList '-NoProfile -NonInteractive -Command Invoke-Expression $env:NEXUS_SCRIPT'",
    { NEXUS_SCRIPT: swapScript, NEXUS_TARGET: target },
  )
}

/** Removes what an earlier update left beside the file. */
export async function cleanUpAfterUpdate(target: string): Promise<void> {
  for (const file of [`${target}.old`, `${target}.new`]) await rm(file, { force: true }).catch(() => {})
}
