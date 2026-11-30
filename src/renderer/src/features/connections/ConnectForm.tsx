import { useState } from 'react'
import { sessionOpenRequestSchema } from '@shared/schemas/connection'
import { DEFAULT_VNC_PORT } from '@shared/constants/limits'

export interface ConnectTarget {
  host: string
  port: number
  /**
   * Credentials are kept in renderer memory for this session only and handed
   * straight to noVNC; they are never persisted or sent over IPC. The username
   * is used by security types that need one (VeNCrypt Plain, Apple ARD,
   * UltraVNC MSLogon); classic VNC auth only uses the password.
   */
  username: string
  password: string
}

const input =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 dark:border-zinc-700 dark:bg-zinc-900'

export function ConnectForm(props: {
  initial: ConnectTarget | null
  onConnect: (target: ConnectTarget) => void
}): React.JSX.Element {
  const [host, setHost] = useState(props.initial?.host ?? '')
  const [port, setPort] = useState(String(props.initial?.port ?? DEFAULT_VNC_PORT))
  const [username, setUsername] = useState(props.initial?.username ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)

  function submit(e: React.FormEvent): void {
    e.preventDefault()
    const parsed = sessionOpenRequestSchema.safeParse({ host, port: Number(port) })
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('. '))
      return
    }
    setError(null)
    props.onConnect({ ...parsed.data, username: username.trim(), password })
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60"
      aria-label="New connection"
    >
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
          placeholder="Leave empty to be asked if needed"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="off"
        />
      </label>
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
        className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
      >
        Connect
      </button>
    </form>
  )
}
