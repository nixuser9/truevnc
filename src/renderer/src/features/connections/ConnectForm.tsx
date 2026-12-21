import { useState } from 'react'
import { sessionOpenRequestSchema } from '@shared/schemas/connection'
import { DEFAULT_VNC_PORT } from '@shared/constants/limits'
import {
  DEFAULT_SESSION_OPTIONS,
  SESSION_COLORS,
  type SavedConnection,
  type ScalingMode,
  type SessionColor,
  type SessionOptions
} from '@shared/schemas/saved-connection'
import { COLOR_DOT, COLOR_LABEL } from '../sessions/colors'
import { formatWhen } from '@shared/sessions/list'

export interface ConnectTarget {
  host: string
  port: number
  /**
   * Credentials are kept in renderer memory for this session and handed
   * straight to noVNC. A saved password is decrypted by the main process only
   * when the user connects. The username is used by security types that need
   * one (VeNCrypt Plain, Apple ARD, UltraVNC MSLogon); classic VNC auth only
   * uses the password.
   */
  username: string
  password: string
  options: SessionOptions
}

export interface ConnectFormValues extends ConnectTarget {
  name: string
  folder: string
  favorite: boolean
  color: SessionColor
  notes: string
  save: boolean
  rememberPassword: boolean
  /** "connect" also opens the session; "save" only stores it. */
  intent: 'connect' | 'save'
}

const input =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900'
const smallLabel = 'mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400'
const summary =
  'cursor-pointer select-none text-xs font-semibold uppercase tracking-wide text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'

const SCALING_TEXT: Record<ScalingMode, string> = {
  fit: 'Fit to window',
  original: 'Original size (scroll)',
  remote: 'Resize remote desktop to window'
}

/**
 * Create, edit and connect to a session. With nothing selected it is the
 * "New session" form; with a saved session selected it edits that session.
 */
export function ConnectForm(props: {
  /** The saved connection being edited, or null for a new one. */
  editing: SavedConnection | null
  /** Folder to pre-fill for a new session. */
  defaultFolder?: string
  /** Existing folders, offered as suggestions. */
  folders: string[]
  /** null while the main process is still checking the OS key store. */
  canSavePasswords: boolean | null
  busy?: boolean
  onSubmit: (values: ConnectFormValues) => void
  onCancelEdit?: () => void
}): React.JSX.Element {
  const { editing } = props
  const canSavePasswords = props.canSavePasswords === true
  const [name, setName] = useState(editing?.name ?? '')
  const [host, setHost] = useState(editing?.host ?? '')
  const [port, setPort] = useState(String(editing?.port ?? DEFAULT_VNC_PORT))
  const [username, setUsername] = useState(editing?.username ?? '')
  const [password, setPassword] = useState('')
  const [folder, setFolder] = useState(editing?.folder ?? props.defaultFolder ?? '')
  const [favorite, setFavorite] = useState(editing?.favorite ?? false)
  const [color, setColor] = useState<SessionColor>(editing?.color ?? 'none')
  const [notes, setNotes] = useState(editing?.notes ?? '')
  const [options, setOptions] = useState<SessionOptions>(editing?.options ?? DEFAULT_SESSION_OPTIONS)
  // New sessions are saved by default, like a session manager should.
  const [save, setSave] = useState(true)
  const [rememberPassword, setRememberPassword] = useState(editing ? editing.hasPassword : true)
  const [error, setError] = useState<string | null>(null)

  function setOption<K extends keyof SessionOptions>(key: K, value: SessionOptions[K]): void {
    setOptions((o) => ({ ...o, [key]: value }))
  }

  function submit(intent: 'connect' | 'save'): void {
    const parsed = sessionOpenRequestSchema.safeParse({ host, port: Number(port) })
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('. '))
      return
    }
    setError(null)
    props.onSubmit({
      ...parsed.data,
      username: username.trim(),
      password,
      name: name.trim(),
      folder,
      favorite,
      color,
      notes,
      options,
      save: save || intent === 'save',
      rememberPassword: (save || intent === 'save') && rememberPassword && canSavePasswords,
      intent
    })
  }

  const passwordPlaceholder = editing?.hasPassword
    ? 'Saved password (type to replace)'
    : 'Leave empty to be asked if needed'

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit('connect')
      }}
      className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60"
      aria-label={editing ? 'Edit connection' : 'New connection'}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">
            {editing ? `Edit “${editing.name}”` : 'New session'}
          </h2>
          {editing && (
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400" data-testid="session-stats">
              {editing.lastUsedAt
                ? `Last connected ${formatWhen(editing.lastUsedAt)} · ${editing.useCount} ${editing.useCount === 1 ? 'connection' : 'connections'}`
                : 'Never connected'}
              {` · added ${formatWhen(editing.createdAt)}`}
            </p>
          )}
        </div>
        {editing && (
          <button
            type="button"
            onClick={props.onCancelEdit}
            className="shrink-0 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            New session
          </button>
        )}
      </div>

      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Host</span>
          <input
            className={input}
            name="host"
            autoFocus
            placeholder="192.168.1.20 or myhost.local"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Port</span>
          <input
            className={input}
            name="port"
            inputMode="numeric"
            value={port}
            onChange={(e) => setPort(e.target.value)}
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Username</span>
          <input
            className={input}
            name="username"
            placeholder="Only if the server asks"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Password</span>
          <input
            className={input}
            name="password"
            type="password"
            placeholder={passwordPlaceholder}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="off"
          />
        </label>
      </div>

      <fieldset className="space-y-3 rounded-lg bg-zinc-50 p-3 dark:bg-zinc-800/40">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
          {editing ? 'Save changes' : 'Save to session list'}
        </label>
        {save && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className={smallLabel}>Session name</span>
                <input
                  className={input}
                  name="name"
                  placeholder={host.trim() || 'Office PC'}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="off"
                />
              </label>
              <label className="block">
                <span className={smallLabel}>Folder</span>
                <input
                  className={input}
                  name="folder"
                  list="truevnc-folders"
                  placeholder="None (use / for subfolders)"
                  value={folder}
                  onChange={(e) => setFolder(e.target.value)}
                  autoComplete="off"
                />
                <datalist id="truevnc-folders">
                  {props.folders.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={rememberPassword && canSavePasswords}
                  disabled={!canSavePasswords}
                  onChange={(e) => setRememberPassword(e.target.checked)}
                />
                Remember password
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} />
                Favorite
              </label>
              <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Color">
                {SESSION_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={color === c}
                    aria-label={COLOR_LABEL[c]}
                    title={COLOR_LABEL[c]}
                    onClick={() => setColor(c)}
                    className={`h-4 w-4 rounded-full border ${COLOR_DOT[c]} ${
                      color === c
                        ? 'ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-zinc-900'
                        : 'border-zinc-300 dark:border-zinc-600'
                    }`}
                  />
                ))}
              </div>
            </div>
            {props.canSavePasswords === false && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Passwords can’t be saved because this system has no secure key store. On Linux,
                install and unlock GNOME Keyring or KWallet.
              </p>
            )}
            <label className="block">
              <span className={smallLabel}>Notes</span>
              <textarea
                className={`${input} min-h-[3.5rem] resize-y`}
                name="notes"
                rows={2}
                placeholder="Anything worth remembering about this machine"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
          </>
        )}
      </fieldset>

      <details className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
        <summary className={summary}>Display and input</summary>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="col-span-2 block">
            <span className={smallLabel}>Scaling</span>
            <select
              className={input}
              value={options.scaling}
              onChange={(e) => setOption('scaling', e.target.value as ScalingMode)}
            >
              {(Object.keys(SCALING_TEXT) as ScalingMode[]).map((m) => (
                <option key={m} value={m}>
                  {SCALING_TEXT[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={smallLabel}>Image quality ({options.quality})</span>
            <input
              type="range"
              min={0}
              max={9}
              className="w-full"
              value={options.quality}
              onChange={(e) => setOption('quality', Number(e.target.value))}
            />
          </label>
          <label className="block">
            <span className={smallLabel}>Compression ({options.compression})</span>
            <input
              type="range"
              min={0}
              max={9}
              className="w-full"
              value={options.compression}
              onChange={(e) => setOption('compression', Number(e.target.value))}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={options.viewOnly}
              onChange={(e) => setOption('viewOnly', e.target.checked)}
            />
            View only
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={options.shared}
              onChange={(e) => setOption('shared', e.target.checked)}
            />
            Allow other viewers
          </label>
          <label className="col-span-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={options.showDotCursor}
              onChange={(e) => setOption('showDotCursor', e.target.checked)}
            />
            Show a dot when the remote cursor is hidden
          </label>
        </div>
      </details>

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        Standard VNC connections are not encrypted. On untrusted networks, connect through an SSH
        tunnel or VPN.
      </p>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={props.busy}
          className="flex-1 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 disabled:opacity-60"
        >
          Connect
        </button>
        <button
          type="button"
          disabled={props.busy}
          onClick={() => submit('save')}
          className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold hover:bg-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          Save
        </button>
      </div>
    </form>
  )
}
