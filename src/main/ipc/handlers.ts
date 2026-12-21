import { promises as fs } from 'node:fs'
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { IPC } from '../../shared/constants/ipc'
import {
  clipboardTextSchema,
  sessionIdSchema,
  sessionOpenRequestSchema
} from '../../shared/schemas/connection'
import {
  MAX_IMPORT_BYTES,
  folderRenameSchema,
  savedConnectionIdSchema,
  savedConnectionInputSchema
} from '../../shared/schemas/saved-connection'
import type { ConnectionManager } from '../services/connection-manager'
import type { ConnectionStore } from '../services/connection-store'
import { readClipboardText, writeClipboardText } from '../services/clipboard'

/**
 * Only frames loaded from our own renderer may call IPC. In development that is
 * the Vite dev server; in production the packaged index.html.
 */
export function isTrustedSender(event: IpcMainInvokeEvent, devServerUrl?: string): boolean {
  const url = event.senderFrame?.url ?? ''
  if (devServerUrl && url.startsWith(devServerUrl)) return true
  return url.startsWith('file://') && url.includes('/renderer/index.html')
}

class IpcError extends Error {}

function guard(event: IpcMainInvokeEvent, devServerUrl?: string): void {
  if (!isTrustedSender(event, devServerUrl)) throw new IpcError('Untrusted IPC sender')
}

function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } }, value: unknown): T {
  const r = schema.safeParse(value)
  if (!r.success) throw new IpcError(r.error.issues.map((i) => i.message).join('; '))
  return r.data
}

export function registerIpcHandlers(
  manager: ConnectionManager,
  store: ConnectionStore,
  devServerUrl?: string
): void {
  ipcMain.handle(IPC.sessionOpen, async (event, raw: unknown) => {
    guard(event, devServerUrl)
    const req = parse(sessionOpenRequestSchema, raw)
    return manager.open(event.sender, req)
  })

  ipcMain.handle(IPC.sessionClose, (event, raw: unknown) => {
    guard(event, devServerUrl)
    manager.close(event.sender, parse(sessionIdSchema, raw))
  })

  ipcMain.handle(IPC.clipboardRead, (event) => {
    guard(event, devServerUrl)
    return readClipboardText()
  })

  ipcMain.handle(IPC.clipboardWrite, (event, raw: unknown) => {
    guard(event, devServerUrl)
    return writeClipboardText(parse(clipboardTextSchema, raw))
  })

  ipcMain.handle(IPC.savedList, (event) => {
    guard(event, devServerUrl)
    return store.list()
  })

  ipcMain.handle(IPC.savedSave, (event, raw: unknown) => {
    guard(event, devServerUrl)
    return store.save(parse(savedConnectionInputSchema, raw))
  })

  ipcMain.handle(IPC.savedRemove, (event, raw: unknown) => {
    guard(event, devServerUrl)
    return store.remove(parse(savedConnectionIdSchema, raw))
  })

  ipcMain.handle(IPC.savedGetPassword, (event, raw: unknown) => {
    guard(event, devServerUrl)
    return store.getPassword(parse(savedConnectionIdSchema, raw))
  })

  ipcMain.handle(IPC.savedMarkUsed, (event, raw: unknown) => {
    guard(event, devServerUrl)
    return store.markUsed(parse(savedConnectionIdSchema, raw))
  })

  ipcMain.handle(IPC.savedCanSavePasswords, (event) => {
    guard(event, devServerUrl)
    return store.canSavePasswords()
  })

  ipcMain.handle(IPC.savedDuplicate, (event, raw: unknown) => {
    guard(event, devServerUrl)
    return store.duplicate(parse(savedConnectionIdSchema, raw))
  })

  ipcMain.handle(IPC.savedRenameFolder, (event, raw: unknown) => {
    guard(event, devServerUrl)
    return store.renameFolder(parse(folderRenameSchema, raw))
  })

  // The file paths come from a native dialog the user answered, never from the renderer.
  ipcMain.handle(IPC.savedExport, async (event) => {
    guard(event, devServerUrl)
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: 'Export sessions',
      defaultPath: 'truevnc-sessions.json',
      filters: [{ name: 'TrueVNC sessions', extensions: ['json'] }]
    }
    const r = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (r.canceled || !r.filePath) return null
    const data = await store.exportAll()
    await fs.writeFile(r.filePath, JSON.stringify(data, null, 2), 'utf8')
    return { path: r.filePath, count: data.sessions.length }
  })

  ipcMain.handle(IPC.savedImport, async (event) => {
    guard(event, devServerUrl)
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: 'Import sessions',
      properties: ['openFile' as const],
      filters: [{ name: 'TrueVNC sessions', extensions: ['json'] }]
    }
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const file = r.filePaths[0]
    if (r.canceled || !file) return null
    const { size } = await fs.stat(file)
    if (size > MAX_IMPORT_BYTES) throw new Error('That file is too large to be a sessions file')
    let data: unknown
    try {
      data = JSON.parse(await fs.readFile(file, 'utf8'))
    } catch {
      throw new Error('That file is not valid JSON')
    }
    return store.importAll(data)
  })
}
