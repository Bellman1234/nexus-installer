import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { setTimeout as delay } from 'node:timers/promises'
import { planFor } from '../../src/data/applications.ts'
import type { Application, DirectDownload, InstalledInfo } from '../../src/types/index.ts'
import { detectInstalled, expandEnv } from './detection.ts'
import { runPowerShell } from './powershell.ts'
import type { Outcome, WorkHooks } from './queue.ts'
import { runWinget } from './winget.ts'

/** winget exit codes worth explaining. Names and meanings come from `winget error <code>`. */
const outcomes: Record<number, Outcome> = {
  0x00000000: { status: 'success' },
  0x8a150109: { status: 'success', message: 'Restart your PC to finish the installation.' },
  0x8a15010b: { status: 'success', message: 'Your PC will restart to finish the installation.' },
  0x8a15002b: { status: 'skipped', message: 'Already up to date.' },
  0x8a150061: { status: 'skipped', message: 'Already installed.' },
  0x8a15010d: { status: 'skipped', message: 'Another version is already installed.' },
  0x8a15010e: { status: 'skipped', message: 'A newer version is already installed.' },
  0x8a150008: { status: 'failed', message: 'The download failed. Check your internet connection, then retry.' },
  0x8a150010: { status: 'failed', message: 'There is no installer for this version of Windows.' },
  0x8a150011: {
    status: 'failed',
    message: "The download did not match the publisher's checksum, so it was not run. Try again later.",
  },
  0x8a150014: { status: 'failed', message: 'winget could not find this application.' },
  0x8a150019: { status: 'failed', message: 'This needs administrator permission.' },
  0x8a15003a: { status: 'failed', message: 'Blocked by a policy on this PC.' },
  0x8a150056: { status: 'failed', message: 'This cannot be installed while NEXUS runs as administrator.' },
  0x8a150101: { status: 'failed', message: 'The application is running. Close it, then retry.' },
  0x8a150102: { status: 'failed', message: 'Another installation is running. Wait for it to finish, then retry.' },
  0x8a150103: { status: 'failed', message: 'Some files are in use. Close the application, then retry.' },
  0x8a150104: { status: 'failed', message: 'Something this application depends on is missing.' },
  0x8a150105: { status: 'failed', message: 'The disk is full. Free up some space, then retry.' },
  0x8a150107: { status: 'failed', message: 'There is no internet connection. Connect, then retry.' },
  0x8a15010a: { status: 'failed', message: 'Restart your PC, then retry.' },
  0x8a15010c: { status: 'failed', message: 'The installation was cancelled.' },
  0x8a15010f: { status: 'failed', message: "Blocked by your organization's policies." },
  0x800704c7: { status: 'failed', message: 'Permission was declined in the Windows prompt.' },
}

export function explainExitCode(code: number): Outcome {
  return (
    outcomes[code] ?? {
      status: 'failed',
      message: `The installer reported a problem (code 0x${code.toString(16)}). The log has details.`,
    }
  )
}

export function installArgs(app: Application): string[] {
  return [
    'install', '--id', app.wingetId, '--exact', '--source', app.source ?? 'winget', '--silent', '--no-upgrade',
    '--disable-interactivity', '--accept-package-agreements', '--accept-source-agreements',
    ...(app.location ? ['--location', expandEnv(app.location)] : []),
  ]
}

export function updateArgs(wingetId: string): string[] {
  return [
    'upgrade', '--id', wingetId, '--exact', '--source', 'winget', '--silent',
    '--disable-interactivity', '--accept-package-agreements', '--accept-source-agreements',
  ]
}

/** How long a download may go without a single new byte before NEXUS gives up on it. */
export const stallMs = 120_000
const stalled = 'The download stopped. Use Retry Failed to try again.'

/** GitHub hands its release files over from these hosts. */
const githubFiles = /^https:\/\/(release-assets|objects)\.githubusercontent\.com\//

/** True when an address belongs to the application's publisher. Pass redirected for where a download ended up. */
export function isOfficial(app: Application, url: string, redirected = false): boolean {
  const { href } = new URL(url)
  return (app.sources ?? []).some(
    (source) =>
      href.startsWith(source) || (redirected && source.startsWith('https://github.com/') && githubFiles.test(href)),
  )
}

function refuse(app: Application, url: string): Outcome {
  const { hostname } = new URL(url)
  return { status: 'failed', message: `The download would come from ${hostname}, not from ${app.publisher}, so it was stopped.` }
}

/** Installers NEXUS downloaded for winget, by application. winget deletes each one after installing it. */
const fetched = new Map<string, string>()

export async function installApplication(
  app: Application,
  existing: InstalledInfo | undefined,
  hooks: WorkHooks,
): Promise<Outcome> {
  if (planFor(app, existing) === 'none') {
    return { status: 'skipped', message: `Already installed. ${app.name} handles its own updates.` }
  }
  if (app.direct) return installDirect(app, app.direct, hooks)

  // The Store downloads and installs in one step, without saying which it is doing.
  hooks.onProgress(app.source === 'msstore' || fetched.has(app.id) ? 'installing' : 'downloading', null)
  const winget = new AbortController()
  let refused: Outcome | undefined
  let stopWatching: (() => void) | undefined
  try {
    const { code } = await runWinget(existing?.wingetId ? updateArgs(existing.wingetId) : installArgs(app), (line) => {
      hooks.onLine(line)
      const wasDownloading = stopWatching !== undefined
      stopWatching?.()
      stopWatching = undefined
      const url = downloadUrl(line)
      if (url && !isOfficial(app, url)) {
        refused = refuse(app, url)
        winget.abort()
      } else if (url) {
        stopWatching = watchDownload(
          existing?.wingetId ?? app.wingetId,
          url,
          (percent) => hooks.onProgress('downloading', percent),
          () => winget.abort(),
        )
      } else if (wasDownloading) {
        // The next line only comes once the file is complete and its checksum has been verified.
        hooks.onProgress('installing', null)
      }
    }, winget.signal)
    if (refused) return refused
    return winget.signal.aborted ? { status: 'failed', message: stalled } : explainExitCode(code)
  } finally {
    stopWatching?.()
  }
}

/**
 * Downloads an installer in one request, from the address and with the checksum winget has for it, and leaves it where
 * winget looks before downloading anything itself. winget then checks it again and installs it as usual. Some servers
 * refuse the many small requests of winget's own download, and this way the next application can download while
 * another one installs. Returns an outcome only when the application cannot be installed now.
 */
export async function prepareInstall(app: Application, existing: InstalledInfo | undefined, hooks: WorkHooks): Promise<Outcome | null> {
  if (planFor(app, existing) === 'none' || app.direct || app.source === 'msstore') return null
  const wingetId = existing?.wingetId ?? app.wingetId
  const { code, output } = await runWinget([
    'show', '--id', wingetId, '--exact', '--source', 'winget', '--disable-interactivity', '--accept-source-agreements',
  ])
  const installer = parseInstaller(output)
  const plain = (version: string) => version.replace(/(\.0)+$/, '')
  if (!installer) {
    return code ? explainExitCode(code) : { status: 'failed', message: 'NEXUS could not check where this download comes from.' }
  }
  // An application that is up to date needs nothing.
  if (existing?.version && plain(existing.version) === plain(installer.version)) return null
  if (!isOfficial(app, installer.url)) return refuse(app, installer.url)

  hooks.onLine(`Downloading ${installer.url}`)
  const dir = path.join(os.tmpdir(), 'WinGet', `${wingetId}.${installer.version}`)
  const file = path.join(dir, installer.sha256)
  await mkdir(dir, { recursive: true })
  try {
    const response = await fetch(installer.url)
    if (!isOfficial(app, response.url, true)) {
      await response.body?.cancel()
      return refuse(app, response.url)
    }
    if (response.status === 429) {
      await response.body?.cancel()
      return { status: 'failed', message: 'The download server is limiting this connection. Wait a few minutes, then retry.' }
    }
    await saveDownload(response, file, (percent) => hooks.onProgress('downloading', percent))
  } catch (error) {
    await rm(file, { force: true })
    const message = error instanceof Error ? error.message : String(error)
    if (message === stalled) return { status: 'failed', message }
    // winget may still get through, for example behind a proxy that only Windows knows about.
    // shortcut: winget does not say if that address passes it on, stop here instead if another publisher turns to mirrors
    hooks.onLine(`NEXUS could not download it (${message}), so winget will try.`)
    return null
  }
  const hash = createHash('sha256')
  await pipeline(createReadStream(file), hash)
  if (hash.digest('hex') !== installer.sha256) {
    await rm(file, { force: true })
    return outcomes[0x8a150011]
  }
  fetched.set(app.id, file)
  return null
}

/** Deletes what NEXUS downloaded and winget did not use, for example after the queue was stopped. */
export async function removeFetched(): Promise<void> {
  await Promise.all([...fetched.values()].map((file) => rm(file, { force: true }).catch(() => {})))
  fetched.clear()
}

/** Reads `winget show` by position and shape, because its labels follow the Windows language. */
export function parseInstaller(output: string): { version: string; url: string; sha256: string } | null {
  const version = /\]\s*\n[^:：\n]+[:：]\s*([\w.+-]+)\s*\n/.exec(output)?.[1]
  const file = /(https:\/\/\S+)\s*\n[^\n]*\b([0-9a-f]{64})\b/i.exec(output)
  return version && file ? { version, url: file[1], sha256: file[2].toLowerCase() } : null
}

/** Picks the address out of winget's "Downloading <address>" line, whatever the Windows language. */
export function downloadUrl(line: string): string | null {
  return /^[^:]+\s(https:\/\/\S+)$/.exec(line)?.[1] ?? null
}

/**
 * Measures a winget download. winget reports no progress to other programs, so this compares
 * the growing file with the size the server gives. Returns a function that stops it.
 */
export function watchDownload(
  wingetId: string,
  url: string,
  onPercent: (percent: number | null) => void,
  onStall: () => void,
  limit = stallMs,
): () => void {
  const root = path.join(os.tmpdir(), 'WinGet')
  let stopped = false
  const watch = async () => {
    onPercent(null)
    // Without a size there is simply no percentage. The installation does not depend on it.
    const total = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000) }).then(
      (response) => (response.ok ? Number(response.headers.get('content-length')) : 0),
      () => 0,
    )
    let last = -1
    let since = Date.now()
    while (!stopped) {
      const received = await downloadedBytes(root, wingetId)
      if (received !== last) [last, since] = [received, Date.now()]
      else if (Date.now() - since > limit) return onStall()
      if (!stopped && total > 0 && received > 0) onPercent(Math.min(100, Math.round((received / total) * 100)))
      await delay(250)
    }
  }
  watch().catch(() => {})
  return () => {
    stopped = true
  }
}

/** Size of the newest file winget is downloading for a package. Its folders are named <id>.<version>. */
async function downloadedBytes(root: string, wingetId: string): Promise<number> {
  let newest = { mtimeMs: 0, size: 0 }
  const folders = await readdir(root).catch(() => [])
  for (const folder of folders.filter((name) => name.startsWith(`${wingetId}.`))) {
    for (const file of await readdir(path.join(root, folder)).catch(() => [])) {
      const info = await stat(path.join(root, folder, file)).catch(() => null)
      if (info?.isFile() && info.mtimeMs > newest.mtimeMs) newest = info
    }
  }
  return newest.size
}

async function installDirect(app: Application, direct: DirectDownload, hooks: WorkHooks): Promise<Outcome> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'nexus-install-'))
  try {
    const file = path.join(dir, direct.fileName)
    hooks.onLine(`Downloading ${direct.url}`)
    await downloadVerified(direct, file, (percent) => hooks.onProgress('downloading', percent))
    hooks.onLine(`Digital signature is valid: ${direct.signer}`)
    hooks.onProgress('installing', null)
    const code = await new Promise<number>((resolve, reject) => {
      const child = spawn(file, direct.args, { stdio: 'ignore' })
      child.on('error', reject)
      child.on('close', (exit) => resolve(exit ?? 1))
    })
    hooks.onLine(`The installer closed with code ${code}`)
    // The exit code is undocumented, so success means the application can be found afterwards.
    for (let attempt = 0; attempt < 5; attempt++) {
      if ((await detectInstalled())[app.id]) return { status: 'success' }
      await delay(4000)
    }
    return { status: 'failed', message: `${app.name} was not found after its installer closed.` }
  } finally {
    // The installer can hold its own file open for a moment.
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 }).catch(() => {})
  }
}

/** Downloads an installer, and throws unless it comes from the expected host and signer. */
export async function downloadVerified(
  direct: DirectDownload,
  file: string,
  onPercent: (percent: number | null) => void,
): Promise<void> {
  const response = await fetch(direct.url)
  const source = new URL(response.url)
  if (source.protocol !== 'https:' || !direct.hosts.includes(source.hostname)) {
    await response.body?.cancel()
    throw new Error(`The download came from an unexpected address: ${source.hostname}`)
  }
  await saveDownload(response, file, onPercent)

  const signer = await readSigner(file)
  if (signer !== direct.signer) {
    throw new Error(`The download is not signed by ${direct.signer}, so it was not run`)
  }
}

export async function saveDownload(
  response: Response,
  file: string,
  onPercent: (percent: number | null) => void,
  limit = stallMs,
): Promise<void> {
  if (!response.ok || !response.body) throw new Error(`The download failed (HTTP ${response.status})`)
  const total = Number(response.headers.get('content-length'))
  let received = 0
  onPercent(total ? 0 : null)
  const idle = new AbortController()
  let timer = setTimeout(() => idle.abort(), limit)
  try {
    await pipeline(
      // Only a Node stream lets the timeout below interrupt a read that is waiting for the server.
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>),
      async function* (chunks: AsyncIterable<Uint8Array>) {
        for await (const chunk of chunks) {
          clearTimeout(timer)
          timer = setTimeout(() => idle.abort(), limit)
          received += chunk.length
          if (total) onPercent(Math.min(100, Math.round((received / total) * 100)))
          yield chunk
        }
      },
      createWriteStream(file),
      { signal: idle.signal },
    )
  } catch (error) {
    throw idle.signal.aborted ? new Error(stalled) : error
  } finally {
    clearTimeout(timer)
  }
}

/** The name on a file's digital signature, or null when the signature is missing or invalid. */
export async function readSigner(file: string): Promise<string | null> {
  const script =
    '$s = Get-AuthenticodeSignature -LiteralPath $env:NEXUS_FILE; ' +
    "if ($s.Status -eq 'Valid') { $s.SignerCertificate.GetNameInfo('SimpleName', $false) }"
  return (await runPowerShell(script, { NEXUS_FILE: file })) || null
}
