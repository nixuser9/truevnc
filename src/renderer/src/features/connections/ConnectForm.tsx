import { useState } from 'react'
import { sessionOpenRequestSchema } from '@shared/schemas/connection'
import { DEFAULT_VNC_PORT } from '@shared/constants/limits'
import type { SavedConnection } from '@shared/schemas/saved-connection'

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
}

export interface ConnectFormValues extends ConnectTarget {
  name: string
  save: boolean
  rememberPassword: boolean
}

const input =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900'

export function ConnectForm(props: {
  /** The saved connection being edited, or null for a new one. */
  editing: SavedConnection | null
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
  const [save, setSave] = useState(editing !== null)
  const [rememberPassword, setRememberPassword] = useState(editing ? editing.hasPassword : true)
  const [error, setError] = useState<string | null>(null)

  function submit(e: React.FormEvent): void {
    e.preventDefault()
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
      save,
      rememberPassword: save && rememberPassword && canSavePasswords
    })
  }

  const passwordPlaceholder = editing?.hasPassword
    ? 'Saved password (type to replace)'
    : 'Leave empty to be asked if needed'

  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60"
      aria-label={editing ? 'Edit connection' : 'New connection'}
    >
      {editing && (
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Edit “{editing.name}”</h2>
          <button
            type="button"
            onClick={props.onCancelEdit}
            className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            New connection
          </button>
        </div>
      )}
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
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Username</span>
        <input
          className={input}
          name="username"
          placeholder="Only if the server asks for one"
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

      <fieldset className="space-y-2 rounded-lg bg-zinc-50 p-3 dark:bg-zinc-800/40">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
          {editing ? 'Save changes' : 'Save this connection'}
        </label>
        {save && (
          <>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Connection name
              </span>
              <input
                className={input}
                name="name"
                placeholder={host.trim() || 'Office PC'}
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="off"
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={rememberPassword && canSavePasswords}
                disabled={!canSavePasswords}
                onChange={(e) => setRememberPassword(e.target.checked)}
              />
              Remember password
            </label>
            {props.canSavePasswords === false && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Passwords can’t be saved because this system has no secure key store. On Linux,
                install and unlock GNOME Keyring or KWallet.
              </p>
            )}
          </>
        )}
      </fieldset>

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        Standard VNC connections are not encrypted. On untrusted networks, connect through an SSH
        tunnel or VPN.
      </p>
      <button
        type="submit"
        disabled={props.busy}
        className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 disabled:opacity-60"
      >
        Connect
      </button>
    </form>
  )
}
