import type { Device, DeviceKind } from '../../src/types/index.ts'
import { runPowerShell } from './powershell.ts'

export interface Hardware {
  /** Names of the graphics cards. */
  graphics: string[]
  /** Connected USB devices. The first name is the device's own, the second is the one Windows gave it. */
  usb: { vendor: string; names: (string | null)[] }[]
}

interface Maker {
  app: string
  name: string
  /** When only some of its devices work with the application. */
  only?: RegExp
}

const hyperX: Maker = {
  app: 'ngenuity',
  name: 'HyperX',
  // What hyperx.com lists for this version. Devices from August 2025 and later need another one.
  only: /hyperx (cloud (flight|alpha(?! 2| air)|stinger(?! 3)|ii|mix)|alloy|pulsefire (?!haste 3|haste 2 pro 4k|saga)|solocast(?! 2)|duocast|quadcast)/i,
}
/** Makers by the number every USB device reports. */
const makers: Record<string, Maker> = {
  // Logitech's office mice and keyboards use another application.
  '046D': { app: 'ghub', name: 'Logitech', only: /lightspeed|powerplay|gaming|\bg ?\d{2,3}\b|\bpro x\b|\bg pro\b/i },
  '1532': { app: 'synapse', name: 'Razer' },
  '1B1C': { app: 'icue', name: 'Corsair' },
  '1038': { app: 'steelseries', name: 'SteelSeries' },
  '0FD9': { app: 'streamdeck', name: 'Elgato', only: /stream deck/i },
  '0951': hyperX,
  '03F0': hyperX,
}

const kinds: [DeviceKind, RegExp][] = [
  ['headset', /headset|headphone|cloud|arctis|kraken|blackshark/i],
  ['keyboard', /keyboard|alloy|blackwidow|huntsman|apex/i],
  ['mouse', /mouse|pulsefire|deathadder|viper|basilisk|rival|aerox/i],
]

// Windows also lists every part of a device, with more text between its number and the backslash.
const hardwareScript = `
$usb = foreach ($device in Get-PnpDevice -PresentOnly -InstanceId 'USB\\VID_*' -ErrorAction SilentlyContinue) {
  if ($device.InstanceId -notmatch '^USB.VID_(${Object.keys(makers).join('|')})&PID_[0-9A-F]{4}\\\\') { continue }
  $vendor = $Matches[1]
  if ($device.Service -in 'USBSTOR', 'UASPStor') { continue }
  $own = (Get-PnpDeviceProperty -InstanceId $device.InstanceId -KeyName DEVPKEY_Device_BusReportedDeviceDesc -ErrorAction SilentlyContinue).Data
  [pscustomobject]@{ vendor = $vendor; names = @($own, $device.FriendlyName) }
}
$graphics = (Get-CimInstance Win32_VideoController).Name
ConvertTo-Json -Compress -Depth 3 -InputObject @{ graphics = @($graphics); usb = @($usb) }
`

/** Hardware on this PC that an application in the catalog belongs to. */
export async function findDevices(): Promise<Device[]> {
  return matchDevices(JSON.parse(await runPowerShell(hardwareScript)) as Hardware)
}

/** Names a device only when it is sure which application it needs. Each application comes up once. */
export function matchDevices({ graphics, usb }: Hardware): Device[] {
  const found = new Map<string, Device>()
  const add = (app: string, kind: DeviceKind, name: string) => {
    const known = found.get(app)
    if (!known) found.set(app, { app, kind, name })
    else if (!known.name.includes(name)) known.name += `, ${name}`
  }
  for (const card of graphics) {
    if (/^NVIDIA (GeForce|RTX)/i.test(card)) add('nvidia', 'graphics', card.replace(/^NVIDIA /i, ''))
  }
  for (const { vendor, names } of usb) {
    const maker = makers[vendor]
    if (!maker) continue
    const name = names.find((name) =>
      name && (maker.only ? maker.only.test(name) : !/^(usb|hid)\b|composite|input device/i.test(name)),
    )
    if (!name && maker.only) continue
    const full = name ? (name.toLowerCase().startsWith(maker.name.toLowerCase()) ? name : `${maker.name} ${name}`) : `${maker.name} device`
    add(maker.app, kinds.find(([, words]) => words.test(full))?.[0] ?? 'other', full.trim())
  }
  return [...found.values()]
}
