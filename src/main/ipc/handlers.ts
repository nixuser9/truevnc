import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { IPC } from '../../shared/constants/ipc'
import {
  clipboardTextSchema,
  sessionIdSchema,
  sessionOpenRequestSchema
} from '../../shared/schemas/connection'
import type { ConnectionManager } from '../services/connection-manager'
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

export function registerIpcHandlers(manager: ConnectionManager, devServerUrl?: string): void {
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
}
