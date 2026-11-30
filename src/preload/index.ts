import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC } from '../shared/constants/ipc'
import type { SessionEvent, TrueVncApi } from '../shared/types/api'

/**
 * The renderer's entire view of the system. Each method maps to one
 * allowlisted IPC channel; arguments are validated again in the main process.
 */
const api: TrueVncApi = {
  platform: process.platform,
  session: {
    open: (request) => ipcRenderer.invoke(IPC.sessionOpen, request),
    close: (sessionId) => ipcRenderer.invoke(IPC.sessionClose, sessionId),
    onEvent: (listener) => {
      const handler = (_e: IpcRendererEvent, event: SessionEvent): void => listener(event)
      ipcRenderer.on(IPC.sessionEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC.sessionEvent, handler)
      }
    }
  },
  clipboard: {
    readText: () => ipcRenderer.invoke(IPC.clipboardRead),
    writeText: (text) => ipcRenderer.invoke(IPC.clipboardWrite, text)
  }
}

contextBridge.exposeInMainWorld('truevnc', api)
