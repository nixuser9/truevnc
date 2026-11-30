/** Every IPC channel the renderer may use. Nothing outside this list is exposed. */
export const IPC = {
  sessionOpen: 'session:open',
  sessionClose: 'session:close',
  sessionEvent: 'session:event',
  clipboardRead: 'clipboard:read',
  clipboardWrite: 'clipboard:write'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
