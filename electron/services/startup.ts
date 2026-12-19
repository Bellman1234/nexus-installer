import type { StartupApp } from '../../src/types/index.ts'
import { hardwareMakers } from './programs.ts'
import { runPowerShell } from './powershell.ts'

/** One place Windows starts something from, as the script reads it. */
export interface StartupEntry {
  everyone: boolean
  /** Where Windows keeps its on and off switch: Run, Run32 or StartupFolder. */
  place: string
  /** The value's name, or the file's name in a Startup folder. */
  name: string
  file: string
  publisher: string
  /** The first byte of Windows' switch, or null when there is none, which means on. */
  state: number | null
}

const approved = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved'

const listScript = `
function Find-File($command) {
  $command = [Environment]::ExpandEnvironmentVariables([string]$command).Trim()
  if ($command -match '^"([^"]+)"') { return $Matches[1] }
  if ($command -match '^(.+?\\.exe)\\b') { return $Matches[1] }
  $command
}
function Read-Entry($everyone, $place, $name, $file) {
  $root = if ($everyone) { [Microsoft.Win32.Registry]::LocalMachine } else { [Microsoft.Win32.Registry]::CurrentUser }
  $switch = $root.OpenSubKey("${approved}\\$place")
  # Assigned straight, because a list that passes through 'if' comes out as loose values.
  $state = $null
  $first = $null
  if ($switch) { $state = $switch.GetValue($name) }
  if ($state -is [byte[]] -and $state.Length) { $first = [int]$state[0] }
  $publisher = try { [string](Get-Item -LiteralPath $file -ErrorAction Stop).VersionInfo.CompanyName } catch { '' }
  [pscustomobject]@{
    everyone = $everyone; place = $place; name = $name; file = [string]$file; publisher = $publisher.Trim()
    state = $first
  }
}
$shell = New-Object -ComObject WScript.Shell
$list = @(
  foreach ($source in @(
    @{ everyone = $false; key = 'Software\\Microsoft\\Windows\\CurrentVersion\\Run'; place = 'Run' },
    @{ everyone = $true; key = 'Software\\Microsoft\\Windows\\CurrentVersion\\Run'; place = 'Run' },
    @{ everyone = $true; key = 'Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'; place = 'Run32' }
  )) {
    $root = if ($source.everyone) { [Microsoft.Win32.Registry]::LocalMachine } else { [Microsoft.Win32.Registry]::CurrentUser }
    $key = $root.OpenSubKey($source.key)
    if (-not $key) { continue }
    foreach ($name in $key.GetValueNames()) {
      if ($name) { Read-Entry $source.everyone $source.place $name (Find-File $key.GetValue($name)) }
    }
  }
  foreach ($folder in @(@{ everyone = $false; dir = [Environment]::GetFolderPath('Startup') }, @{ everyone = $true; dir = [Environment]::GetFolderPath('CommonStartup') })) {
    # Windows gives no path at all for a Startup folder that does not exist.
    if (-not $folder.dir) { continue }
    foreach ($item in Get-ChildItem -LiteralPath $folder.dir -File -ErrorAction SilentlyContinue) {
      if ($item.Name -eq 'desktop.ini') { continue }
      $file = if ($item.Extension -eq '.lnk') { $shell.CreateShortcut($item.FullName).TargetPath } else { $item.FullName }
      Read-Entry $folder.everyone 'StartupFolder' $item.Name $file
    }
  }
)
ConvertTo-Json -Compress -InputObject $list
`

// Windows writes 2 for on and 3 for off. The rest of the 12 bytes is when it was turned off.
const switchScript = `
$bytes = [byte[]]($env:NEXUS_VALUE -split ',')
if ($env:NEXUS_EVERYONE) {
  $hex = ($bytes | ForEach-Object { $_.ToString('X2') }) -join ''
  $arguments = 'add "HKLM\\${approved}\\' + $env:NEXUS_PLACE + '" /v "' + $env:NEXUS_NAME + '" /t REG_BINARY /d ' + $hex + ' /f'
  try { Start-Process reg.exe -ArgumentList $arguments -Verb RunAs -Wait -WindowStyle Hidden } catch { }
} else {
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("${approved}\\$env:NEXUS_PLACE")
  $key.SetValue($env:NEXUS_NAME, $bytes, 'Binary')
  $key.Close()
}
`

/** Windows itself and drivers start this way too. Those stay out of reach, like Protected programs. */
export function isProtectedStartup(entry: StartupEntry): boolean {
  const windows = (process.env.SystemRoot ?? 'C:\\Windows').toLowerCase()
  return (
    entry.file.toLowerCase().startsWith(`${windows}\\`) ||
    /^securityhealth/i.test(entry.name) ||
    hardwareMakers.test(entry.publisher)
  )
}

/** What a person sees: names without the numbers some programs add, and each one only once. */
export function describeStartup(entries: StartupEntry[]): StartupApp[] {
  const apps = entries
    .filter((entry) => !isProtectedStartup(entry))
    .map((entry) => ({
      id: `${entry.everyone ? 'everyone' : 'you'}|${entry.place}|${entry.name}`,
      name: entry.name.replace(/\.(lnk|url)$/i, '').replace(/ - (shortcut|genväg)$/i, '').replace(/\.exe$/i, '').replace(/_[0-9A-F]{16,}$/i, '').trim(),
      publisher: entry.publisher.trim(),
      on: typeof entry.state !== 'number' || entry.state % 2 === 0,
      everyone: entry.everyone,
    }))
  return apps.sort((a, b) => a.name.localeCompare(b.name))
}

/** The 12 bytes Windows keeps for a Startup app's switch. */
export function switchValue(on: boolean, now = new Date()): number[] {
  if (on) return [2, ...Array<number>(11).fill(0)]
  // Windows counts time in 100-nanosecond steps from 1601.
  const time = (BigInt(now.getTime()) + 11644473600000n) * 10000n
  return [3, 0, 0, 0, ...Array.from({ length: 8 }, (_, i) => Number((time >> BigInt(8 * i)) & 0xffn))]
}

async function readEntries(): Promise<StartupEntry[]> {
  return JSON.parse(await runPowerShell(listScript)) as StartupEntry[]
}

export async function listStartupApps(): Promise<StartupApp[]> {
  return describeStartup(await readEntries())
}

/** Turns one on or off. The request is untrusted, so it has to match what Windows lists right now. */
export async function setStartupApp(request: unknown): Promise<StartupApp[]> {
  const { id, on } = (request ?? {}) as { id?: unknown; on?: unknown }
  const entries = await readEntries()
  const entry = entries.find((entry) => !isProtectedStartup(entry) && describeStartup([entry])[0].id === id)
  if (!entry || typeof on !== 'boolean' || entry.name.includes('"')) throw new Error('That app no longer starts with Windows. The list has changed, so try again.')
  await runPowerShell(switchScript, {
    NEXUS_VALUE: switchValue(on).join(','),
    NEXUS_EVERYONE: entry.everyone ? '1' : '',
    NEXUS_PLACE: entry.place,
    NEXUS_NAME: entry.name,
  })
  const apps = await listStartupApps()
  if (apps.find((app) => app.id === id)?.on !== on) {
    throw new Error(entry.everyone ? 'Windows did not save the change, or permission was declined.' : 'Windows did not save the change.')
  }
  return apps
}
