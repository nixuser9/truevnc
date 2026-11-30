import { EventEmitter } from 'node:events'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { connect as tcpConnect, type Socket } from 'node:net'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type WebSocket, type RawData } from 'ws'
import {
  CONNECT_TIMEOUT_MS,
  MAX_SESSIONS,
  SESSION_TOKEN_TTL_MS
} from '../../shared/constants/limits'

/**
 * WebSocket-to-TCP bridge for noVNC.
 *
 * noVNC speaks RFB over a WebSocket. Instead of running websockify, the main
 * process hosts a tiny WebSocket server bound to 127.0.0.1 on a random port.
 *
 * Security model:
 * - Listens on loopback only, never on a public interface.
 * - The destination is fixed by the main process when a session is created
 *   (after IPC validation). A WebSocket client cannot choose where to connect.
 * - Each session URL carries a 256-bit random token, compared in constant
 *   time, valid once and only for a short TTL.
 * - Concurrent sessions are capped.
 *
 * Data handling: bytes are forwarded in order in both directions with
 * backpressure (the TCP socket is paused while the WebSocket send buffer is
 * full, and the WebSocket is paused while the TCP write buffer is full).
 * Payloads are never logged.
 */

export interface BridgeTarget {
  host: string
  port: number
}

export interface BridgeOptions {
  maxSessions?: number
  connectTimeoutMs?: number
  tokenTtlMs?: number
  /** Pause TCP reads when this many bytes are queued on the WebSocket. */
  highWaterMark?: number
  /** Largest single WebSocket message accepted from the renderer. */
  maxPayload?: number
}

export type BridgeEvent =
  | { sessionId: string; type: 'tcp-connected' }
  | { sessionId: string; type: 'error'; message: string }
  | { sessionId: string; type: 'closed' }

interface Session {
  id: string
  token: Buffer
  target: BridgeTarget
  state: 'pending' | 'active' | 'closed'
  expiresAt: number
  ws?: WebSocket
  tcp?: Socket
  connectTimer?: NodeJS.Timeout
  expiryTimer?: NodeJS.Timeout
  errorReported?: boolean
}

/** Close codes sent to noVNC (4000-4999 are application-defined). */
export const CLOSE_CODES = {
  normal: 1000,
  tcpError: 4001,
  tcpClosed: 4002,
  closedByApp: 4003,
  unsupportedData: 1003
} as const

/** Translate Node socket errors into messages a user can act on. */
export function describeSocketError(err: NodeJS.ErrnoException, target: BridgeTarget): string {
  const where = `${target.host}:${target.port}`
  switch (err.code) {
    case 'ECONNREFUSED':
      return `Connection refused by ${where}. Check that a VNC server is running and the port is correct.`
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return `Host "${target.host}" could not be found. Check the hostname or your DNS settings.`
    case 'ETIMEDOUT':
      return `Timed out connecting to ${where}. The host may be offline or blocked by a firewall.`
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return `${where} is unreachable from this network.`
    case 'ECONNRESET':
      return `The connection to ${where} was reset by the server.`
    default:
      return `Network error talking to ${where} (${err.code ?? err.message}).`
  }
}

function isLoopback(address: string | undefined): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function rejectUpgrade(socket: Duplex, status: number, text: string): void {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
  socket.destroy()
}

export class TcpBridge extends EventEmitter<{ event: [BridgeEvent] }> {
  private readonly opts: Required<BridgeOptions>
  private readonly sessions = new Map<string, Session>()
  private server?: Server
  private wss?: WebSocketServer
  private port = 0

  constructor(options: BridgeOptions = {}) {
    super()
    this.opts = {
      maxSessions: options.maxSessions ?? MAX_SESSIONS,
      connectTimeoutMs: options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS,
      tokenTtlMs: options.tokenTtlMs ?? SESSION_TOKEN_TTL_MS,
      highWaterMark: options.highWaterMark ?? 4 * 1024 * 1024,
      maxPayload: options.maxPayload ?? 16 * 1024 * 1024
    }
  }

  /** Start listening on 127.0.0.1 with an OS-assigned port. Idempotent. */
  async start(): Promise<number> {
    if (this.server) return this.port
    const server = createServer((_req, res) => {
      res.writeHead(404).end()
    })
    const wss = new WebSocketServer({ noServer: true, maxPayload: this.opts.maxPayload })
    server.on('upgrade', (req, socket, head) => this.handleUpgrade(wss, req, socket, head))
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw new Error('bridge failed to bind')
    this.server = server
    this.wss = wss
    this.port = addr.port
    return this.port
  }

  get listeningPort(): number {
    return this.port
  }

  get sessionCount(): number {
    return this.sessions.size
  }

  /** Reserve a session to `target` and return the one-time URL for noVNC. */
  createSession(target: BridgeTarget): { sessionId: string; url: string } {
    if (!this.server) throw new Error('bridge is not running')
    if (this.sessions.size >= this.opts.maxSessions) {
      throw new Error(
        `Too many open sessions (limit ${this.opts.maxSessions}). Close a session and try again.`
      )
    }
    const id = randomBytes(12).toString('base64url')
    const token = randomBytes(32)
    const session: Session = {
      id,
      token,
      target: { ...target },
      state: 'pending',
      expiresAt: Date.now() + this.opts.tokenTtlMs
    }
    session.expiryTimer = setTimeout(() => {
      if (session.state === 'pending') this.closeSession(id)
    }, this.opts.tokenTtlMs)
    session.expiryTimer.unref?.()
    this.sessions.set(id, session)
    const url = `ws://127.0.0.1:${this.port}/session/${id}?token=${token.toString('base64url')}`
    return { sessionId: id, url }
  }

  /** Tear down a session and every resource it holds. Safe to call repeatedly. */
  closeSession(id: string, code: number = CLOSE_CODES.closedByApp, reason = 'Session closed'): void {
    const s = this.sessions.get(id)
    if (!s) return
    const wasActive = s.state === 'active'
    s.state = 'closed'
    this.sessions.delete(id)
    clearTimeout(s.connectTimer)
    clearTimeout(s.expiryTimer)
    if (s.tcp) {
      s.tcp.removeAllListeners('data')
      s.tcp.destroy()
    }
    if (s.ws && s.ws.readyState <= 1) {
      // Close reasons are limited to 123 bytes.
      s.ws.close(code, Buffer.from(reason).subarray(0, 123).toString())
      // Do not wait forever for a close handshake.
      const ws = s.ws
      setTimeout(() => ws.terminate(), 2000).unref?.()
    }
    if (wasActive || s.ws) this.emit('event', { sessionId: id, type: 'closed' })
  }

  closeAll(): void {
    for (const id of [...this.sessions.keys()]) this.closeSession(id)
  }

  async stop(): Promise<void> {
    this.closeAll()
    this.wss?.close()
    const server = this.server
    this.server = undefined
    this.wss = undefined
    if (server) {
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }

  private handleUpgrade(wss: WebSocketServer, req: IncomingMessage, socket: Duplex, head: Buffer): void {
    socket.on('error', () => socket.destroy())
    if (!isLoopback(req.socket.remoteAddress)) return rejectUpgrade(socket, 403, 'Forbidden')

    let url: URL
    try {
      url = new URL(req.url ?? '/', 'ws://127.0.0.1')
    } catch {
      return rejectUpgrade(socket, 400, 'Bad Request')
    }
    const match = /^\/session\/([A-Za-z0-9_-]+)$/.exec(url.pathname)
    const session = match ? this.sessions.get(match[1]!) : undefined
    const presented = Buffer.from(url.searchParams.get('token') ?? '', 'base64url')
    if (
      !session ||
      session.state !== 'pending' ||
      Date.now() > session.expiresAt ||
      presented.length !== session.token.length ||
      !timingSafeEqual(presented, session.token)
    ) {
      return rejectUpgrade(socket, 401, 'Unauthorized')
    }

    // One-time use: from here on the token is spent.
    session.state = 'active'
    clearTimeout(session.expiryTimer)
    wss.handleUpgrade(req, socket, head, (ws) => this.attach(session, ws))
  }

  private reportError(s: Session, message: string): void {
    if (s.errorReported) return
    s.errorReported = true
    this.emit('event', { sessionId: s.id, type: 'error', message })
  }

  private attach(s: Session, ws: WebSocket): void {
    if (s.state !== 'active') {
      ws.terminate()
      return
    }
    s.ws = ws
    const { highWaterMark } = this.opts
    const tcp = tcpConnect({ host: s.target.host, port: s.target.port })
    s.tcp = tcp
    tcp.setNoDelay(true)
    tcp.setKeepAlive(true, 30_000)

    s.connectTimer = setTimeout(() => {
      const err = Object.assign(new Error('connect timeout'), { code: 'ETIMEDOUT' })
      this.reportError(s, describeSocketError(err, s.target))
      this.closeSession(s.id, CLOSE_CODES.tcpError, 'Connection timed out')
    }, this.opts.connectTimeoutMs)

    tcp.once('connect', () => {
      clearTimeout(s.connectTimer)
      this.emit('event', { sessionId: s.id, type: 'tcp-connected' })
    })

    // TCP -> WebSocket, pausing the socket while the WebSocket is backed up.
    let tcpPaused = false
    tcp.on('data', (chunk: Buffer) => {
      if (ws.readyState !== ws.OPEN) return
      ws.send(chunk, { binary: true }, () => {
        if (tcpPaused && ws.bufferedAmount < highWaterMark / 2) {
          tcpPaused = false
          tcp.resume()
        }
      })
      if (!tcpPaused && ws.bufferedAmount >= highWaterMark) {
        tcpPaused = true
        tcp.pause()
      }
    })

    // WebSocket -> TCP, pausing the WebSocket while the TCP write buffer is full.
    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (!isBinary) {
        this.closeSession(s.id, CLOSE_CODES.unsupportedData, 'Binary frames only')
        return
      }
      const buf = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer)
      if (!tcp.write(buf)) {
        ws.pause()
        tcp.once('drain', () => ws.resume())
      }
    })

    tcp.on('error', (err: NodeJS.ErrnoException) => {
      this.reportError(s, describeSocketError(err, s.target))
      this.closeSession(s.id, CLOSE_CODES.tcpError, 'Connection to server failed')
    })
    tcp.on('close', () => {
      this.closeSession(s.id, CLOSE_CODES.tcpClosed, 'Server closed the connection')
    })
    ws.on('close', () => this.closeSession(s.id, CLOSE_CODES.normal, 'Client disconnected'))
    ws.on('error', () => this.closeSession(s.id, CLOSE_CODES.normal, 'WebSocket error'))
  }
}
