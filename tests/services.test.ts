import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { judge, type Readings } from '../electron/services/checkup.ts'
import { addFromPrograms, matchInstalled } from '../electron/services/detection.ts'
import { matchDevices } from '../electron/services/devices.ts'
import { createReport, hidePerson } from '../electron/services/report.ts'
import { describeStartup, isProtectedStartup, listStartupApps, setStartupApp, switchValue, type StartupEntry } from '../electron/services/startup.ts'
import {
  downloadUrl, explainExitCode, installApplication, installArgs, isOfficial, parseInstaller, saveDownload, watchDownload,
} from '../electron/services/installer.ts'
import { findLeftovers } from '../electron/services/leftovers.ts'
import {
  isBroken, isPreinstalled, isProtected, resolvePrograms, uninstallCommand, uninstallProgram, type ProgramEntry,
} from '../electron/services/programs.ts'
import { Queue, resolveApplications, type Outcome } from '../electron/services/queue.ts'
import { planShortcut } from '../electron/services/shortcut.ts'
import { createList, readList } from '../electron/services/software-list.ts'
import { cleanStored } from '../electron/services/storage.ts'
import { isNewer, readRelease } from '../electron/services/updater.ts'
import { describeSwitches, listWindowsSettings, setWindowsSetting } from '../electron/services/windows-settings.ts'
import { createLineReader, parseUpgrade } from '../electron/services/winget.ts'
import { applicationById, applications, planFor } from '../src/data/applications.ts'
import type { QueueState } from '../src/types/index.ts'

const app = (id: string) => applicationById.get(id)!
const noHooks = { onLine() {}, onProgress() {}, onMessage() {}, signal: new AbortController().signal }

test('every catalog entry is unique and has a logo', () => {
  const logos = readdirSync(new URL('../src/assets/logos', import.meta.url)).map((file) => file.replace(/\.\w+$/, ''))
  assert.equal(applications.length, 46)
  assert.equal(applicationById.size, applications.length)
  assert.equal(new Set(applications.map(({ wingetId }) => wingetId)).size, applications.length)
  assert.deepEqual(applications.map(({ id }) => id).sort(), logos.sort())
})

test('every application says where its files may come from, and anywhere else is refused', () => {
  for (const { id, direct, source, sources, wingetId } of applications) {
    // Microsoft delivers the files itself for Store IDs that start with a 9.
    if (direct || (source === 'msstore' && wingetId.startsWith('9'))) continue
    assert.ok(sources?.length, `${id} has no sources`)
    // Without the slash after the host, https://nodejs.org would also allow https://nodejs.org.example.com.
    for (const url of sources) assert.match(url, /^https:\/\/[a-z0-9.-]+\/(.+\/)?$/, id)
    assert.ok(!sources.includes('https://github.com/'), `${id} allows all of GitHub`)
  }
  assert.ok(isOfficial(app('git'), 'https://github.com/git-for-windows/git/releases/download/v2/Git.exe'))
  assert.ok(isOfficial(app('claude-code'), 'https://github.com/git-for-windows/git/releases/download/v2/Git.exe'))
  for (const bad of [
    'https://github.com/someone-else/git/releases/download/v2/Git.exe',
    'https://github.com/git-for-windows/git/../../someone-else/git/Git.exe',
    'https://github.com/git-for-windows/git/%2e%2e/%2e%2e/someone-else/git/Git.exe',
    'https://github.com@example.com/git-for-windows/git/Git.exe',
    'http://github.com/git-for-windows/git/Git.exe',
  ]) {
    assert.ok(!isOfficial(app('git'), bad), bad)
  }
  assert.ok(!isOfficial(app('hwinfo'), 'https://www.sac.sk/download/utildiag/hwi64_860.exe'))
  assert.ok(!isOfficial(app('spotify'), 'https://example.com/spotify.exe'))

  // GitHub passes its downloads on to its own file host. Nobody else may send a download there.
  const file = 'https://release-assets.githubusercontent.com/github-production-release-asset/1/2'
  assert.ok(isOfficial(app('git'), file, true))
  assert.ok(!isOfficial(app('git'), file))
  assert.ok(!isOfficial(app('nodejs'), file, true))
})

test('requests outside the catalog are refused', () => {
  for (const bad of [undefined, 'git', [], ['git', 'calc.exe'], [{ id: 'git' }], ['git --override'], ['__proto__']]) {
    assert.throws(() => resolveApplications(bad))
  }
  assert.deepEqual(resolveApplications(['git', 'steam', 'git']).map(({ id }) => id), ['git', 'steam'])
})

test('an edition counts as installed only when it would be replaced', () => {
  const detect = (...ids: string[]) =>
    Object.keys(matchInstalled(ids.map((PackageIdentifier) => ({ PackageIdentifier, Version: '1.0' }))))
  assert.deepEqual(detect('OpenJS.NodeJS'), ['nodejs'])
  assert.deepEqual(detect('OpenJS.NodeJS.22'), ['nodejs'])
  assert.deepEqual(detect('Google.Chrome.EXE'), ['chrome'])
  assert.deepEqual(detect('Mozilla.Firefox.sv-SE'), ['firefox'])
  assert.deepEqual(detect('Mozilla.Firefox.ESR'), ['firefox'])
  assert.deepEqual(detect('Brave.Brave.Nightly', 'voidtools.Everything.Alpha', 'Google.Chrome.Beta'), [])
  assert.deepEqual(detect('Mozilla.Firefox.DeveloperEdition', 'Mozilla.Firefox.ESR.MSIX', 'Discord.Discord.PTB'), [])
  assert.deepEqual(matchInstalled([{ PackageIdentifier: 'Roblox.Roblox', Version: 'Unknown' }]), {
    roblox: { version: null, wingetId: 'Roblox.Roblox' },
  })
})

test('updates are read from the last column, whatever the language', () => {
  const table = [
    'Namn                  Id                        Version    Tillgänglig',
    '----------------------------------------------------------------------',
    'AnyDesk               AnyDesk.AnyDesk           ad 9.7.15  9.8.5',
    'Everything 1.5 (x64)  voidtools.Everything.Alpha 1.5.0.1407 1.5.0.1409a',
  ].join('\r\n')
  assert.equal(parseUpgrade(table, 'AnyDesk.AnyDesk'), '9.8.5')
  assert.equal(parseUpgrade(table, 'voidtools.Everything'), null)
})

test('winget output becomes clean log lines, and the download address is found in any language', () => {
  const lines: string[] = []
  const reader = createLineReader((line) => lines.push(line))
  reader.push('\r   - \r   \\ \rFound No')
  reader.push('tepad++\r\n\r  ██▒▒  1.00 MB / 4.00 MB\r\nDone')
  reader.end()
  assert.deepEqual(lines, ['Found Notepad++', 'Done'])
  assert.equal(downloadUrl('Downloading https://example.com/a.msi'), 'https://example.com/a.msi')
  assert.equal(downloadUrl('Download wird ausgeführt https://example.com/a.msi'), 'https://example.com/a.msi')
  assert.equal(downloadUrl('License Url: https://example.com/license'), null)
  assert.equal(downloadUrl('Successfully verified installer hash'), null)
})

test('the installer is found in what winget shows, in any language', () => {
  const sha256 = 'eab9e0c1a7134643e5f7116b7e0e58faffb20d6db528f8b333d2c2b5d1ab68ae'
  const url = 'https://files.example.com/3.6.2/Client.exe'
  const show = (labels: string[], version = '3.6.2') =>
    [
      'Found TeamSpeak 3 Client [A.B]', `${labels[0]} ${version}`, 'Homepage: https://example.com/', 'Installer:',
      `  ${labels[1]} ${url}`, `  ${labels[2]} ${sha256}`, '',
    ].join('\r\n')
  const english = ['Version:', 'Installer Url:', 'Installer SHA256:']
  assert.deepEqual(parseInstaller(show(english)), { version: '3.6.2', url, sha256 })
  assert.deepEqual(parseInstaller(show(['版本：', '安装程序 URL：', '安装程序 SHA256：'])), { version: '3.6.2', url, sha256 })
  assert.equal(parseInstaller('No package found matching input criteria.'), null)
  // The version becomes part of a folder name.
  assert.equal(parseInstaller(show(english, '..\\..\\elsewhere')), null)
})

test('selecting installed applications updates them, except those that update themselves', async () => {
  const managed = { version: '1.0', wingetId: 'Git.Git' }
  const unmanaged = { version: null, wingetId: null }
  assert.equal(planFor(app('git'), undefined), 'install')
  assert.equal(planFor(app('git'), managed), 'update')
  assert.equal((await installApplication(app('claude-code'), unmanaged, noHooks)).status, 'skipped')
  assert.equal((await installApplication(app('roblox'), { ...managed, wingetId: 'Roblox.Roblox' }, noHooks)).status, 'skipped')
})

test('the desktop shortcut is made once, and repaired after NEXUS was moved', () => {
  const desktop = mkdtempSync(path.join(os.tmpdir(), 'nexus-desktop-'))
  // Stand-ins for real shortcuts: each file holds the path it leads to.
  const link = (name: string, target: string) => writeFileSync(path.join(desktop, name), target)
  const plan = (alreadyMade: boolean) =>
    planShortcut(desktop, alreadyMade, (file) => {
      const target = readFileSync(file, 'utf8')
      if (!target) throw new Error('unreadable')
      return target
    })
  const own = path.join(desktop, 'NEXUS Installer.lnk')
  try {
    link('Other.lnk', path.join(desktop, 'gone', 'other.exe'))
    link('Broken.lnk', '')
    assert.deepEqual(plan(false), { file: own, operation: 'create' })
    assert.equal(plan(true), null, 'a deleted shortcut stays away')

    const exe = path.join(desktop, 'NEXUS-Installer.exe')
    writeFileSync(exe, '')
    link('My own.lnk', exe)
    assert.equal(plan(false), null, 'one that the person made is enough')

    rmSync(exe)
    assert.deepEqual(plan(true), { file: path.join(desktop, 'My own.lnk'), operation: 'update' })
    rmSync(path.join(desktop, 'My own.lnk'))
    link('NEXUS Installer.lnk', path.join(desktop, 'renamed.exe'))
    assert.deepEqual(plan(true), { file: own, operation: 'update' })
  } finally {
    rmSync(desktop, { recursive: true })
  }
})

test('winget is asked for exactly one package from the right source', () => {
  const args = installArgs(app('battlenet'))
  assert.deepEqual(args.slice(0, 6), ['install', '--id', 'Blizzard.BattleNet', '--exact', '--source', 'winget'])
  assert.match(args[args.indexOf('--location') + 1], /^[A-Z]:\\.+\\Battle\.net$/)
  assert.equal(installArgs(app('spotify'))[5], 'msstore')
  assert.equal(explainExitCode(0).status, 'success')
  assert.equal(explainExitCode(0x8a15002b).status, 'skipped')
  assert.match(explainExitCode(0x8a15ffff).message!, /0x8a15ffff/)
})

function createQueue(install: (id: string) => Promise<Outcome>) {
  const states: QueueState[] = []
  const queue = new Queue({ onChange: (state) => states.push(state), onLine() {} })
  const run = (...ids: string[]) => queue.run('install', resolveApplications(ids), ({ id }) => install(id))
  return { queue, run, states }
}

test('the queue runs one at a time and carries on after a failure', async () => {
  let running = 0
  const { queue, run, states } = createQueue(async (id) => {
    assert.equal(++running, 1)
    await new Promise((resolve) => setTimeout(resolve, 5))
    running--
    if (id === 'git') throw new Error('broken')
    return { status: 'success' }
  })
  const first = run('brave', 'git', 'steam')
  await assert.rejects(run('discord'), /already working/)
  await assert.rejects(queue.run('uninstall', [{ id: 'a', name: 'A' }], async () => ({ status: 'success' })), /already working/)
  await first
  assert.deepEqual(queue.state.items.map(({ status }) => status), ['success', 'failed', 'success'])
  assert.equal(queue.state.items[1].message, 'broken')
  assert.equal(states.filter(({ running }) => !running).length, 1)
})

test('stopping finishes the current application and skips the rest', async () => {
  const { queue, run } = createQueue(async () => {
    queue.stop()
    return { status: 'success' }
  })
  await run('brave', 'git', 'steam')
  assert.deepEqual(queue.state.items.map(({ status }) => status), ['success', 'skipped', 'skipped'])
  assert.equal(queue.state.running, false)
})

test('the next application downloads while the current one installs, never two at once', async () => {
  const events: string[] = []
  const queue = new Queue({ onChange() {}, onLine() {} })
  const statuses: string[] = []
  const pause = () => new Promise((resolve) => setTimeout(resolve, 5))
  await queue.run(
    'install',
    resolveApplications(['brave', 'git', 'steam']),
    async ({ id }) => {
      events.push(`install ${id}`)
      await pause()
      statuses.push(queue.state.items.map(({ status }) => status).join(' '))
      events.push(`installed ${id}`)
      return { status: 'success' }
    },
    async ({ id }, hooks) => {
      events.push(`download ${id}`)
      hooks.onProgress('downloading', 50)
      await pause()
      events.push(`downloaded ${id}`)
      // The server refused this one, so it is never installed.
      return id === 'git' ? { status: 'failed', message: 'limited' } : null
    },
  )
  assert.deepEqual(events, [
    'download brave', 'downloaded brave', 'download git', 'install brave', 'downloaded git', 'installed brave',
    'download steam', 'downloaded steam', 'install steam', 'installed steam',
  ])
  // Downloaded ahead, the next one waits again instead of looking busy.
  assert.equal(statuses[0], 'downloading waiting waiting')
  assert.deepEqual(queue.state.items.map(({ status, message }) => `${status} ${message ?? ''}`.trim()), ['success', 'failed limited', 'success'])
})

test('a stopped queue waits for the download ahead, and leaves skipped rows alone', async () => {
  const queue = new Queue({ onChange() {}, onLine() {} })
  let finished = false
  await queue.run(
    'install',
    resolveApplications(['brave', 'git']),
    async () => {
      queue.stop()
      return { status: 'success' }
    },
    async ({ id }, hooks) => {
      if (id === 'brave') return null
      await new Promise((resolve) => setTimeout(resolve, 20))
      hooks.onProgress('downloading', 100)
      finished = true
      return null
    },
  )
  assert.equal(finished, true)
  assert.deepEqual(queue.state.items.map(({ status }) => status), ['success', 'skipped'])
})

test('a download that stops is given up, and one that keeps going is not', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'nexus-test-'))
  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'content-length': '100' })
    if (request.method === 'HEAD') return response.end()
    response.write(Buffer.alloc(10))
    if (request.url === '/steady') {
      let sent = 10
      const timer = setInterval(() => (response.write(Buffer.alloc(1)), sent++), 30)
      setTimeout(() => (clearInterval(timer), response.end(Buffer.alloc(100 - sent))), 230)
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const temp = process.env.TEMP
  try {
    const file = path.join(dir, 'installer.exe')
    await assert.rejects(saveDownload(await fetch(`${base}/stuck`), file, () => {}, 150), /The download stopped/)
    await saveDownload(await fetch(`${base}/steady`), file, () => {}, 150)
    assert.equal(readFileSync(file).length, 100)

    // winget's own download is watched through the file it grows.
    process.env.TEMP = dir
    const folder = path.join(dir, 'WinGet', 'A.B.1.0')
    mkdirSync(folder, { recursive: true })
    writeFileSync(path.join(folder, 'part'), Buffer.alloc(10))
    let stalls = 0
    const percents: (number | null)[] = []
    const stop = watchDownload('A.B', `${base}/x`, (percent) => percents.push(percent), () => stalls++, 300)
    for (let size = 20; size <= 60; size += 10) {
      await new Promise((resolve) => setTimeout(resolve, 150))
      writeFileSync(path.join(folder, 'part'), Buffer.alloc(size))
    }
    assert.equal(stalls, 0)
    for (let waited = 0; stalls === 0 && waited < 3000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50))
    stop()
    assert.equal(stalls, 1)
    assert.ok(percents.includes(60))
  } finally {
    process.env.TEMP = temp
    server.closeAllConnections()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a program whose uninstaller is gone is broken, and can only be taken off the list', async () => {
  const entry = (uninstall: string): ProgramEntry => ({
    id: 'HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Test',
    name: 'Test', publisher: 'Someone', version: '1.0', sizeKb: 0, location: '', icon: '', uninstall, storePackage: '', hidden: false,
  })
  const gone = entry('"C:\\Nowhere\\at all\\unins000.exe" /SILENT')
  assert.equal(await isBroken(gone), true)
  assert.equal(await isBroken(entry(`"${process.execPath}"`)), false)
  // Windows' own tools always exist, even when what they would remove does not.
  assert.equal(await isBroken(entry('MsiExec.exe /X{11111111-2222-3333-4444-555555555555}')), false)
  assert.deepEqual(await uninstallProgram(gone, noHooks), {
    status: 'failed',
    message: 'Its uninstaller is missing, so NEXUS can only remove it from the list.',
    broken: true,
  })
})

test('damaged settings fall back to safe values', () => {
  const defaults = { theme: 'dark', logDir: 'C:\\logs', history: [], skippedVersion: '', shortcutMade: false } as const
  const start = { ...defaults, history: [] }
  assert.deepEqual(cleanStored(null, start), start)
  assert.deepEqual(
    cleanStored({ theme: 'pink', shortcutMade: 'yes', logDir: '..', history: [{ id: 'nope', at: 1 }, null, { id: 'git', at: 5 }] }, start),
    { ...start, history: [{ id: 'git', at: 5 }] },
  )
})

const program = (fields: Partial<ProgramEntry>): ProgramEntry => ({
  id: 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{00000000-0000-0000-0000-000000000000}',
  name: 'Example', publisher: 'Example Inc.', version: '1.0', sizeKb: 0, location: '', icon: '',
  uninstall: '"C:\\Example\\uninstall.exe"', storePackage: '', hidden: false, ...fields,
})

test('a software list holds what is on the PC, and a damaged or edited one is safe to open', () => {
  const list = createList({ git: { version: '2.0', wingetId: 'Git.Git' } }, [
    program({ name: 'Zoo' }), program({ name: 'Git' }), program({ name: 'Afterburner' }), program({ name: 'Zoo' }),
    program({ name: 'Some Driver' }), program({ name: 'Paint', publisher: 'Microsoft Corporation' }),
  ])
  assert.deepEqual(list, { applications: ['git'], otherPrograms: ['Afterburner', 'Zoo'] })
  assert.deepEqual(readList(`\uFEFF${JSON.stringify(list)}`), list)
  assert.deepEqual(readList('{"applications":["git","calc.exe","git",7,"__proto__"],"otherPrograms":"x"}'), {
    applications: ['git'],
    otherPrograms: ['calc.exe', '__proto__'],
  })
  for (const bad of ['', 'not json', 'null', '[]', '{"applications":"git"}']) assert.throws(() => readList(bad), /not a NEXUS software list/)
})

test("applications that winget's full list leaves out are found in Windows' own list", () => {
  const detect = (...programs: Partial<ProgramEntry>[]) => addFromPrograms({}, programs.map(program))
  assert.deepEqual(detect({ name: 'Discord', version: '1.0.9' }), { discord: { version: '1.0.9', wingetId: 'Discord.Discord' } })
  assert.equal(detect({ name: 'Google Chrome' }).chrome.wingetId, 'Google.Chrome.EXE')
  assert.deepEqual(Object.keys(detect({ name: 'Mozilla Firefox (x64 sv-SE)' }, { name: 'Notepad++ (64-bit x64)' })), ['firefox', 'notepadpp'])
  assert.deepEqual(Object.keys(detect({ name: 'Everything 1.4.1.1030 (x64)' })), ['everything'])
  assert.deepEqual(detect({ name: 'Everything 1.5.0.1407a (x64)' }, { name: 'Discord Canary' }, { name: 'Google Chrome Dev' }), {})
  // Both kinds of Spotify keep themselves up to date.
  assert.equal(detect({ name: 'Spotify' }).spotify.wingetId, null)
  assert.equal(detect({ name: 'Spotify Music', storePackage: 'SpotifyAB.SpotifyMusic' }).spotify.wingetId, null)
  const known = { discord: { version: '2', wingetId: 'Discord.Discord.x86' } }
  assert.deepEqual(addFromPrograms(known, [program({ name: 'Discord' })]), known)
})

test('what the PC needs is protected, and ordinary programs are not', () => {
  for (const fields of [
    { hidden: true },
    { name: 'Xbox Service', publisher: 'Microsoft Corporation' },
    { name: 'Microsoft Windows Application Compatibility Fix Database', publisher: '' },
    { name: 'Vulkan Run Time Libraries', publisher: 'LunarG, Inc.' },
    { name: 'Realtek PCI-E Wireless LAN Driver', publisher: 'REALTEK Semiconductor Corp.' },
    { name: 'NVIDIA Control Panel', publisher: 'NVIDIA Corp.', storePackage: 'NVIDIACorp.NVIDIAControlPanel' },
    { name: 'Intel(R) Management Engine Components', publisher: 'Intel Corporation' },
    { name: 'Cisco PEAP Module', publisher: 'Cisco Systems, Inc.' },
  ]) {
    assert.equal(isProtected(program(fields)), true, fields.name)
    assert.throws(() => resolvePrograms([program(fields).id], [program(fields)]), /protected/)
  }
  for (const fields of [
    { name: 'Discord', publisher: 'Discord Inc.' },
    { name: 'NVIDIA GeForce NOW 2.0.64.130', publisher: 'NVIDIA Corporation' },
    { name: 'Windhawk v1.5', publisher: 'Ramen Software' },
  ]) {
    assert.equal(isProtected(program(fields)), false, fields.name)
  }
  assert.throws(() => resolvePrograms(['C:\\Windows\\System32\\calc.exe'], [program({})]))
  assert.throws(() => resolvePrograms([], [program({})]))
})

test('uninstall commands are split the way Windows means them', () => {
  const split = (uninstall: string, id = program({}).id) => {
    const command = uninstallCommand(program({ uninstall, id }))
    return command && [command.file.replace(process.env.SystemRoot!, 'WIN'), command.args]
  }
  assert.deepEqual(split('"C:\\Program Files\\Git\\unins000.exe"'), ['C:\\Program Files\\Git\\unins000.exe', ''])
  assert.deepEqual(split('C:\\Program Files\\A 1.5a\\A.exe -unsetup'), ['C:\\Program Files\\A 1.5a\\A.exe', '-unsetup'])
  const product = '{FBEF4017-499E-43E9-9CB3-09C84C5B3B75}'
  assert.deepEqual(split(`MsiExec.exe /I${product}`), ['WIN\\System32\\msiexec.exe', `/X${product} /qb /norestart`])
  assert.deepEqual(split('cmd /c rd /s /q "C:\\A" & del "C:\\b.exe"'), ['WIN\\System32\\cmd.exe', '/c rd /s /q "C:\\A" & del "C:\\b.exe"'])
  assert.equal(split('\\\\server\\share\\uninstall.exe /S'), null)
  assert.equal(split('uninstall.exe /S'), null)
  const cmd = { uninstall: 'cmd /c rd "C:\\A"' }
  assert.equal(uninstallCommand(program(cmd))!.elevate, true)
  assert.equal(uninstallCommand(program({ ...cmd, id: 'HKEY_CURRENT_USER\\A' }))!.elevate, false)
  assert.equal(uninstallCommand(program({ uninstall: '"C:\\Steam\\steam.exe" steam://uninstall/730' }))!.launcher, true)
})

test('leftovers never include links, shared folders or what another program uses', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'nexus-test-'))
  try {
    const data = path.join(dir, 'data')
    const menu = path.join(dir, 'menu')
    for (const folder of [
      'data/Example App', 'data/example-app-updater', 'data/Example App Pro', 'data/Microsoft', 'data/Acme/App', 'data/Acme/Other',
      'data/Keep', 'outside/Secret', 'menu',
    ]) {
      mkdirSync(path.join(dir, folder), { recursive: true })
    }
    symlinkSync(path.join(dir, 'outside'), path.join(data, 'ExampleApp'), 'junction')
    writeFileSync(path.join(menu, 'Example App.lnk'), '')
    writeFileSync(path.join(menu, 'Example App.txt'), '')
    const roots = [{ dir: data, shortcuts: false }, { dir: menu, shortcuts: true }]
    const search = async (gone: Partial<ProgramEntry>, ...left: Partial<ProgramEntry>[]) =>
      (await findLeftovers(program(gone), left.map((fields, index) => program({ id: `HKEY_CURRENT_USER\\{${index}`, ...fields })), roots))
        .map((file) => path.relative(dir, file).replaceAll('\\', '/'))

    assert.deepEqual(await search({ name: 'Example App 2.1.0 (x64)' }), [
      'data/Example App', 'data/example-app-updater', 'menu/Example App.lnk',
    ])
    // Another program with the same name, or one that lives inside the folder, keeps it.
    assert.deepEqual(await search({ name: 'Example App' }, { name: 'Example App 1.5.0' }), [])
    assert.deepEqual(await search({ name: 'Example App' }, { name: 'Plugin', location: `"${path.join(data, 'Example App', 'plugin')}"` }), [
      'data/example-app-updater', 'menu/Example App.lnk',
    ])
    assert.deepEqual(await search({ name: 'Microsoft' }), [])
    assert.deepEqual(await search({ name: 'Acme App', publisher: 'Acme, Inc.' }), ['data/Acme/App'])
    assert.deepEqual(await search({ name: 'Acme', publisher: 'Acme Inc' }), ['data/Acme'])
    assert.deepEqual(await search({ name: 'Acme', publisher: 'Acme Inc' }, { name: 'Acme Other', publisher: 'Acme LLC' }), [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('only a newer version signed with the right key counts as an update', () => {
  assert.equal(isNewer('1.10.0', '1.9.2'), true)
  assert.equal(isNewer('1.1.0', '1.1.0'), false)
  assert.equal(isNewer('1.0.9', '1.1.0'), false)

  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const key = publicKey.export({ type: 'spki', format: 'pem' }) as string
  const seal = (content: object) => {
    const manifest = JSON.stringify(content)
    return { manifest, signature: sign(null, Buffer.from(manifest), privateKey).toString('base64') }
  }
  const good = seal({ version: '1.2.0', notes: ['New'], sha256: 'a', size: 1 })
  assert.equal(readRelease(JSON.stringify(good), key).version, '1.2.0')
  assert.throws(() => readRelease(JSON.stringify(good)), /not signed/)
  assert.throws(() => readRelease(JSON.stringify({ ...good, manifest: good.manifest.replace('1.2.0', '9.9.9') }), key), /not signed/)
  assert.throws(() => readRelease(JSON.stringify({ manifest: good.manifest }), key), /not signed/)
  assert.throws(() => readRelease(JSON.stringify(seal({ version: '../../evil' })), key), /invalid version/)
})

test('a device is named only when its application is certain', () => {
  const usb = (vendor: string, ...names: (string | null)[]) => ({ vendor, names })
  const apps = (...devices: ReturnType<typeof usb>[]) => matchDevices({ graphics: [], usb: devices }).map(({ app }) => app)

  assert.deepEqual(
    matchDevices({
      graphics: ['NVIDIA GeForce GTX 1660 SUPER', 'Intel(R) UHD Graphics 770'],
      usb: [usb('046D', 'USB Receiver', 'LIGHTSPEED Receiver'), usb('03F0', 'HyperX Cloud III', 'USB Composite Device')],
    }),
    [
      { app: 'nvidia', kind: 'graphics', name: 'GeForce GTX 1660 SUPER' },
      { app: 'ghub', kind: 'other', name: 'Logitech LIGHTSPEED Receiver' },
      { app: 'ngenuity', kind: 'headset', name: 'HyperX Cloud III' },
    ],
  )
  // An office mouse, an HP printer, HyperX gear that needs the newer application, and a maker without one in the catalog.
  assert.deepEqual(apps(usb('046D', 'MX Master 3S'), usb('03F0', 'HP LaserJet'), usb('31E3', 'Wooting 60HE+')), [])
  for (const name of ['HyperX Pulsefire Haste 3', 'HyperX Cloud Stinger 3 Wireless', 'HyperX Cloud Alpha 2 Wireless', 'HyperX SoloCast 2']) {
    assert.deepEqual(apps(usb('03F0', name)), [], name)
  }
  for (const name of ['HyperX Pulsefire Haste 2', 'HyperX Cloud Alpha Wireless', 'HyperX Alloy Origins Core', 'HyperX QuadCast S']) {
    assert.deepEqual(apps(usb('0951', name)), ['ngenuity'], name)
  }
  // Two devices for one application share a row, and a device without a name of its own still counts.
  assert.deepEqual(matchDevices({ graphics: [], usb: [usb('1532', 'Razer Viper V3 Pro'), usb('1532', 'Razer BlackWidow V4')] }), [
    { app: 'synapse', kind: 'mouse', name: 'Razer Viper V3 Pro, Razer BlackWidow V4' },
  ])
  assert.deepEqual(matchDevices({ graphics: [], usb: [usb('1B1C', null, 'USB Composite Device')] }), [
    { app: 'icue', kind: 'other', name: 'Corsair device' },
  ])
})

test('the checkup says only what the readings show', () => {
  const now = new Date('2026-12-14')
  const nothing: Readings = { displays: [], memory: [], graphics: [], temperature: null, cable: null }
  const look = (part: Partial<Readings>) => judge({ ...nothing, ...part }, now)
  const stick = (now: number, most: number) => ({ bytes: 8 * 2 ** 30, now, most })

  assert.deepEqual(look({}), [])
  assert.deepEqual(look({ displays: [{ now: 59, most: 60 }, { now: 144, most: 144 }] })[0].good, true)
  assert.match(look({ displays: [{ now: 60, most: 240 }] })[0].detail, /^Your display is at 60 Hz, but it can show 240 Hz$/)
  assert.match(look({ displays: [{ now: 60, most: 240 }, { now: 144, most: 144 }] })[0].detail, /^One display is at 60 Hz/)
  assert.match(look({ displays: [{ now: 60, most: 240 }, { now: 60, most: 144 }] })[0].detail, /240 Hz and 144 Hz$/)
  assert.deepEqual(look({ displays: [{ now: 1, most: 60 }] }), [])

  assert.equal(look({ memory: [stick(3200, 3200), stick(3200, 3200)] })[0].result, '3200 MHz')
  const slow = look({ memory: [stick(2133, 3200), stick(2133, 3600)] })[0]
  assert.equal(slow.good, false)
  assert.match(slow.detail, /^16 GB at 2133 MHz of 3200\./)
  assert.deepEqual(look({ memory: [stick(0, 3200)] }), [])

  // The separate card counts on a laptop with two, and remote desktops are no card at all.
  const driver = look({ graphics: [{ name: 'Intel(R) Iris(R) Xe Graphics', date: '2020-01-01' }, { name: 'NVIDIA GeForce RTX 4060', date: '2026-12-01' }] })[0]
  assert.deepEqual([driver.good, driver.result], [true, 'Recent'])
  assert.equal(look({ graphics: [{ name: 'NVIDIA GeForce GTX 1660 SUPER', date: '2026-07-22' }] })[0].result, '4 months old')
  assert.deepEqual(look({ graphics: [{ name: 'Microsoft Remote Display Adapter', date: '2006-06-21' }, { name: 'AMD Radeon RX 7800 XT', date: null }] }), [])

  assert.equal(look({ temperature: { name: 'NVIDIA GeForce GTX 1660 SUPER', celsius: 60 } })[0].good, true)
  assert.equal(look({ temperature: { name: 'NVIDIA GeForce GTX 1660 SUPER', celsius: 89 } })[0].good, false)
})

test('a Windows setting counts as off only when all of it is off, and unknown ones are refused', async () => {
  const on = (off: string[]) => describeSwitches(off).filter((setting) => setting.on).map(({ id }) => id)
  assert.deepEqual(on([]), ['start', 'promoted', 'tips', 'explorer', 'settings'])
  assert.deepEqual(on(['Start_IrisRecommendations', 'SubscribedContent-338393Enabled']), ['promoted', 'tips', 'explorer', 'settings'])
  for (const request of [null, {}, { id: 'start' }, { id: 'start', on: 'no' }, { id: '..\\Run', on: true }]) {
    await assert.rejects(setWindowsSetting(request), /does not know/)
  }
})

test('only preinstalled apps from the list can be removed, and they stay out of software lists', () => {
  const store = (storePackage: string, hidden = false): ProgramEntry => ({
    id: `Store\\${storePackage}_1.0.0.0_x64__8wekyb3d8bbwe`, name: storePackage, publisher: 'Microsoft Corporation', version: '1.0.0.0',
    sizeKb: 0, location: '', icon: '', uninstall: '', storePackage, hidden,
  })
  const clipchamp = store('Clipchamp.Clipchamp')
  assert.ok(isPreinstalled(clipchamp) && !isProtected(clipchamp))
  for (const other of [store('Microsoft.WindowsStore'), store('Microsoft.WindowsCalculator'), store('Microsoft.BingNews', true), { ...store(''), name: 'Clipchamp.Clipchamp' }]) {
    assert.ok(isProtected(other), other.name)
    assert.throws(() => resolvePrograms([other.id], [other]), /protected/)
  }
  assert.deepEqual(createList({}, [clipchamp]).otherPrograms, [])
})

test('an application that winget may not update is left to update itself', () => {
  const installed = matchInstalled([{ PackageIdentifier: 'Corsair.iCUE.5', Version: '5.50' }, { PackageIdentifier: 'Logitech.GHUB', Version: '2026.1' }])
  assert.equal(planFor(app('icue'), installed.icue), 'none')
  assert.equal(planFor(app('ghub'), installed.ghub), 'update')
})

test('Windows settings are read the way Windows itself reports them', { skip: process.platform !== 'win32' }, async () => {
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced'
  const { stdout } = spawnSync('reg.exe', ['query', key, '/v', 'Start_IrisRecommendations'], { encoding: 'utf8' })
  const settings = await listWindowsSettings()
  assert.equal(settings.find(({ id }) => id === 'start')?.on, !/0x0\b/.test(stdout))
})

test('a problem report never holds the person\'s names, and keeps only the end of a long log', () => {
  assert.equal(
    hidePerson('C:\\Users\\Erik\\AppData and c:\\users\\erik\\x by ERIK on GAMING-PC, not Erika', 'Erik', 'GAMING-PC'),
    'C:\\Users\\<user>\\AppData and c:\\users\\<user>\\x by <user> on <pc>, not Erika',
  )
  // A short name is only safe to replace in a path, where it cannot be an ordinary word.
  assert.equal(hidePerson('C:\\Users\\al\\x, also al dente', 'al', 'pc'), 'C:\\Users\\<user>\\x, also al dente')
  const log = Array.from({ length: 350 }, (_, i) => `line ${i + 1} C:\\Users\\Erik`).join('\r\n')
  const report = createReport({ nexus: '1.7.0', windows: '10.0.26200', winget: null, log: { name: 'nexus-install_x.log', text: log }, user: 'Erik', pc: 'PC1' })
  assert.match(report, /^NEXUS Installer 1\.7\.0\nWindows 10\.0\.26200\nwinget not found\n\nLog nexus-install_x\.log\n\(The first 50 lines are left out\.\)\nline 51 /)
  assert.ok(report.endsWith('line 350 C:\\Users\\<user>') && !/erik/i.test(report))
  assert.match(createReport({ nexus: '1', windows: '1', winget: 'v1', log: null, user: 'Erik', pc: 'PC1' }), /No log yet\.$/)
})

test('a display on the processor\'s graphics is found only on a desktop that has a graphics card', () => {
  const now = new Date('2026-12-14')
  const cards = [{ name: 'Intel(R) UHD Graphics 770', date: null }, { name: 'NVIDIA GeForce RTX 4060', date: null }]
  const cable = (desktop: boolean, ...displays: string[]) =>
    judge({ displays: [], memory: [], graphics: cards, temperature: null, cable: { desktop, displays } }, now).filter(({ id }) => id === 'cable')
  assert.deepEqual(cable(true, 'NVIDIA GeForce RTX 4060', 'Intel(R) UHD Graphics 770').map(({ good, result }) => [good, result]), [[false, 'Wrong port']])
  assert.match(cable(true, 'Intel(R) UHD Graphics 770')[0].detail, /Move its cable to the GeForce RTX 4060\.$/)
  assert.equal(cable(true, 'NVIDIA GeForce RTX 4060')[0].good, true)
  assert.deepEqual(cable(false, 'Intel(R) UHD Graphics 770'), [])
  assert.deepEqual(cable(true), [])
  // Without processor graphics, or with only it, there is no wrong port. Intel Arc in a processor is no separate card.
  const only = (names: string[], display: string) =>
    judge({ displays: [], memory: [], graphics: names.map((name) => ({ name, date: null })), temperature: null, cable: { desktop: true, displays: [display] } }, now)
  assert.deepEqual(only(['NVIDIA GeForce GTX 1660 SUPER'], 'NVIDIA GeForce GTX 1660 SUPER'), [])
  assert.deepEqual(only(['Intel(R) Arc(TM) Graphics'], 'Intel(R) Arc(TM) Graphics'), [])
  assert.equal(only(['AMD Radeon(TM) Graphics', 'AMD Radeon RX 7800 XT'], 'AMD Radeon(TM) Graphics')[0].good, false)
})

test('startup apps show what Windows says, hide what the PC needs, and refuse unknown requests', async () => {
  const entry = (fields: Partial<StartupEntry>): StartupEntry => ({
    everyone: false, place: 'Run', name: 'Steam', file: 'C:\\Program Files (x86)\\Steam\\steam.exe', publisher: 'Valve Corporation', state: null, ...fields,
  })
  const apps = describeStartup([
    entry({ name: 'Steam', state: 3 }),
    entry({ name: 'Everything 1.5a', state: 2 }),
    entry({ name: 'CrosshairX.exe - Shortcut.lnk', place: 'StartupFolder' }),
    entry({ name: 'MicrosoftEdgeAutoLaunch_C93C9796796D1ED1285C1B83D46B45AD', state: 7, publisher: 'Microsoft Corporation' }),
    entry({ name: 'AnyDesk.lnk', place: 'StartupFolder', everyone: true, state: 6 }),
  ])
  assert.deepEqual(apps.map(({ name, on, everyone }) => [name, on, everyone]), [
    ['AnyDesk', true, true], ['CrosshairX', true, false], ['Everything 1.5a', true, false], ['MicrosoftEdgeAutoLaunch', false, false], ['Steam', false, false],
  ])
  assert.equal(apps.find(({ name }) => name === 'AnyDesk')?.id, 'everyone|StartupFolder|AnyDesk.lnk')
  for (const needed of [
    entry({ name: 'SecurityHealth', file: 'C:\\Program Files\\Windows Defender\\MSASCuiL.exe', publisher: 'Microsoft Corporation' }),
    entry({ name: 'RtkAudUService', publisher: 'Realtek Semiconductor' }),
    entry({ name: 'Something', file: `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\ctfmon.exe` }),
  ]) {
    assert.ok(isProtectedStartup(needed), needed.name)
  }
  assert.deepEqual(switchValue(true), [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  // 2026-12-17 at midnight UTC, as Windows counts time.
  const off = switchValue(false, new Date('2026-12-17T00:00:00Z'))
  assert.equal(off[0], 3)
  assert.equal(Buffer.from(off.slice(4)).readBigUInt64LE(), (BigInt(Date.parse('2026-12-17T00:00:00Z')) + 11644473600000n) * 10000n)
  for (const request of [null, {}, { id: 'you|Run|No such app', on: false }]) {
    await assert.rejects(setStartupApp(request), /no longer starts/)
  }
})

test('startup apps are listed even when a Startup folder is missing', async () => {
  // Windows names no folder at all when it does not exist, as for this made-up user.
  const home = mkdtempSync(path.join(os.tmpdir(), 'nexus-home-'))
  const before = { USERPROFILE: process.env.USERPROFILE, APPDATA: process.env.APPDATA }
  Object.assign(process.env, { USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming') })
  try {
    assert.ok(Array.isArray(await listStartupApps()))
  } finally {
    Object.assign(process.env, before)
    rmSync(home, { recursive: true, force: true })
  }
})
