import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { addFromPrograms, matchInstalled } from '../electron/services/detection.ts'
import { downloadUrl, explainExitCode, installApplication, installArgs, parseInstaller } from '../electron/services/installer.ts'
import { findLeftovers } from '../electron/services/leftovers.ts'
import { isProtected, resolvePrograms, uninstallCommand, type ProgramEntry } from '../electron/services/programs.ts'
import { Queue, resolveApplications, type Outcome } from '../electron/services/queue.ts'
import { planShortcut } from '../electron/services/shortcut.ts'
import { createList, readList } from '../electron/services/software-list.ts'
import { cleanStored } from '../electron/services/storage.ts'
import { isNewer, readRelease } from '../electron/services/updater.ts'
import { createLineReader, parseUpgrade } from '../electron/services/winget.ts'
import { applicationById, applications, planFor } from '../src/data/applications.ts'
import type { QueueState } from '../src/types/index.ts'

const app = (id: string) => applicationById.get(id)!
const noHooks = { onLine() {}, onProgress() {}, onMessage() {}, signal: new AbortController().signal }

test('every catalog entry is unique and has a logo', () => {
  const logos = readdirSync(new URL('../src/assets/logos', import.meta.url)).map((file) => file.replace(/\.\w+$/, ''))
  assert.equal(applications.length, 33)
  assert.equal(applicationById.size, applications.length)
  assert.equal(new Set(applications.map(({ wingetId }) => wingetId)).size, applications.length)
  assert.deepEqual(applications.map(({ id }) => id).sort(), logos.sort())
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
