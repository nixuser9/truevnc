/** Turns an ipcRenderer.invoke rejection into a message fit to show the user. */
export function cleanIpcError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  // Electron prefixes invoke errors with "Error invoking remote method '...': Error: ".
  return msg.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
}
