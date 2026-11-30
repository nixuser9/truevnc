import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createServer, type Server, type Socket } from 'node:net'
import { createHash, randomBytes } from 'node:crypto'
import WebSocket from 'ws'
import { CLOSE_CODES, TcpBridge, type BridgeEvent } from '../../src/main/services/tcp-bridge'

/** A TCP server that echoes everything back. */
async function echoServer(): Promise<{ server: Server; port: number; sockets: Socket[] }> {
  const sockets: Socket[] = []
  const server = createServer((s) => {
    sockets.push(s)
    s.on('error', () => undefined)
    s.pipe(s)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('no port')
  return { server, port: addr.port, sockets }
}

function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    ws.binaryType = 'nodebuffer'
    ws.once('open', () => resolve(ws))
    ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)))
    ws.once('error', reject)
  })
}

function closed(ws: WebSocket): Promise<{ code: number; reason: string }> {
  return new Promise((resolve) => ws.once('close', (code, reason) => resolve({ code, reason: reason.toString() })))
}

describe('TcpBridge', () => {
  let bridge: TcpBridge
  let echo: Awaited<ReturnType<typeof echoServer>>
  const events: BridgeEvent[] = []

  beforeEach(async () => {
    events.length = 0
    bridge = new TcpBridge({ maxSessions: 3, tokenTtlMs: 500, connectTimeoutMs: 1000 })
    bridge.on('event', (e) => events.push(e))
    await bridge.start()
    echo = await echoServer()
  })

  afterEach(async () => {
    await bridge.stop()
    echo.sockets.forEach((s) => s.destroy())
    await new Promise((r) => echo.server.close(r))
  })

  it('listens on loopback only and builds a tokenised URL', () => {
    const { url } = bridge.createSession({ host: '127.0.0.1', port: echo.port })
    expect(url).toMatch(new RegExp(`^ws://127\\.0\\.0\\.1:${bridge.listeningPort}/session/[\\w-]+\\?token=[\\w-]{43}$`))
  })

  it('forwards bytes in order in both directions', async () => {
    const { url } = bridge.createSession({ host: '127.0.0.1', port: echo.port })
    const ws = await openWs(url)
    const payload = randomBytes(8 * 1024 * 1024)
    const received: Buffer[] = []
    let total = 0
    const done = new Promise<void>((resolve) =>
      ws.on('message', (d: Buffer) => {
        received.push(d)
        total += d.length
        if (total >= payload.length) resolve()
      })
    )
    for (let i = 0; i < payload.length; i += 64 * 1024) ws.send(payload.subarray(i, i + 64 * 1024))
    await done
    const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
    expect(sha(Buffer.concat(received))).toBe(sha(payload))
    expect(events).toContainEqual(expect.objectContaining({ type: 'tcp-connected' }))
    ws.close()
  })

  it('rejects a wrong token', async () => {
    const { url } = bridge.createSession({ host: '127.0.0.1', port: echo.port })
    const bad = url.replace(/token=.*/, `token=${randomBytes(32).toString('base64url')}`)
    await expect(openWs(bad)).rejects.toThrow('HTTP 401')
  })

  it('rejects an unknown session and a missing token', async () => {
    const { url } = bridge.createSession({ host: '127.0.0.1', port: echo.port })
    await expect(openWs(url.replace(/session\/[\w-]+/, 'session/nope'))).rejects.toThrow('HTTP 401')
    await expect(openWs(url.replace(/\?token=.*/, ''))).rejects.toThrow('HTTP 401')
  })

  it('accepts each token only once', async () => {
    const { url } = bridge.createSession({ host: '127.0.0.1', port: echo.port })
    const ws = await openWs(url)
    await expect(openWs(url)).rejects.toThrow('HTTP 401')
    ws.close()
  })

  it('expires unused tokens', async () => {
    const { url } = bridge.createSession({ host: '127.0.0.1', port: echo.port })
    await new Promise((r) => setTimeout(r, 650))
    await expect(openWs(url)).rejects.toThrow('HTTP 401')
    expect(bridge.sessionCount).toBe(0)
  })

  it('enforces the session limit', () => {
    for (let i = 0; i < 3; i++) bridge.createSession({ host: '127.0.0.1', port: echo.port })
    expect(() => bridge.createSession({ host: '127.0.0.1', port: echo.port })).toThrow(/Too many open sessions/)
  })

  it('reports connection refused with an actionable message', async () => {
    const port = echo.port
    await new Promise((r) => echo.server.close(r))
    echo.server = createServer() // keep afterEach happy
    await new Promise<void>((r) => echo.server.listen(0, '127.0.0.1', r))
    const { url, sessionId } = bridge.createSession({ host: '127.0.0.1', port })
    const ws = await openWs(url)
    const result = await closed(ws)
    expect(result.code).toBe(CLOSE_CODES.tcpError)
    expect(events).toContainEqual({
      sessionId,
      type: 'error',
      message: expect.stringContaining('Connection refused by 127.0.0.1:')
    })
    expect(events).toContainEqual({ sessionId, type: 'closed' })
    expect(bridge.sessionCount).toBe(0)
  })

  it('closes the TCP connection when the app closes the session', async () => {
    const { url, sessionId } = bridge.createSession({ host: '127.0.0.1', port: echo.port })
    const ws = await openWs(url)
    await new Promise((r) => setTimeout(r, 50))
    const remote = echo.sockets[0]!
    const remoteClosed = new Promise((r) => remote.once('close', r))
    const wsClosed = closed(ws)
    bridge.closeSession(sessionId)
    await remoteClosed
    expect((await wsClosed).code).toBe(CLOSE_CODES.closedByApp)
  })

  it('closes the WebSocket when the server hangs up', async () => {
    const { url } = bridge.createSession({ host: '127.0.0.1', port: echo.port })
    const ws = await openWs(url)
    await new Promise((r) => setTimeout(r, 50))
    const wsClosed = closed(ws)
    echo.sockets[0]!.destroy()
    expect((await wsClosed).code).toBe(CLOSE_CODES.tcpClosed)
  })

  it('rejects text frames', async () => {
    const { url } = bridge.createSession({ host: '127.0.0.1', port: echo.port })
    const ws = await openWs(url)
    const wsClosed = closed(ws)
    ws.send('hello')
    expect((await wsClosed).code).toBe(CLOSE_CODES.unsupportedData)
  })
})
