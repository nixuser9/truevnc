import { useCallback, useEffect, useState } from 'react'
import {
  ConnectForm,
  type ConnectFormValues,
  type ConnectTarget
} from '../features/connections/ConnectForm'
import { SavedConnections } from '../features/connections/SavedConnections'
import { Viewer } from '../features/viewer/Viewer'
import { cleanIpcError } from '../lib/ipc-error'
import type { SavedConnection } from '@shared/schemas/saved-connection'

export function App(): React.JSX.Element {
  const [target, setTarget] = useState<ConnectTarget | null>(null)
  const [lastError, setLastError] = useState<string | null>(null)
  const [saved, setSaved] = useState<SavedConnection[]>([])
  const [editing, setEditing] = useState<SavedConnection | null>(null)
  const [canSavePasswords, setCanSavePasswords] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async (): Promise<SavedConnection[]> => {
    try {
      const list = await window.truevnc.saved.list()
      setSaved(list)
      return list
    } catch (err) {
      setLastError(`Could not load saved connections: ${cleanIpcError(err)}`)
      return []
    }
  }, [])

  useEffect(() => {
    void refresh()
    window.truevnc.saved.canSavePasswords().then(setCanSavePasswords, () => setCanSavePasswords(false))
  }, [refresh])

  async function run(task: () => Promise<void>): Promise<void> {
    setBusy(true)
    setLastError(null)
    try {
      await task()
    } catch (err) {
      setLastError(cleanIpcError(err))
    } finally {
      setBusy(false)
    }
  }

  function connectSaved(c: SavedConnection): Promise<void> {
    return run(async () => {
      const password = c.hasPassword ? ((await window.truevnc.saved.getPassword(c.id)) ?? '') : ''
      void window.truevnc.saved.markUsed(c.id).then(refresh)
      setTarget({ host: c.host, port: c.port, username: c.username, password })
    })
  }

  function submit(v: ConnectFormValues): Promise<void> {
    return run(async () => {
      let id = editing?.id ?? null
      // An empty password box on a saved connection means "use the saved one".
      let password = v.password
      if (!password && editing?.hasPassword) {
        password = (await window.truevnc.saved.getPassword(editing.id)) ?? ''
      }
      if (v.save) {
        const result = await window.truevnc.saved.save({
          ...(id ? { id } : {}),
          name: v.name,
          host: v.host,
          port: v.port,
          username: v.username,
          // Typed password: store it. Empty box: keep what is stored. Unticked: forget.
          password: v.rememberPassword ? v.password || (editing?.hasPassword ? undefined : null) : null
        })
        id = result.id
        setEditing(null)
      }
      if (id) await window.truevnc.saved.markUsed(id)
      await refresh()
      setTarget({ host: v.host, port: v.port, username: v.username, password })
    })
  }

  if (target) {
    return (
      <Viewer
        target={target}
        onExit={(error) => {
          setLastError(error)
          setTarget(null)
        }}
      />
    )
  }

  return (
    <main className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-md">
        <header className="mb-8 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-lg font-bold text-white">
            T
          </div>
          <div>
            <h1 className="text-xl font-semibold">TrueVNC</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">Connect to a VNC server</p>
          </div>
        </header>
        {lastError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          >
            {lastError}
          </div>
        )}
        <SavedConnections
          connections={saved}
          editingId={editing?.id ?? null}
          busy={busy}
          onConnect={(c) => void connectSaved(c)}
          onEdit={setEditing}
          onDelete={(c) =>
            void run(async () => {
              await window.truevnc.saved.remove(c.id)
              if (editing?.id === c.id) setEditing(null)
              await refresh()
            })
          }
        />
        <ConnectForm
          key={editing?.id ?? 'new'}
          editing={editing}
          canSavePasswords={canSavePasswords}
          busy={busy}
          onSubmit={(v) => void submit(v)}
          onCancelEdit={() => setEditing(null)}
        />
      </div>
    </main>
  )
}
