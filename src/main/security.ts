import { app, session } from 'electron'

/** Permissions the renderer may use. Everything else is denied. */
const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock'])

export function applySecurityPolicies(devServerUrl?: string): void {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission))
  })
  session.defaultSession.setPermissionCheckHandler((_wc, permission) =>
    ALLOWED_PERMISSIONS.has(permission)
  )

  app.on('web-contents-created', (_event, contents) => {
    // Never navigate away from the app shell.
    contents.on('will-navigate', (event, url) => {
      if (devServerUrl && url.startsWith(devServerUrl)) return
      event.preventDefault()
    })
    contents.on('will-attach-webview', (event) => event.preventDefault())
  })
}
