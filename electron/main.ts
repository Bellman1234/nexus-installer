import { mkdirSync } from 'node:fs'
import os from 'node:os'
import { access, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, nativeTheme, session, shell } from 'electron'
import { planFor } from '../src/data/applications.ts'
import type { NexusUpdate, OpenedList, Program, QueueState, Settings, Snapshot } from '../src/types/index.ts'
import { runCheckup } from './services/checkup.ts'
import { checkUpdates, detectInstalled } from './services/detection.ts'
import { findDevices } from './services/devices.ts'
import { installApplication, prepareInstall, removeFetched } from './services/installer.ts'
import { findLeftovers } from './services/leftovers.ts'
import {
  isBroken, isPreinstalled, isProtected, readPrograms, removeFromList, resolvePrograms, uninstallProgram, type ProgramEntry,
} from './services/programs.ts'
import { Queue, resolveApplications } from './services/queue.ts'
import { planShortcut } from './services/shortcut.ts'
import { createReport, readNewestLog } from './services/report.ts'
import { createList, readList } from './services/software-list.ts'
import { listStartupApps, setStartupApp } from './services/startup.ts'
import { createLog, loadStored, saveStored } from './services/storage.ts'
import {
  cleanUpAfterUpdate, downloadUpdate, findUpdate, repository, swapAfterExit, type Release,
} from './services/updater.ts'
import { listWindowsSettings, setWindowsSetting } from './services/windows-settings.ts'
import { wingetVersion } from './services/winget.ts'

const devUrl = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL
const indexFile = path.join(import.meta.dirname, '../dist/index.html')
const appUserModelId = 'com.nexus.installer'
// NEXUS-Installer.exe unpacks to a temporary folder and runs from there, so Windows must start the file itself.
const portableFile = process.env.PORTABLE_EXECUTABLE_FILE
const startupFile = portableFile ?? process.execPath

const links: Record<string, string> = {
  'winget-store': 'ms-windows-store://pdp/?productid=9NBLGGH4NNS1',
  'winget-docs': 'https://learn.microsoft.com/windows/package-manager/winget/',
  'display-settings': 'ms-settings:display',
  'nexus-releases': `https://github.com/${repository}/releases/latest`,
  'startup-settings': 'ms-settings:startupapps',
}

let win: BrowserWindow | null = null

app.setAppUserModelId(appUserModelId)
// Installers inherit this folder. Left in the temporary one, they would stop it from being deleted on exit.
process.chdir(app.getPath('home'))
// A second copy could start a second queue, so it hands over to the first one.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.whenReady().then(start)
  app.on('window-all-closed', () => app.quit())
} else {
  app.quit()
}

function start() {
  const storeFile = path.join(app.getPath('userData'), 'settings.json')
  let stored = loadStored(storeFile, {
    theme: 'dark',
    logDir: path.join(app.getPath('userData'), 'logs'),
    history: [],
    skippedVersion: '',
    shortcutMade: false,
  })
  const save = (patch: Partial<typeof stored>) => {
    stored = { ...stored, ...patch }
    saveStored(storeFile, stored)
  }
  const settings = (): Settings => ({
    theme: stored.theme,
    logDir: stored.logDir,
    startWithWindows: app.isPackaged && app.getLoginItemSettings({ path: startupFile }).openAtLogin,
  })
  const send = (channel: string, value: unknown) => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, value)
  }

  let writeLog: (line: string) => void = () => {}
  const log = (text: string) => {
    send('nexus:log', { at: Date.now(), text })
    try {
      writeLog(text)
    } catch {
      // A full disk or an unplugged log drive must not break the work itself.
    }
  }
  const queue = new Queue({ onChange: (state) => send('nexus:queue', state), onLine: log })

  let preparing = false
  let updating = false
  const refuseWhenBusy = () => {
    if (updating) throw new Error('NEXUS is updating itself')
    if (preparing || queue.state.running) throw new Error('NEXUS is already working. Wait until it has finished.')
  }
  /** Runs the checks for a new queue, then starts it in the background. Only one can exist at a time. */
  const begin = async (kind: QueueState['kind'], prepare: () => Promise<{ names: string[]; run: () => Promise<void> }>) => {
    refuseWhenBusy()
    preparing = true
    try {
      const { names, run } = await prepare()
      try {
        writeLog = createLog(stored.logDir, kind)
      } catch {
        throw new Error('NEXUS cannot write to the log folder. Choose another one in Settings.')
      }
      log(`NEXUS Installer ${app.getVersion()}, ${kind}: ${names.join(', ')}`)
      void run()
    } finally {
      preparing = false
    }
  }

  handle('nexus:install', (ids) => {
    const apps = resolveApplications(ids)
    return begin('install', async () => {
      // A fresh check, because the PC may have changed since the interface last looked.
      const installed = await detectInstalled()
      const targets = apps.map((app) => ({ ...app, updating: planFor(app, installed[app.id]) === 'update' }))
      return {
        names: apps.map(({ name }) => name),
        run: () =>
          queue
            .run(
              'install',
              targets,
              async (application, hooks) => {
                const outcome = await installApplication(application, installed[application.id], hooks)
                if (outcome.status === 'success') {
                  const others = stored.history.filter((entry) => entry.id !== application.id)
                  save({ history: [{ id: application.id, at: Date.now() }, ...others].slice(0, 20) })
                }
                return outcome
              },
              (application, hooks) => prepareInstall(application, installed[application.id], hooks),
            )
            .finally(removeFetched),
      }
    })
  })

  handle('nexus:list-programs', async () => {
    const programs = (await readPrograms()).filter((program) => !isProtected(program))
    programs.sort((a, b) => a.name.localeCompare(b.name))
    return Promise.all(
      programs.map(async (program): Promise<Program> => ({
        id: program.id,
        name: program.name,
        publisher: program.publisher,
        version: program.version || null,
        sizeKb: program.sizeKb || null,
        icon: await readIcon(program).catch(() => null),
        preinstalled: isPreinstalled(program),
      })),
    )
  })
  /** What the latest queue removed, so that leftovers can be checked again before they are moved. */
  const removed = new Map<string, ProgramEntry>()
  /** Broken programs from the latest queue. Only these can be taken off the list. */
  const broken = new Map<string, ProgramEntry>()
  handle('nexus:uninstall', (ids) =>
    begin('uninstall', async () => {
      const programs = resolvePrograms(ids, await readPrograms())
      removed.clear()
      broken.clear()
      return {
        names: programs.map(({ name }) => name),
        run: () =>
          queue.run('uninstall', programs, async (program, hooks) => {
            const outcome = await uninstallProgram(program, hooks)
            if (outcome.broken) broken.set(program.id, program)
            // A Preinstalled app keeps everything in its own folder, which Windows deletes.
            if (outcome.status !== 'success' || isPreinstalled(program)) return outcome
            removed.set(program.id, program)
            // The program is gone either way, so a failed search only means nothing is offered.
            const leftovers = await readPrograms().then((left) => findLeftovers(program, left)).catch(() => [])
            return { ...outcome, leftovers }
          }),
      }
    }),
  )
  handle('nexus:remove-from-list', async (id) => {
    refuseWhenBusy()
    const program = broken.get(String(id))
    if (!program) throw new Error('NEXUS removes a program from the list only after finding that its uninstaller is missing')
    preparing = true
    try {
      // A fresh look, because the program may have been repaired or removed in the meantime.
      const [current] = resolvePrograms([program.id], await readPrograms())
      if (!(await isBroken(current))) throw new Error('Its uninstaller is back. Uninstall it the usual way instead.')
      mkdirSync(stored.logDir, { recursive: true })
      const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
      const copy = path.join(stored.logDir, `${current.name.replace(/[^\p{L}\p{N} .()+-]/gu, '')} ${stamp}.reg`)
      await removeFromList(current, copy)
      log(`Removed from the list: ${current.name}. Opening ${copy} puts it back.`)
      broken.delete(current.id)
      removed.set(current.id, current)
      const leftovers = await readPrograms().then((left) => findLeftovers(current, left)).catch(() => [])
      queue.updateItem(current.id, {
        status: 'success',
        broken: false,
        message: 'Removed from the list. A copy is in the log folder.',
        leftovers,
      })
    } finally {
      preparing = false
    }
  })
  handle('nexus:remove-leftovers', async (paths) => {
    refuseWhenBusy()
    if (!Array.isArray(paths)) throw new Error('No files were selected')
    preparing = true
    try {
      const failed: string[] = []
      const programs = await readPrograms()
      for (const item of queue.state.items) {
        const program = removed.get(item.id)
        const wanted = (item.leftovers ?? []).filter((file) => paths.includes(file))
        if (!program || wanted.length === 0) continue
        // Searching again means a path only counts if it would still be offered right now.
        const current = await findLeftovers(program, programs)
        const moved = new Set(item.leftovers!.filter((file) => !current.includes(file)))
        for (const file of wanted.filter((file) => current.includes(file))) {
          try {
            await shell.trashItem(file)
            moved.add(file)
            log(`Moved to the Recycle Bin: ${file}`)
          } catch {
            failed.push(file)
            log(`Could not be moved: ${file}`)
          }
        }
        queue.updateItem(item.id, { leftovers: item.leftovers!.filter((file) => !moved.has(file)) })
      }
      return failed
    } finally {
      preparing = false
    }
  })
  handle('nexus:skip-current', () => {
    // Stopping an installer halfway could leave a broken application, so only waiting for an uninstaller can be skipped.
    if (queue.state.kind === 'uninstall') queue.skipCurrent()
  })

  let release: Release | null = null
  handle('nexus:check-nexus-update', async (automatic): Promise<NexusUpdate | null> => {
    if (!portableFile) {
      if (automatic) return null
      throw new Error('Only the finished NEXUS-Installer.exe can update itself.')
    }
    try {
      release = await findUpdate(app.getVersion())
    } catch (error) {
      // Being offline is nothing to bother anyone with at startup.
      if (automatic) return null
      throw new Error(`NEXUS could not check for a new version. ${error instanceof Error ? error.message : ''}`)
    }
    if (!release || (automatic && release.version === stored.skippedVersion)) return null
    return { version: release.version, notes: release.notes }
  })
  handle('nexus:skip-nexus-update', (version) => {
    if (release && version === release.version) save({ skippedVersion: release.version })
  })
  handle('nexus:install-nexus-update', async () => {
    refuseWhenBusy()
    if (!release || !portableFile) throw new Error('There is no update to install')
    updating = true
    try {
      await downloadUpdate(release, portableFile, (percent) => send('nexus:update-progress', percent ?? 0))
      await swapAfterExit(portableFile)
      app.quit()
    } catch (error) {
      updating = false
      throw error
    }
  })

  handle('nexus:stop-queue', () => queue.stop())
  handle('nexus:check-winget', () => wingetVersion())
  handle('nexus:detect-installed', () => detectInstalled())
  handle('nexus:check-updates', () => checkUpdates())
  handle('nexus:find-devices', () => findDevices())
  handle('nexus:run-checkup', () => runCheckup())
  handle('nexus:list-windows-settings', () => listWindowsSettings())
  handle('nexus:set-windows-setting', (request) => setWindowsSetting(request))
  handle('nexus:list-startup-apps', () => listStartupApps())
  handle('nexus:set-startup-app', (request) => setStartupApp(request))
  handle(
    'nexus:snapshot',
    (): Snapshot => ({
      version: app.getVersion(),
      settings: settings(),
      canStartWithWindows: app.isPackaged,
      history: stored.history,
      queue: queue.state,
    }),
  )
  handle('nexus:save-settings', (patch) => {
    const { theme, startWithWindows } = (patch ?? {}) as Partial<Settings>
    if (theme === 'dark' || theme === 'light') {
      save({ theme })
      applyTheme(theme)
    }
    if (typeof startWithWindows === 'boolean' && app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: startWithWindows, path: startupFile })
    }
    return settings()
  })
  handle('nexus:choose-log-dir', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
      title: 'Choose where NEXUS keeps its logs',
      defaultPath: stored.logDir,
      properties: ['openDirectory', 'createDirectory'],
    })
    if (!canceled && filePaths[0]) save({ logDir: filePaths[0] })
    return settings()
  })
  const listFile = { filters: [{ name: 'NEXUS software list', extensions: ['json'] }] }
  handle('nexus:save-list', async () => {
    const { canceled, filePath } = await dialog.showSaveDialog(win!, {
      ...listFile,
      title: 'Save your software list',
      defaultPath: path.join(app.getPath('documents'), 'NEXUS software list.json'),
    })
    if (canceled) return null
    const [installed, programs] = await Promise.all([detectInstalled(), readPrograms()])
    const list = createList(installed, programs)
    await writeFile(filePath, JSON.stringify(list, null, 2)).catch(() => {
      throw new Error('NEXUS could not save the list there. Choose another folder.')
    })
    return { applications: list.applications.length, others: list.otherPrograms.length }
  })
  handle('nexus:open-list', async (): Promise<OpenedList | null> => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win!, { ...listFile, title: 'Open a software list' })
    if (canceled) return null
    const text = await readFile(filePaths[0], 'utf8').catch(() => {
      throw new Error('NEXUS could not read that file')
    })
    const list = readList(text)
    const [installed, programs] = await Promise.all([detectInstalled(), readPrograms()])
    const missing = list.applications.filter((id) => !installed[id])
    return {
      missing,
      alreadyHere: list.applications.length - missing.length,
      others: list.otherPrograms.filter((name) => !programs.some((program) => program.name === name)),
    }
  })
  handle('nexus:open-log-dir', async () => {
    mkdirSync(stored.logDir, { recursive: true })
    const problem = await shell.openPath(stored.logDir)
    if (problem) throw new Error(problem)
  })
  /** The report the person last saw. Only this text is ever copied. */
  let report = ''
  handle('nexus:create-report', async () => {
    const [winget, log] = await Promise.all([wingetVersion(), readNewestLog(stored.logDir)])
    report = createReport({
      nexus: app.getVersion(), windows: os.release(), winget, log, user: os.userInfo().username, pc: os.hostname(),
    })
    return report
  })
  handle('nexus:send-report', async () => {
    if (!report) throw new Error('There is no report to send')
    clipboard.writeText(report)
    const issue = new URL(`https://github.com/${repository}/issues/new`)
    issue.searchParams.set('labels', 'bug')
    issue.searchParams.set('title', `Problem in NEXUS ${app.getVersion()}`)
    issue.searchParams.set('body', 'Paste the report from NEXUS here, then say what you were doing when it went wrong.\n\n')
    await shell.openExternal(issue.href)
  })
  handle('nexus:open-link', (link) => {
    if (typeof link === 'string' && Object.hasOwn(links, link)) return shell.openExternal(links[link])
  })

  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  nativeTheme.themeSource = stored.theme
  createWindow(() => queue.state.running || preparing)
  if (portableFile) {
    void cleanUpAfterUpdate(portableFile)
    try {
      placeShortcut(portableFile, stored.shortcutMade)
      if (!stored.shortcutMade) save({ shortcutMade: true })
    } catch {
      // NEXUS works just as well without a shortcut, and tries again next time.
    }
  }
}

/** Puts NEXUS on the desktop the first time, and repairs the shortcut after NEXUS was moved. */
function placeShortcut(target: string, alreadyMade: boolean) {
  const plan = planShortcut(app.getPath('desktop'), alreadyMade, (link) => shell.readShortcutLink(link).target)
  if (plan && !shell.writeShortcutLink(plan.file, plan.operation, { target, cwd: path.dirname(target) })) {
    throw new Error('Windows could not save the shortcut')
  }
}

/** A program's icon as image data. */
async function readIcon(program: ProgramEntry): Promise<string | null> {
  const file = program.icon.replaceAll('"', '').replace(/,\s*-?\d+$/, '').trim()
  if (!/^[a-z]:\\/i.test(file)) return null
  const read = (picture: string) => {
    const image = nativeImage.createFromPath(picture)
    return image.isEmpty() ? null : image.resize({ width: 48 }).toDataURL()
  }
  if (!program.storePackage) {
    await access(file)
    return file.toLowerCase().endsWith('.ico') ? read(file) : (await app.getFileIcon(file, { size: 'normal' })).toDataURL()
  }
  // Store apps name a logo such as Logo.png, but often only have Logo.scale-200.png.
  const { dir, name } = path.parse(file)
  const logos = (await readdir(dir)).filter((entry) => entry.startsWith(`${name}.`) && !entry.includes('contrast'))
  const logo = logos.find((entry) => entry.includes('scale-200')) ?? logos[0]
  return read(path.join(dir, logo))
}

/** Registers an action that only NEXUS's own page may call. */
function handle(channel: string, action: (argument: unknown) => unknown) {
  ipcMain.handle(channel, (event, argument: unknown) => {
    const url = event.senderFrame?.url ?? ''
    const trusted = devUrl ? url.startsWith(devUrl) : url.split(/[?#]/)[0] === pathToFileURL(indexFile).href
    if (!trusted || event.senderFrame !== win?.webContents.mainFrame) throw new Error('Request refused')
    return action(argument)
  })
}

function overlay() {
  return { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#c9ccd1' : '#3b3f45', height: 51 }
}

function applyTheme(theme: Settings['theme']) {
  nativeTheme.themeSource = theme
  win?.setTitleBarOverlay(overlay())
}

function createWindow(isBusy: () => boolean) {
  win = new BrowserWindow({
    title: 'NEXUS Installer',
    width: 1220,
    height: 800,
    minWidth: 920,
    minHeight: 600,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#131416' : '#f4f5f7',
    icon: app.isPackaged ? undefined : path.join(import.meta.dirname, '../build/icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay(),
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
    },
  })
  win.removeMenu()
  win.once('ready-to-show', () => win?.show())
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.on('close', (event) => {
    if (!isBusy()) return
    const choice = dialog.showMessageBoxSync(win!, {
      type: 'warning',
      title: 'NEXUS Installer',
      message: 'NEXUS is still working',
      detail: 'If you close NEXUS now, what it is doing may still finish, but the rest of the queue is dropped.',
      buttons: ['Keep NEXUS open', 'Close anyway'],
      defaultId: 0,
      cancelId: 0,
    })
    if (choice === 0) event.preventDefault()
  })
  win.on('closed', () => (win = null))

  if (devUrl) void win.loadURL(devUrl)
  else void win.loadFile(indexFile)
}
