import { app, BrowserWindow } from 'electron'
import log from 'electron-log/main'
import { IPC } from '../shared/constants/ipc'
import { TcpBridge } from './services/tcp-bridge'
import { ConnectionManager } from './services/connection-manager'
import { registerIpcHandlers } from './ipc/handlers'
import { createMainWindow } from './windows/main-window'
import { applySecurityPolicies } from './security'

log.initialize()

// Only trust the dev server URL when running unpackaged.
const devServerUrl = !app.isPackaged ? process.env['ELECTRON_RENDERER_URL'] : undefined

const manager = new ConnectionManager(new TcpBridge(), IPC.sessionEvent)

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  void app.whenReady().then(() => {
    applySecurityPolicies(devServerUrl)
    registerIpcHandlers(manager, devServerUrl)
    createMainWindow(devServerUrl)
    log.info(`TrueVNC ${app.getVersion()} started on ${process.platform}`)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow(devServerUrl)
    })
  })

  app.on('window-all-closed', () => app.quit())

  let shuttingDown = false
  app.on('before-quit', (event) => {
    if (shuttingDown) return
    shuttingDown = true
    event.preventDefault()
    void manager.shutdown().finally(() => app.quit())
  })
}
