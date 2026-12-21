import type { SessionOpenRequest } from '../schemas/connection'
import type {
  ImportResult,
  SavedConnection,
  SavedConnectionInput
} from '../schemas/saved-connection'

export interface SessionOpenResult {
  sessionId: string
  /** Loopback WebSocket URL with a one-time token, handed to noVNC. */
  url: string
}

export type SessionEvent =
  | { sessionId: string; type: 'tcp-connected' }
  | { sessionId: string; type: 'error'; message: string }
  | { sessionId: string; type: 'closed' }

/** The only API the renderer can reach (exposed by the preload as `window.truevnc`). */
export interface TrueVncApi {
  platform: 'win32' | 'linux' | 'darwin' | string
  session: {
    open(request: SessionOpenRequest): Promise<SessionOpenResult>
    close(sessionId: string): Promise<void>
    onEvent(listener: (event: SessionEvent) => void): () => void
  }
  clipboard: {
    readText(): Promise<string>
    writeText(text: string): Promise<void>
  }
  saved: {
    list(): Promise<SavedConnection[]>
    save(input: SavedConnectionInput): Promise<SavedConnection>
    remove(id: string): Promise<void>
    /** Decrypted password for one saved connection, or null if none is stored. */
    getPassword(id: string): Promise<string | null>
    markUsed(id: string): Promise<void>
    /** False when the OS has no secure key store to encrypt passwords with. */
    canSavePasswords(): Promise<boolean>
    /** Copies a session (with its saved password) and returns the copy. */
    duplicate(id: string): Promise<SavedConnection>
    /** Renames or moves a folder; returns how many sessions moved. */
    renameFolder(from: string, to: string): Promise<number>
    /** Asks where to save, then writes every session without passwords. Null if cancelled. */
    exportToFile(): Promise<{ path: string; count: number } | null>
    /** Asks for a file and adds its sessions. Null if cancelled. */
    importFromFile(): Promise<ImportResult | null>
  }
}
