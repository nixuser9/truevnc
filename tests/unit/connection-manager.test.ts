import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'

vi.mock('electron-log/main', () => ({ default: { info: vi.fn(), warn: vi.fn() } }))

const { ConnectionManager } = await import('../../src/main/services/connection-manager')
const { TcpBridge } = await import('../../src/main/services/tcp-bridge')

class FakeOwner extends EventEmitter {
  sent: Array<{ channel: string; payload: unknown }> = []
  destroyed = false
  constructor(public id: number) {
    super()
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
  send(channel: string, payload: unknown): void {
    this.sent.push({ channel, payload })
  }
  destroy(): void {
    this.destroyed = true
    this.emit('destroyed')
  }
}

describe('ConnectionManager', () => {
  it('routes events only to the owning window', async () => {
    const bridge = new TcpBridge()
    const manager = new ConnectionManager(bridge, 'evt')
    const a = new FakeOwner(1)
    const b = new FakeOwner(2)
    const { sessionId } = await manager.open(a, { host: '127.0.0.1', port: 5900 })
    bridge.emit('event', { sessionId, type: 'error', message: 'boom' })
    expect(a.sent).toEqual([{ channel: 'evt', payload: { sessionId, type: 'error', message: 'boom' } }])
    expect(b.sent).toEqual([])
    await manager.shutdown()
  })

  it('ignores close requests from a window that does not own the session', async () => {
    const bridge = new TcpBridge()
    const manager = new ConnectionManager(bridge, 'evt')
    const { sessionId } = await manager.open(new FakeOwner(1), { host: '127.0.0.1', port: 5900 })
    manager.close(new FakeOwner(2), sessionId)
    expect(bridge.sessionCount).toBe(1)
    await manager.shutdown()
  })

  it('closes every session when the owning window is destroyed', async () => {
    const bridge = new TcpBridge()
    const manager = new ConnectionManager(bridge, 'evt')
    const owner = new FakeOwner(1)
    await manager.open(owner, { host: '127.0.0.1', port: 5900 })
    await manager.open(owner, { host: '127.0.0.1', port: 5901 })
    expect(bridge.sessionCount).toBe(2)
    owner.destroy()
    expect(bridge.sessionCount).toBe(0)
    await manager.shutdown()
  })
})
