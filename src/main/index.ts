import { app, BrowserWindow, safeStorage } from 'electron'
import path from 'node:path'
import log from 'electron-log/main'
import { IPC } from '../shared/constants/ipc'
import { TcpBridge } from './services/tcp-bridge'
import { ConnectionManager } from './services/connection-manager'
import { ConnectionStore } from './services/connection-store'
import { registerIpcHandlers } from './ipc/handlers'
import { createMainWindow } from './windows/main-window'
import { applySecurityPolicies } from './security'

log.initialize()

// Only trust the dev server URL when running unpackaged.
const devServerUrl = !app.isPackaged ? process.env['ELECTRON_RENDERER_URL'] : undefined

// Tests point the unpackaged app at a throwaway profile so saved connections
// from one run do not leak into the next.
const testUserData = !app.isPackaged ? process.env['TRUEVNC_USER_DATA_DIR'] : undefined
if (testUserData) app.setPath('userData', testUserData)
// Playwright forces --password-store=basic; tests that need a real keyring
// (e.g. "gnome-libsecret") put it back here. Unpackaged builds only.
const testPasswordStore = !app.isPackaged ? process.env['TRUEVNC_PASSWORD_STORE'] : undefined
if (testPasswordStore) app.commandLine.appendSwitch('password-store', testPasswordStore)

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
    const store = new ConnectionStore(
      path.join(app.getPath('userData'), 'connections.json'),
      {
        // On Linux without a keyring, Electron falls back to a hard-coded key
        // ("basic_text"). That is obfuscation, not encryption, so refuse it.
        isAvailable: async () =>
          (await safeStorage.isAsyncEncryptionAvailable()) &&
          (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
        encrypt: (plain) => safeStorage.encryptStringAsync(plain),
        decrypt: (cipher) => safeStorage.decryptStringAsync(cipher)
      }
    )
    registerIpcHandlers(manager, store, devServerUrl)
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
