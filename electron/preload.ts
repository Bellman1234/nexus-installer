import { contextBridge, ipcRenderer } from 'electron'
import type { NexusApi } from '../src/types/index.ts'

function subscribe<T>(channel: string, listener: (value: T) => void) {
  const handler = (_event: unknown, value: T) => listener(value)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.off(channel, handler)
  }
}

// Only these named actions reach the interface. It never gets a command line or ipcRenderer itself.
const api: NexusApi = {
  getSnapshot: () => ipcRenderer.invoke('nexus:snapshot'),
  checkWinget: () => ipcRenderer.invoke('nexus:check-winget'),
  detectInstalled: () => ipcRenderer.invoke('nexus:detect-installed'),
  checkUpdates: () => ipcRenderer.invoke('nexus:check-updates'),
  install: (ids) => ipcRenderer.invoke('nexus:install', ids),
  listPrograms: () => ipcRenderer.invoke('nexus:list-programs'),
  uninstall: (ids) => ipcRenderer.invoke('nexus:uninstall', ids),
  removeLeftovers: (paths) => ipcRenderer.invoke('nexus:remove-leftovers', paths),
  removeFromList: (id) => ipcRenderer.invoke('nexus:remove-from-list', id),
  findDevices: () => ipcRenderer.invoke('nexus:find-devices'),
  runCheckup: () => ipcRenderer.invoke('nexus:run-checkup'),
  listWindowsSettings: () => ipcRenderer.invoke('nexus:list-windows-settings'),
  setWindowsSetting: (id, on) => ipcRenderer.invoke('nexus:set-windows-setting', { id, on }),
  createReport: () => ipcRenderer.invoke('nexus:create-report'),
  sendReport: () => ipcRenderer.invoke('nexus:send-report'),
  listStartupApps: () => ipcRenderer.invoke('nexus:list-startup-apps'),
  setStartupApp: (id, on) => ipcRenderer.invoke('nexus:set-startup-app', { id, on }),
  stopQueue: () => ipcRenderer.invoke('nexus:stop-queue'),
  skipCurrent: () => ipcRenderer.invoke('nexus:skip-current'),
  checkNexusUpdate: (automatic) => ipcRenderer.invoke('nexus:check-nexus-update', automatic),
  skipNexusUpdate: (version) => ipcRenderer.invoke('nexus:skip-nexus-update', version),
  installNexusUpdate: () => ipcRenderer.invoke('nexus:install-nexus-update'),
  saveSettings: (patch) => ipcRenderer.invoke('nexus:save-settings', patch),
  chooseLogDir: () => ipcRenderer.invoke('nexus:choose-log-dir'),
  saveList: () => ipcRenderer.invoke('nexus:save-list'),
  openList: () => ipcRenderer.invoke('nexus:open-list'),
  openLogDir: () => ipcRenderer.invoke('nexus:open-log-dir'),
  openLink: (link) => ipcRenderer.invoke('nexus:open-link', link),
  onQueue: (listener) => subscribe('nexus:queue', listener),
  onLog: (listener) => subscribe('nexus:log', listener),
  onNexusUpdateProgress: (listener) => subscribe('nexus:update-progress', listener),
}

contextBridge.exposeInMainWorld('nexus', api)
