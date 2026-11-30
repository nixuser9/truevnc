import log from 'electron-log/main'
import { TcpBridge, type BridgeEvent, type BridgeTarget } from './tcp-bridge'

/** Something that can receive session events (a renderer's webContents). */
export interface SessionOwner {
  id: number
  isDestroyed(): boolean
  send(channel: string, payload: unknown): void
  once(event: 'destroyed', listener: () => void): unknown
}

/**
 * Tracks which window owns which bridge session, routes bridge events back
 * to that window only, and cleans up when the window goes away.
 */
export class ConnectionManager {
  private readonly owners = new Map<string, SessionOwner>()
  private readonly watched = new Set<number>()

  constructor(
    private readonly bridge: TcpBridge,
    private readonly eventChannel: string
  ) {
    bridge.on('event', (event) => this.route(event))
  }

  async open(owner: SessionOwner, target: BridgeTarget): Promise<{ sessionId: string; url: string }> {
    await this.bridge.start()
    const result = this.bridge.createSession(target)
    this.owners.set(result.sessionId, owner)
    if (!this.watched.has(owner.id)) {
      this.watched.add(owner.id)
      owner.once('destroyed', () => this.closeAllFor(owner.id))
    }
    // Host and port only: credentials never pass through the main process.
    log.info(`session ${result.sessionId} opened to ${target.host}:${target.port}`)
    return result
  }

  close(owner: SessionOwner, sessionId: string): void {
    if (this.owners.get(sessionId)?.id !== owner.id) return
    this.bridge.closeSession(sessionId)
  }

  closeAllFor(ownerId: number): void {
    this.watched.delete(ownerId)
    for (const [sessionId, owner] of this.owners) {
      if (owner.id === ownerId) this.bridge.closeSession(sessionId)
    }
  }

  async shutdown(): Promise<void> {
    await this.bridge.stop()
    this.owners.clear()
  }

  private route(event: BridgeEvent): void {
    const owner = this.owners.get(event.sessionId)
    if (event.type === 'error') log.warn(`session ${event.sessionId}: ${event.message}`)
    if (event.type === 'closed') {
      this.owners.delete(event.sessionId)
      log.info(`session ${event.sessionId} closed`)
    }
    if (owner && !owner.isDestroyed()) owner.send(this.eventChannel, event)
  }
}
