import { access } from 'node:fs/promises'
import path from 'node:path'
import { applications } from '../../src/data/applications.ts'
import type { Application } from '../../src/types/index.ts'
import type { Outcome, WorkHooks } from './queue.ts'
import { runPowerShell } from './powershell.ts'
import { wingetExe } from './winget.ts'

/** One entry from Windows' list of installed programs, or one Store app. */
export interface ProgramEntry {
  /** The registry key, or "Store\" and the full package name. */
  id: string
  name: string
  publisher: string
  version: string
  sizeKb: number
  location: string
  icon: string
  /** The command Windows would run to remove it. Empty for a Store app. */
  uninstall: string
  /** Set for a Store app. */
  storePackage: string
  /** Windows marks it as hidden, not removable, or part of something else. */
  hidden: boolean
}

/** Preinstalled apps, by package name. Each one can be installed again from the Microsoft Store, and Windows works without it. */
const preinstalledApps = [
  'Clipchamp.Clipchamp',
  'Microsoft.BingNews',
  'Microsoft.BingWeather',
  'Microsoft.Copilot',
  'Microsoft.MicrosoftOfficeHub',
  'Microsoft.MicrosoftSolitaireCollection',
  'Microsoft.PowerAutomateDesktop',
  'Microsoft.Todos',
  'Microsoft.WindowsFeedbackHub',
  'Microsoft.ZuneVideo',
  'MicrosoftCorporationII.QuickAssist',
]

const listScript = `
$preinstalled = '${preinstalledApps.join("', '")}'
$roots = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
$list = @(foreach ($root in $roots) {
  foreach ($key in Get-ChildItem -LiteralPath "Registry::$root" -ErrorAction SilentlyContinue) {
    $name = [string]$key.GetValue('DisplayName')
    if (-not $name) { continue }
    $size = $key.GetValue('EstimatedSize')
    [pscustomobject]@{
      id = $key.Name
      name = $name.Trim()
      publisher = ([string]$key.GetValue('Publisher')).Trim()
      version = [string]$key.GetValue('DisplayVersion')
      sizeKb = $(if ($size -is [int]) { $size } else { 0 })
      location = [string]$key.GetValue('InstallLocation')
      icon = [string]$key.GetValue('DisplayIcon')
      uninstall = [string]$key.GetValue('UninstallString')
      storePackage = ''
      hidden = [bool]($key.GetValue('SystemComponent') -eq 1 -or $key.GetValue('NoRemove') -eq 1 -or
        $key.GetValue('ParentKeyName') -or $key.GetValue('ReleaseType') -or -not $key.GetValue('UninstallString'))
    }
  }
})
try {
  $titles = @{}
  foreach ($app in Get-StartApps) {
    if ($app.AppID -match '^(.+)!' -and -not $titles[$Matches[1]]) { $titles[$Matches[1]] = $app.Name }
  }
  $list += @(foreach ($package in Get-AppxPackage) {
    if ($package.IsFramework -or $package.IsResourcePackage) { continue }
    if ($package.Publisher -match 'O=Microsoft Corporation' -and $package.Name -notin $preinstalled) { continue }
    $about = (Get-AppxPackageManifest $package).Package.Properties
    $title = $titles[$package.PackageFamilyName]
    [pscustomobject]@{
      id = 'Store\\' + $package.PackageFullName
      name = [string]$title
      publisher = [string]$about.PublisherDisplayName
      version = [string]$package.Version
      sizeKb = 0
      location = [string]$package.InstallLocation
      icon = [string](Join-Path $package.InstallLocation $about.Logo)
      uninstall = ''
      storePackage = [string]$package.Name
      hidden = [bool]($package.NonRemovable -or $package.SignatureKind -eq 'System' -or -not $title)
    }
  })
} catch {
  # A PC without the Store still has its other programs.
}
ConvertTo-Json -InputObject $list -Compress
`

/** Everything installed on this PC, including what NEXUS never shows. */
export async function readPrograms(): Promise<ProgramEntry[]> {
  return JSON.parse(await runPowerShell(listScript)) as ProgramEntry[]
}

/** Whether a catalog application is this program. */
export function isApplication(app: Application, program: ProgramEntry): boolean {
  return program.storePackage ? program.storePackage === app.storePackage : !!app.displayName?.test(program.name)
}

export const hardwareMakers =
  /^(nvidia|advanced micro devices|amd|intel|realtek|qualcomm|mediatek|broadcom|synaptics|elan|dolby|conexant|asmedia)\b/i
const systemNames =
  /^(microsoft|windows)\b|^cisco (eap-fast|leap|peap) module$|\b(drivers?|chipset|firmware|redistributables?|runtimes?|run time)\b/i

/** It came with Windows, and is the only Microsoft software NEXUS removes. */
export function isPreinstalled(program: ProgramEntry): boolean {
  return preinstalledApps.includes(program.storePackage)
}

/** True for what the PC may need to work. NEXUS neither shows nor removes these. */
export function isProtected(program: ProgramEntry): boolean {
  if (isPreinstalled(program)) return program.hidden
  return (
    program.hidden ||
    /\bmicrosoft\b/i.test(program.publisher) ||
    systemNames.test(program.name) ||
    // Hardware makers mostly publish drivers, so from them only known applications, such as GeForce NOW, get through.
    (hardwareMakers.test(program.publisher) && !applications.some((app) => isApplication(app, program)))
  )
}

/** Turns an untrusted request into programs from a fresh list, and throws on anything else. */
export function resolvePrograms(ids: unknown, programs: ProgramEntry[]): ProgramEntry[] {
  if (!Array.isArray(ids) || ids.length === 0) throw new Error('No programs were selected')
  return [...new Set(ids)].map((id) => {
    const program = programs.find((entry) => entry.id === id)
    if (!program) throw new Error('One of those programs is no longer on this PC. The list has changed, so try again.')
    if (isProtected(program)) throw new Error('That program is protected')
    return program
  })
}

export interface UninstallCommand {
  file: string
  args: string
  /** Windows' own tools do not ask for permission themselves. */
  elevate: boolean
  /** Hands the job to a launcher such as Steam, which keeps running afterwards. */
  launcher: boolean
}

/** Splits a program's uninstall command into a file and its arguments, or returns null when it cannot be trusted to run. */
export function uninstallCommand(program: ProgramEntry): UninstallCommand | null {
  const text = program.uninstall.trim()
  const tool = /^"?(?:[a-z]:\\windows\\(?:system32|syswow64)\\)?(msiexec|rundll32|cmd|winget)(?:\.exe)?"?\s+(.+)$/is.exec(text)
  if (tool) {
    const name = tool[1].toLowerCase()
    const product = name === 'msiexec' && /\{[0-9a-f-]{36}\}/i.exec(tool[2])
    return {
      file: name === 'winget' ? wingetExe : path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', `${name}.exe`),
      // Many entries say /I, which opens a repair menu. /X removes, and /norestart leaves restarting to the person.
      args: product ? `/X${product[0]} /qb /norestart` : tool[2],
      elevate: program.id.startsWith('HKEY_LOCAL_MACHINE') && (name === 'cmd' || name === 'rundll32'),
      launcher: false,
    }
  }
  // Many paths have spaces but no quotes, so an unquoted path ends at the first ".exe".
  const match = /^"([^"]+)"\s*(.*)$/s.exec(text) ?? /^(.+?\.exe)(?:\s+(.*))?$/is.exec(text)
  if (!match || !/^[a-z]:[\\/]/i.test(match[1])) return null
  const args = match[2] ?? ''
  return { file: path.normalize(match[1]), args, elevate: false, launcher: /\w:\/\//.test(args) }
}

// Many uninstallers start a copy of themselves and close at once, so this follows every process that comes from the first one.
const uninstallScript = `
$options = @{ FilePath = $env:NEXUS_FILE; PassThru = $true }
if ($env:NEXUS_ARGS) { $options.ArgumentList = $env:NEXUS_ARGS }
if ($env:NEXUS_ELEVATE) { $options.Verb = 'RunAs' }
$since = (Get-Date).AddSeconds(-1)
$family = @{ [int](Start-Process @options).Id = $true }
$closed = 0
$removed = 0
while ($true) {
  Start-Sleep -Milliseconds 700
  $running = $false
  foreach ($process in Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, CreationDate | Sort-Object CreationDate) {
    if ($process.CreationDate -lt $since) { continue }
    if ($family[[int]$process.ParentProcessId]) { $family[[int]$process.ProcessId] = $true }
    if ($family[[int]$process.ProcessId]) { $running = $true }
  }
  if (Test-Path -LiteralPath "Registry::$env:NEXUS_KEY") {
    $removed = 0
    if ($running -or $env:NEXUS_LAUNCHER) { $closed = 0 } else { $closed++ }
    if ($closed -ge 8) { 'kept'; break }
  } else {
    # Give it a moment to delete its last files, but do not wait for a goodbye page in the browser.
    $removed++
    if ($removed -ge 25 -or ($removed -ge 3 -and -not $running)) { 'removed'; break }
  }
}
`

/** A Broken program: Windows lists it, but the uninstaller it names is gone. */
export async function isBroken(program: ProgramEntry): Promise<boolean> {
  const command = uninstallCommand(program)
  return !!command && !(await access(command.file).then(() => true, () => false))
}

const removeEntryScript = `
reg.exe export $env:NEXUS_KEY $env:NEXUS_COPY /y | Out-Null
if ($LASTEXITCODE) { throw 'NEXUS could not save a copy of it, so nothing was removed.' }
$options = @{ FilePath = 'reg.exe'; ArgumentList = "delete \`"$env:NEXUS_KEY\`" /f"; Wait = $true; WindowStyle = 'Hidden' }
if ($env:NEXUS_KEY -like 'HKEY_LOCAL_MACHINE\\*') { $options.Verb = 'RunAs' }
try { Start-Process @options } catch { }
if (Test-Path -LiteralPath "Registry::$env:NEXUS_KEY") { throw 'Windows did not let NEXUS remove it, or permission was declined.' }
`

/** Takes a program off Windows' list. The copy it saves first puts it back when opened. */
export async function removeFromList(program: ProgramEntry, copy: string): Promise<void> {
  if (!/^HKEY_(LOCAL_MACHINE|CURRENT_USER)\\SOFTWARE\\(WOW6432Node\\)?Microsoft\\Windows\\CurrentVersion\\Uninstall\\[^\\"]+$/i.test(program.id)) {
    throw new Error('NEXUS only removes entries from Windows\' list of programs')
  }
  await runPowerShell(removeEntryScript, { NEXUS_KEY: program.id, NEXUS_COPY: copy })
}

/** Removes one program with its own uninstaller, and waits until Windows no longer lists it. */
export async function uninstallProgram(program: ProgramEntry, hooks: WorkHooks): Promise<Outcome> {
  hooks.onProgress('uninstalling', null)
  if (program.storePackage) {
    await runPowerShell('Remove-AppxPackage -Package $env:NEXUS_PACKAGE', { NEXUS_PACKAGE: program.id.slice('Store\\'.length) })
    return { status: 'success' }
  }
  const command = uninstallCommand(program)
  if (!command) return { status: 'failed', message: 'NEXUS does not recognize the way this program is removed.' }
  if (await isBroken(program)) {
    return { status: 'failed', message: 'Its uninstaller is missing, so NEXUS can only remove it from the list.', broken: true }
  }

  hooks.onLine(`Starting ${command.file} ${command.args}`)
  if (command.launcher) hooks.onMessage('Finish in the launcher that opened.')
  const result = await runPowerShell(
    uninstallScript,
    {
      NEXUS_KEY: program.id,
      NEXUS_FILE: command.file,
      NEXUS_ARGS: command.args,
      NEXUS_ELEVATE: command.elevate ? '1' : '',
      NEXUS_LAUNCHER: command.launcher ? '1' : '',
    },
    hooks.signal,
  ).catch((error: Error) => {
    if (hooks.signal.aborted) return 'skipped'
    hooks.onLine(error.message)
    return 'blocked'
  })
  if (result === 'removed') return { status: 'success' }
  if (result === 'skipped') return { status: 'skipped', message: 'You skipped this one. Its uninstaller may still be open.' }
  if (result === 'blocked') return { status: 'failed', message: 'Its uninstaller could not start, or permission was declined.' }
  return { status: 'failed', message: 'Still on this PC. Its uninstaller closed without removing it.' }
}
