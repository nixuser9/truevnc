import type { SessionOpenRequest } from '../schemas/connection'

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
}
