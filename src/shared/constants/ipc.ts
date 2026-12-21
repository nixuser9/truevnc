/** Every IPC channel the renderer may use. Nothing outside this list is exposed. */
export const IPC = {
  sessionOpen: 'session:open',
  sessionClose: 'session:close',
  sessionEvent: 'session:event',
  clipboardRead: 'clipboard:read',
  clipboardWrite: 'clipboard:write',
  savedList: 'saved:list',
  savedSave: 'saved:save',
  savedRemove: 'saved:remove',
  savedGetPassword: 'saved:get-password',
  savedMarkUsed: 'saved:mark-used',
  savedCanSavePasswords: 'saved:can-save-passwords',
  savedDuplicate: 'saved:duplicate',
  savedRenameFolder: 'saved:rename-folder',
  savedExport: 'saved:export',
  savedImport: 'saved:import'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
