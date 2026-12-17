import type { WindowsSetting } from '../../src/types/index.ts'
import { runPowerShell } from './powershell.ts'

const content = 'ContentDeliveryManager'
const explorer = 'Explorer\\Advanced'

/** Each one belongs to the person signed in, needs no administrator, and also has a switch in Windows' own settings. */
const switches: (Omit<WindowsSetting, 'on'> & { key: string; values: string[] })[] = [
  {
    id: 'start',
    name: 'Suggestions in Start',
    description: 'Windows recommends apps, tips and websites there.',
    key: explorer,
    values: ['Start_IrisRecommendations'],
  },
  {
    id: 'promoted',
    name: 'Apps that install themselves',
    description: 'Windows adds promoted apps on its own.',
    key: content,
    values: ['SilentInstalledAppsEnabled'],
  },
  {
    id: 'tips',
    name: 'Tips and notifications about Windows',
    description: 'Messages that show Windows features and offers.',
    key: content,
    values: ['SubscribedContent-338389Enabled'],
  },
  {
    id: 'explorer',
    name: 'Offers in File Explorer',
    description: 'Such as banners about OneDrive storage.',
    key: explorer,
    values: ['ShowSyncProviderNotifications'],
  },
  {
    id: 'settings',
    name: 'Suggestions in Settings',
    description: 'Windows shows content it thinks you want to see.',
    key: content,
    values: ['SubscribedContent-338393Enabled', 'SubscribedContent-353694Enabled', 'SubscribedContent-353696Enabled'],
  },
]

// Without the parentheses, Windows PowerShell hands over the whole list as one value.
const registryScript = `
$root = 'Software\\Microsoft\\Windows\\CurrentVersion\\'
foreach ($value in (ConvertFrom-Json $env:NEXUS_WRITE)) {
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($root + $value.key)
  $key.SetValue($value.name, [int]$env:NEXUS_ON, 'DWord')
  $key.Close()
}
$answers = foreach ($value in (ConvertFrom-Json $env:NEXUS_READ)) {
  $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($root + $value.key)
  if ($key -and $key.GetValue($value.name) -eq 0) { $value.name }
}
ConvertTo-Json -Compress -InputObject @($answers)
`

const registryValues = (list: typeof switches) => JSON.stringify(list.flatMap(({ key, values }) => values.map((name) => ({ key, name }))))

/** Windows treats a value that is not there as on, so only those set to 0 count as off. */
export function describeSwitches(off: string[]): WindowsSetting[] {
  return switches.map(({ id, name, description, values }) => ({ id, name, description, on: !values.every((value) => off.includes(value)) }))
}

async function run(write: typeof switches, on: boolean): Promise<WindowsSetting[]> {
  const answer = await runPowerShell(registryScript, {
    NEXUS_WRITE: registryValues(write),
    NEXUS_ON: on ? '1' : '0',
    NEXUS_READ: registryValues(switches),
  })
  return describeSwitches(JSON.parse(answer) as string[])
}

export const listWindowsSettings = () => run([], true)

/** Turns one on or off, and answers with what Windows says afterwards. The request is untrusted. */
export async function setWindowsSetting(request: unknown): Promise<WindowsSetting[]> {
  const { id, on } = (request ?? {}) as { id?: unknown; on?: unknown }
  const wanted = switches.filter((entry) => entry.id === id)
  if (wanted.length === 0 || typeof on !== 'boolean') throw new Error('NEXUS does not know that setting')
  const settings = await run(wanted, on)
  if (settings.find((setting) => setting.id === id)?.on !== on) throw new Error('Windows did not save the change')
  return settings
}
