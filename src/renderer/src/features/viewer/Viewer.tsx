import { useEffect, useRef, useState } from 'react'
import RFB from '@novnc/novnc'
import type { ConnectTarget } from '../connections/ConnectForm'
import type { ScalingMode } from '@shared/schemas/saved-connection'
import { cleanIpcError } from '../../lib/ipc-error'

export type ViewerStatus = 'connecting' | 'connected' | 'disconnected'
type Status = ViewerStatus

export interface ViewerExit {
  /** What went wrong, or null for a clean end. */
  error: string | null
  /** The user pressed Disconnect (or cancelled the password prompt). */
  userInitiated: boolean
  /** The session got past authentication at least once. */
  wasConnected: boolean
}

const SCALING_LABEL: Record<ScalingMode, string> = {
  fit: 'Fit to window',
  original: 'Original size',
  remote: 'Resize remote'
}
const NEXT_SCALING: Record<ScalingMode, ScalingMode> = { fit: 'original', original: 'remote', remote: 'fit' }

interface CredentialPrompt {
  needsUsername: boolean
}

const button =
  'rounded-md px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-indigo-400/50 disabled:opacity-40'

/**
 * Remote desktop view. noVNC owns the canvas and all framebuffer rendering;
 * React state here only changes on lifecycle events (connect, disconnect,
 * auth prompts), never per frame.
 */
export function Viewer(props: {
  target: ConnectTarget
  /** False while another tab is in front: the session keeps running but stays hidden. */
  active?: boolean
  onStatus?: (status: ViewerStatus, desktopName: string) => void
  onExit: (exit: ViewerExit) => void
}): React.JSX.Element {
  const { target } = props
  const active = props.active ?? true
  const activeRef = useRef(active)
  activeRef.current = active
  const connectedRef = useRef(false)
  const onStatusRef = useRef(props.onStatus)
  onStatusRef.current = props.onStatus
  const screenRef = useRef<HTMLDivElement>(null)
  const rfbRef = useRef<RFB | null>(null)
  const errorRef = useRef<string | null>(null)
  const onExitRef = useRef(props.onExit)
  onExitRef.current = props.onExit
  const exit = (error: string | null, userInitiated: boolean): void =>
    onExitRef.current({ error, userInitiated, wasConnected: connectedRef.current })

  const [status, setStatus] = useState<Status>('connecting')
  const [desktopName, setDesktopName] = useState('')
  const [scaleMode, setScaleMode] = useState<ScalingMode>(target.options.scaling)
  const [viewOnly, setViewOnly] = useState(target.options.viewOnly)

  useEffect(() => {
    onStatusRef.current?.(status, desktopName)
  }, [status, desktopName])

  // Bring keyboard focus to the remote desktop when its tab comes to the front.
  useEffect(() => {
    if (active && status === 'connected') rfbRef.current?.focus()
  }, [active, status])
  const [prompt, setPrompt] = useState<CredentialPrompt | null>(null)

  useEffect(() => {
    let cancelled = false
    let sessionId: string | null = null
    let lastClipboardSent: string | null = null
    const screen = screenRef.current
    if (!screen) return

    const fail = (message: string): void => {
      errorRef.current ??= message
    }

    const unsubscribe = window.truevnc.session.onEvent((event) => {
      if (event.sessionId === sessionId && event.type === 'error') fail(event.message)
    })

    // Local -> remote clipboard: push when the window regains focus.
    const syncLocalClipboard = async (): Promise<void> => {
      const rfb = rfbRef.current
      if (!rfb || !activeRef.current || rfb.viewOnly) return
      try {
        const text = await window.truevnc.clipboard.readText()
        if (text && text !== lastClipboardSent) {
          lastClipboardSent = text
          rfb.clipboardPasteFrom(text)
        }
      } catch {
        /* clipboard unavailable: ignore */
      }
    }
    const onFocus = (): void => void syncLocalClipboard()

    void (async () => {
      let opened: { sessionId: string; url: string }
      try {
        opened = await window.truevnc.session.open({ host: target.host, port: target.port })
      } catch (err) {
        if (!cancelled) onExitRef.current({ error: cleanIpcError(err), userInitiated: false, wasConnected: false })
        return
      }
      sessionId = opened.sessionId
      if (cancelled) {
        void window.truevnc.session.close(opened.sessionId)
        return
      }

      const rfb = new RFB(screen, opened.url, {
        shared: target.options.shared,
        credentials:
          target.username || target.password
            ? { username: target.username || undefined, password: target.password }
            : undefined
      })
      rfbRef.current = rfb
      rfb.scaleViewport = target.options.scaling === 'fit'
      rfb.resizeSession = target.options.scaling === 'remote'
      rfb.viewOnly = target.options.viewOnly
      rfb.qualityLevel = target.options.quality
      rfb.compressionLevel = target.options.compression
      rfb.showDotCursor = target.options.showDotCursor
      rfb.focusOnClick = true
      rfb.background = '#000000'

      rfb.addEventListener('connect', () => {
        connectedRef.current = true
        setStatus('connected')
        if (activeRef.current) rfb.focus()
        void syncLocalClipboard()
      })
      rfb.addEventListener('disconnect', (e) => {
        rfbRef.current = null
        setStatus('disconnected')
        // The bridge reports the TCP-level reason over IPC; give it a moment to
        // arrive so the user sees "Connection refused" rather than a generic message.
        setTimeout(() => {
          if (!e.detail.clean) fail(`Lost connection to ${target.host}:${target.port}.`)
          if (!cancelled)
            onExitRef.current({
              error: errorRef.current,
              userInitiated: false,
              wasConnected: connectedRef.current
            })
        }, 200)
      })
      rfb.addEventListener('credentialsrequired', (e) => {
        setPrompt({ needsUsername: e.detail.types.includes('username') })
      })
      rfb.addEventListener('securityfailure', (e) => {
        fail(
          e.detail.reason
            ? `Authentication failed: ${e.detail.reason}`
            : 'Authentication failed. Check the password, or the server may require a security type TrueVNC does not support yet.'
        )
      })
      rfb.addEventListener('desktopname', (e) => setDesktopName(e.detail.name))
      rfb.addEventListener('clipboard', (e) => {
        lastClipboardSent = e.detail.text
        void window.truevnc.clipboard.writeText(e.detail.text).catch(() => undefined)
      })
      window.addEventListener('focus', onFocus)
    })()

    return () => {
      cancelled = true
      unsubscribe()
      window.removeEventListener('focus', onFocus)
      const rfb = rfbRef.current
      rfbRef.current = null
      try {
        rfb?.disconnect()
      } catch {
        /* already closed */
      }
      if (sessionId) void window.truevnc.session.close(sessionId)
    }
  }, [target])

  useEffect(() => {
    const rfb = rfbRef.current
    if (!rfb) return
    rfb.scaleViewport = scaleMode === 'fit'
    rfb.resizeSession = scaleMode === 'remote'
    rfb.viewOnly = viewOnly
  }, [scaleMode, viewOnly, status])

  function toggleFullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen()
  }

  const title = desktopName || `${target.host}:${target.port}`

  return (
    <div className={`h-full flex-col bg-black ${active ? 'flex' : 'hidden'}`} data-testid="viewer">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-white/10 bg-zinc-900 px-2 text-zinc-100">
        <button className={button} onClick={() => exit(null, true)} title="Disconnect">
          Disconnect
        </button>
        <span
          className={`h-2 w-2 rounded-full ${status === 'connected' ? 'bg-emerald-400' : status === 'connecting' ? 'animate-pulse bg-amber-400' : 'bg-zinc-500'}`}
          aria-hidden
        />
        <span className="truncate text-sm" data-testid="viewer-title">
          {title}
        </span>
        <span className="text-xs text-zinc-400" data-testid="viewer-status">
          {status === 'connecting' ? 'Connecting…' : status === 'connected' ? 'Connected' : 'Disconnected'}
        </span>
        <span
          className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300"
          title="VNC traffic on this connection is not encrypted. Use an SSH tunnel or VPN on untrusted networks."
        >
          Unencrypted
        </span>
        <div className="ml-auto flex items-center gap-1">
          <button
            className={`${button} ${viewOnly ? 'bg-sky-500/20 text-sky-200' : ''}`}
            aria-pressed={viewOnly}
            onClick={() => setViewOnly((v) => !v)}
            title="View only: your mouse and keyboard are not sent to the remote computer"
          >
            View only
          </button>
          <button
            className={button}
            disabled={status !== 'connected' || viewOnly}
            onClick={() => rfbRef.current?.sendCtrlAltDel()}
          >
            Ctrl+Alt+Del
          </button>
          <button
            className={button}
            onClick={() => setScaleMode((m) => NEXT_SCALING[m])}
            title="Switch between fit to window, original size, and resizing the remote desktop to this window"
          >
            {SCALING_LABEL[scaleMode]}
          </button>
          <button className={button} onClick={toggleFullscreen}>
            Fullscreen
          </button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={screenRef} className="absolute inset-0" data-testid="vnc-screen" />
        {prompt && (
          <CredentialsDialog
            needsUsername={prompt.needsUsername}
            initialUsername={target.username}
            onCancel={() => {
              setPrompt(null)
              exit('Authentication cancelled.', false)
            }}
            onSubmit={(creds) => {
              setPrompt(null)
              rfbRef.current?.sendCredentials(creds)
            }}
          />
        )}
      </div>
    </div>
  )
}

function CredentialsDialog(props: {
  needsUsername: boolean
  initialUsername: string
  onSubmit: (c: { username?: string; password: string }) => void
  onCancel: () => void
}): React.JSX.Element {
  const [username, setUsername] = useState(props.initialUsername)
  const [password, setPassword] = useState('')
  const field =
    'w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-indigo-500'
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/60">
      <form
        className="w-80 space-y-3 rounded-xl border border-zinc-800 bg-zinc-900 p-5 text-zinc-100"
        onSubmit={(e) => {
          e.preventDefault()
          props.onSubmit(props.needsUsername ? { username, password } : { password })
        }}
      >
        <h2 className="text-sm font-semibold">This server requires authentication</h2>
        {props.needsUsername && (
          <input
            className={field}
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoFocus={!props.initialUsername}
          />
        )}
        <input
          className={field}
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoFocus={!props.needsUsername || Boolean(props.initialUsername)}
        />
        <div className="flex justify-end gap-2">
          <button type="button" className={button} onClick={props.onCancel}>
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            Continue
          </button>
        </div>
      </form>
    </div>
  )
}
