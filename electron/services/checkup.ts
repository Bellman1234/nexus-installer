import type { CheckResult } from '../../src/types/index.ts'
import { runPowerShell } from './powershell.ts'

/** What Windows says about this PC. A part it cannot answer is left empty. */
export interface Readings {
  /** Refresh rates in Hz, now and the highest at the same resolution. */
  displays: { now: number; most: number }[]
  /** Speeds in MHz, now and what the memory reports it can do. */
  memory: { bytes: number; now: number; most: number }[]
  graphics: { name: string; date: string | null }[]
  /** Only NVIDIA's driver answers this without administrator permission. */
  temperature: { name: string; celsius: number } | null
  /** Which graphics card each display is plugged into. Null when Windows could not say. */
  cable: { desktop: boolean; displays: string[] } | null
}

// The numbers are places in Windows' DEVMODEW structure: its size, the width, the height and the refresh rate.
const readingsScript = `
$displays = @(try {
  Add-Type -AssemblyName System.Windows.Forms
  $windows = Add-Type -PassThru -Namespace Nexus -Name Screens -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool EnumDisplaySettingsW(string device, int mode, byte[] answer);'
  foreach ($screen in [System.Windows.Forms.Screen]::AllScreens) {
    $mode = New-Object byte[] 220
    $mode[68] = 220
    if (-not $windows::EnumDisplaySettingsW($screen.DeviceName, -1, $mode)) { continue }
    $size = [BitConverter]::ToInt64($mode, 172)
    $now = $most = [BitConverter]::ToInt32($mode, 184)
    for ($i = 0; $windows::EnumDisplaySettingsW($screen.DeviceName, $i, $mode); $i++) {
      if ([BitConverter]::ToInt64($mode, 172) -eq $size) { $most = [Math]::Max($most, [BitConverter]::ToInt32($mode, 184)) }
    }
    @{ now = $now; most = $most }
  }
} catch { })
$memory = @(try {
  foreach ($stick in Get-CimInstance Win32_PhysicalMemory) {
    @{ bytes = $stick.Capacity; now = [int]$stick.ConfiguredClockSpeed; most = [int]$stick.Speed }
  }
} catch { })
$graphics = @(try {
  foreach ($card in Get-CimInstance Win32_VideoController) {
    @{ name = $card.Name; date = $(if ($card.DriverDate) { $card.DriverDate.ToUniversalTime().ToString('yyyy-MM-dd') }) }
  }
} catch { })
# PowerShell would pass $null as empty text, which Windows takes for a display's name.
# The numbers are places in Windows' DISPLAY_DEVICEW structure: its size, the card's name and whether a display uses it.
$cable = try {
  $devices = Add-Type -PassThru -Namespace Nexus -Name Cards -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool EnumDisplayDevicesW(string device, int index, byte[] answer, int flags);'
  $answer = New-Object byte[] 840
  $answer[0] = 0x48; $answer[1] = 0x03
  $plugged = @(for ($i = 0; $devices::EnumDisplayDevicesW([NullString]::Value, $i, $answer, 0); $i++) {
    if ([BitConverter]::ToInt32($answer, 324) -band 1) { [Text.Encoding]::Unicode.GetString($answer, 68, 256).TrimEnd([char]0) }
  })
  # Portable cases, as Windows numbers them. A battery also gives a laptop away.
  $portable = @(Get-CimInstance Win32_SystemEnclosure).ChassisTypes | Where-Object { $_ -in 8, 9, 10, 11, 12, 14, 30, 31, 32 }
  @{ desktop = -not $portable -and -not (Get-CimInstance Win32_Battery); displays = $plugged }
} catch { }
$temperature = try {
  $answer = & "$env:SystemRoot\\System32\\nvidia-smi.exe" '--query-gpu=name,temperature.gpu' '--format=csv,noheader' | Select-Object -First 1
  if ($answer -match '^(.+), (\\d+)$') { @{ name = $Matches[1]; celsius = [int]$Matches[2] } }
} catch { }
ConvertTo-Json -Compress -Depth 3 -InputObject @{ displays = $displays; memory = $memory; graphics = $graphics; temperature = $temperature; cable = $cable }
`

/** Looks for what can slow games down. Changes nothing. */
export async function runCheckup(): Promise<CheckResult[]> {
  const results = judge(JSON.parse(await runPowerShell(readingsScript)) as Readings)
  if (results.length === 0) throw new Error('Windows did not answer any of the questions. Try again.')
  return results
}

const listed = new Intl.ListFormat('en')
// Intel's own cards are called Arc A or B, while Arc alone is processor graphics.
const separateCard = /nvidia|radeon(\(tm\))? (rx|pro)|arc(\(tm\))? [ab]\d/i
const shortName = (card: string) => card.replace(/\((R|TM)\)/gi, '').replace(/^NVIDIA /i, '')

/** Turns the readings into answers. Leaves out what is unknown, rather than guessing. */
export function judge({ displays, memory, graphics, temperature, cable }: Readings, now = new Date()): CheckResult[] {
  const results: CheckResult[] = []

  // Windows may call 60 Hz 59, so one less is not slow. 0 and 1 mean that it does not know.
  const screens = displays.filter((display) => display.now > 1)
  const slow = screens.filter((display) => display.now < display.most - 1)
  if (slow.length > 0) {
    const rates = slow.map((display) => `${display.now} Hz, but it can show ${display.most} Hz`)
    const start = screens.length > 1 ? 'One display is at' : 'Your display is at'
    results.push({
      id: 'displays',
      good: false,
      result: 'Below full speed',
      detail: slow.length > 1 ? `${slow.length} displays can go up to ${listed.format(slow.map(({ most }) => `${most} Hz`))}` : `${start} ${rates[0]}`,
    })
  } else if (screens.length > 0) {
    const rates = listed.format(screens.map((display) => `${display.now} Hz`))
    results.push({
      id: 'displays',
      good: true,
      result: 'Full speed',
      detail: `${rates}, the most your ${screens.length > 1 ? 'displays' : 'display'} can show at this resolution`,
    })
  }

  // Processor graphics on a desktop only matters when a separate card is there to be used instead.
  const separate = graphics.find(({ name }) => separateCard.test(name))?.name
  const onBoard = (name: string) => !separateCard.test(name) && /intel|amd|radeon/i.test(name)
  const board = graphics.find(({ name }) => onBoard(name))?.name
  if (cable?.desktop && separate && board && cable.displays.length > 0) {
    const good = !cable.displays.some(onBoard)
    results.push({
      id: 'cable',
      good,
      result: good ? 'Graphics card' : 'Wrong port',
      detail: good
        ? `${cable.displays.length > 1 ? 'Your displays are' : 'Your display is'} plugged into the ${shortName(separate)}`
        : `A display is plugged into the motherboard, which makes games slower. Move its cable to the ${shortName(separate)}.`,
    })
  }

  const sticks = memory.filter((stick) => stick.now > 0 && stick.most > 0)
  if (sticks.length > 0) {
    const size = `${Math.round(memory.reduce((sum, { bytes }) => sum + bytes, 0) / 2 ** 30)} GB`
    const speed = Math.min(...sticks.map((stick) => stick.now))
    // Mixed sticks all run at the speed of the slowest one.
    const most = Math.min(...sticks.map((stick) => stick.most))
    // Some memory hides its highest speed until XMP is on, so this never promises that nothing faster exists.
    const good = speed >= most - 10
    results.push({
      id: 'memory',
      good,
      result: good ? `${speed} MHz` : 'Below full speed',
      detail: good ? `${size}, at the speed it reports` : `${size} at ${speed} MHz of ${most}. Turn on XMP or EXPO in your BIOS to get the rest.`,
    })
  }

  // A laptop often has two. Games use the separate one.
  const card = [/^NVIDIA/i, /^(AMD|Radeon)/i, /^Intel/i].map((maker) => graphics.find(({ name }) => maker.test(name))).find(Boolean)
  if (card?.date) {
    const date = new Date(card.date)
    const months = Math.max(0, Math.floor((now.getTime() - date.getTime()) / (30.44 * 864e5)))
    const good = months < 3
    const day = date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    results.push({
      id: 'driver',
      good,
      result: months === 0 ? 'Recent' : `${months} ${months === 1 ? 'month' : 'months'} old`,
      detail: `${shortName(card.name)}, from ${day}.${good ? '' : ' A newer one can help in new games.'}`,
    })
  }

  if (temperature) {
    const good = temperature.celsius < 83
    results.push({
      id: 'temperature',
      good,
      result: `${temperature.celsius} °C`,
      detail: `${shortName(temperature.name)}, right now. ${good ? 'Check again right after a game.' : 'This hot, it may slow itself down. Clean out dust and check the fans.'}`,
    })
  }
  return results
}
