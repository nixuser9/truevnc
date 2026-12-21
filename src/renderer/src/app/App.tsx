import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ConnectForm,
  type ConnectFormValues,
  type ConnectTarget
} from '../features/connections/ConnectForm'
import { SessionSidebar, type SessionActions } from '../features/sessions/SessionSidebar'
import { allFolders, formatAddress, formatWhen, parseQuickConnect } from '@shared/sessions/list'
import { COLOR_DOT } from '../features/sessions/colors'
import { TabBar } from '../features/tabs/TabBar'
import { Viewer, type ViewerExit, type ViewerStatus } from '../features/viewer/Viewer'
import { ConfirmDialog, PromptDialog } from '../components/Dialog'
import { cleanIpcError } from '../lib/ipc-error'
import { DEFAULT_VNC_PORT, MAX_SESSIONS } from '@shared/constants/limits'
import {
  DEFAULT_SESSION_OPTIONS,
  type SavedConnection,
  type SavedConnectionInput
} from '@shared/schemas/saved-connection'

interface Tab {
  id: string
  title: string
  target: ConnectTarget
  /** The saved session this tab came from, if any. */
  savedId: string | null
  status: ViewerStatus | 'ended'
  /** Why the session ended, shown with a Reconnect button. */
  endedReason: string | null
  /** Bumped to remount the viewer on reconnect. */
  attempt: number
}

type Dialog =
  | { kind: 'delete'; session: SavedConnection }
  | { kind: 'rename-folder'; path: string }

let tabCounter = 0

function toInput(c: SavedConnection): SavedConnectionInput {
  return {
    id: c.id,
    name: c.name,
    host: c.host,
    port: c.port,
    username: c.username,
    folder: c.folder,
    favorite: c.favorite,
    color: c.color,
    notes: c.notes,
    options: c.options
  }
}

export function App(): React.JSX.Element {
  const [saved, setSaved] = useState<SavedConnection[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [newFolder, setNewFolder] = useState('')
  const [formKey, setFormKey] = useState(0)
  const [canSavePasswords, setCanSavePasswords] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [lastError, setLastError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [tabs, setTabs] = useState<Tab[]>([])
  const [activeId, setActiveId] = useState<string | 'home'>('home')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const selected = saved.find((c) => c.id === selectedId) ?? null
  const folders = useMemo(() => allFolders(saved), [saved])
  const openIds = useMemo(
    () => new Set(tabs.map((t) => t.savedId).filter((id): id is string => id !== null)),
    [tabs]
  )
  const recent = useMemo(
    () =>
      saved
        .filter((c) => c.lastUsedAt)
        .sort((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? ''))
        .slice(0, 6),
    [saved]
  )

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

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(t)
  }, [toast])

  const activeTab = tabs.find((t) => t.id === activeId)
  useEffect(() => {
    document.title = activeTab ? `${activeTab.title} — TrueVNC` : 'TrueVNC'
  }, [activeTab])

  // Ctrl+N: new session. Ctrl+F: search. Only on the home tab, so the keys
  // still reach the remote computer while a session tab is in front.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (activeId !== 'home' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
      if (e.key === 'n') {
        e.preventDefault()
        startNew()
      } else if (e.key === 'f') {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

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

  function startNew(folder = ''): void {
    setSelectedId(null)
    setNewFolder(folder)
    setFormKey((k) => k + 1)
    setActiveId('home')
  }

  function openTab(target: ConnectTarget, title: string, savedId: string | null): boolean {
    if (tabs.length >= MAX_SESSIONS) {
      setLastError(`You can have up to ${MAX_SESSIONS} sessions open at once. Close a tab first.`)
      setActiveId('home')
      return false
    }
    const id = `tab-${++tabCounter}`
    setTabs((ts) => [
      ...ts,
      { id, title, target, savedId, status: 'connecting', endedReason: null, attempt: 0 }
    ])
    setActiveId(id)
    return true
  }

  function updateTab(id: string, patch: Partial<Tab>): void {
    setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)))
  }

  function closeTab(id: string): void {
    setTabs((ts) => {
      const i = ts.findIndex((t) => t.id === id)
      const rest = ts.filter((t) => t.id !== id)
      setActiveId((a) => (a === id ? (rest[Math.min(i, rest.length - 1)]?.id ?? 'home') : a))
      return rest
    })
  }

  function onViewerExit(tab: Tab, exit: ViewerExit): void {
    if (exit.userInitiated) {
      closeTab(tab.id)
    } else if (!exit.wasConnected) {
      // Never got in: go back home and say why, so the form is right there to fix it.
      closeTab(tab.id)
      setActiveId('home')
      setLastError(exit.error ?? `Could not connect to ${formatAddress(tab.target)}.`)
    } else {
      updateTab(tab.id, {
        status: 'ended',
        endedReason: exit.error ?? 'The server closed the session.'
      })
    }
  }

  async function connectSaved(c: SavedConnection, opts: { viewOnly?: boolean } = {}): Promise<void> {
    const password = c.hasPassword ? ((await window.truevnc.saved.getPassword(c.id)) ?? '') : ''
    const options = { ...c.options, ...(opts.viewOnly ? { viewOnly: true } : {}) }
    if (openTab({ host: c.host, port: c.port, username: c.username, password, options }, c.name, c.id)) {
      void window.truevnc.saved.markUsed(c.id).then(refresh)
    }
  }

  function submit(v: ConnectFormValues): Promise<void> {
    return run(async () => {
      const editing = selected
      let id = editing?.id ?? null
      // An empty password box on a saved connection means "use the saved one".
      let password = v.password
      if (v.intent === 'connect' && !password && editing?.hasPassword) {
        password = (await window.truevnc.saved.getPassword(editing.id)) ?? ''
      }
      let name = `${v.host}:${v.port}`
      if (v.save) {
        const result = await window.truevnc.saved.save({
          ...(id ? { id } : {}),
          name: v.name,
          host: v.host,
          port: v.port,
          username: v.username,
          folder: v.folder,
          favorite: v.favorite,
          color: v.color,
          notes: v.notes,
          options: v.options,
          // Typed password: store it. Empty box: keep what is stored. Unticked: forget.
          password: v.rememberPassword ? v.password || (editing?.hasPassword ? undefined : null) : null
        })
        id = result.id
        name = result.name
      }
      if (v.intent === 'save') {
        await refresh()
        setSelectedId(id)
        setFormKey((k) => k + 1)
        setToast(`Saved “${name}”`)
        return
      }
      if (!editing) {
        // Connected from the New session form: leave a fresh form behind.
        setFormKey((k) => k + 1)
      }
      const target = { host: v.host, port: v.port, username: v.username, password, options: v.options }
      if (openTab(target, name, id) && id) await window.truevnc.saved.markUsed(id)
      await refresh()
    })
  }

  const actions: SessionActions = {
    select: (c) => {
      setSelectedId(c.id)
      setActiveId('home')
    },
    connect: (c, opts) => void run(() => connectSaved(c, opts)),
    duplicate: (c) =>
      void run(async () => {
        const copy = await window.truevnc.saved.duplicate(c.id)
        await refresh()
        setSelectedId(copy.id)
        setToast(`Created “${copy.name}”`)
      }),
    toggleFavorite: (c) =>
      void run(async () => {
        await window.truevnc.saved.save({ ...toInput(c), favorite: !c.favorite })
        await refresh()
        if (c.id === selectedId) setFormKey((k) => k + 1)
      }),
    copyAddress: (c) =>
      void window.truevnc.clipboard
        .writeText(formatAddress(c))
        .then(() => setToast(`Copied ${formatAddress(c)}`))
        .catch(() => setLastError('Could not copy to the clipboard.')),
    remove: (c) => setDialog({ kind: 'delete', session: c }),
    newSession: (folder) => startNew(folder),
    renameFolder: (path) => setDialog({ kind: 'rename-folder', path }),
    removeFolder: (path) =>
      void run(async () => {
        const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
        const n = await window.truevnc.saved.renameFolder(path, parent)
        await refresh()
        setFormKey((k) => k + 1)
        setToast(`Moved ${n} ${n === 1 ? 'session' : 'sessions'} out of “${path}”`)
      }),
    openFolder: (list) =>
      void run(async () => {
        const room = MAX_SESSIONS - tabs.length
        if (list.length > room) {
          setLastError(`Only ${room} more ${room === 1 ? 'session' : 'sessions'} can be open at once.`)
        }
        for (const c of list.slice(0, Math.max(0, room))) await connectSaved(c)
      }),
    quickConnect: (text) => {
      const p = parseQuickConnect(text, DEFAULT_VNC_PORT)
      if (!p) {
        setLastError('Type a host, host:port or user@host:port to quick connect.')
        return
      }
      setLastError(null)
      openTab(
        { ...p, password: '', options: DEFAULT_SESSION_OPTIONS },
        formatAddress(p),
        null
      )
    },
    importSessions: () =>
      void run(async () => {
        const r = await window.truevnc.saved.importFromFile()
        if (!r) return
        await refresh()
        setToast(
          `Imported ${r.added} ${r.added === 1 ? 'session' : 'sessions'}` +
            (r.skipped ? `, skipped ${r.skipped} already in the list` : '')
        )
      }),
    exportSessions: () =>
      void run(async () => {
        const r = await window.truevnc.saved.exportToFile()
        if (r) setToast(`Exported ${r.count} ${r.count === 1 ? 'session' : 'sessions'} (without passwords)`)
      })
  }

  return (
    <div className="flex h-full flex-col">
      <TabBar
        tabs={tabs.map((t) => ({ id: t.id, title: t.title, status: t.status }))}
        activeId={activeId}
        onActivate={setActiveId}
        onClose={closeTab}
      />
      <div className="relative min-h-0 flex-1">
        {/* Home: session list and editor. Hidden, not unmounted, while a session is in front. */}
        <div className={`h-full ${activeId === 'home' ? 'flex' : 'hidden'}`}>
          <SessionSidebar
            sessions={saved}
            selectedId={selectedId}
            openIds={openIds}
            busy={busy}
            searchRef={searchRef}
            actions={actions}
          />
          <main className="min-w-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-xl p-6">
              <header className="mb-5 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-lg font-bold text-white">
                  T
                </div>
                <div>
                  <h1 className="text-xl font-semibold">TrueVNC</h1>
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">
                    {saved.length === 0
                      ? 'Connect to a VNC server'
                      : `${saved.length} saved ${saved.length === 1 ? 'session' : 'sessions'}` +
                        (tabs.length ? ` · ${tabs.length} open` : '')}
                  </p>
                </div>
              </header>
              {lastError && (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
                >
                  <span className="flex-1">{lastError}</span>
                  <button
                    type="button"
                    aria-label="Dismiss"
                    className="text-red-500 hover:text-red-700"
                    onClick={() => setLastError(null)}
                  >
                    ×
                  </button>
                </div>
              )}
              {!selected && recent.length > 0 && (
                <section aria-label="Recent sessions" className="mb-5">
                  <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                    Recent sessions
                  </h2>
                  <div className="grid grid-cols-2 gap-2">
                    {recent.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        disabled={busy}
                        data-testid="recent-session"
                        aria-label={`Open recent ${c.name}`}
                        onClick={() => actions.connect(c)}
                        className="flex min-w-0 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-left hover:border-indigo-400 hover:shadow-sm disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:border-indigo-500"
                      >
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${c.color === 'none' ? 'bg-zinc-300 dark:bg-zinc-600' : COLOR_DOT[c.color]}`}
                          aria-hidden
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{c.name}</span>
                          <span className="block truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            {formatAddress(c)} · {c.lastUsedAt ? formatWhen(c.lastUsedAt) : ''}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
              <ConnectForm
                key={`${selected?.id ?? 'new'}:${formKey}`}
                editing={selected}
                defaultFolder={newFolder}
                folders={folders}
                canSavePasswords={canSavePasswords}
                busy={busy}
                onSubmit={(v) => void submit(v)}
                onCancelEdit={() => startNew()}
              />
            </div>
          </main>
        </div>

        {tabs.map((t) =>
          t.status === 'ended' ? (
            <div
              key={`${t.id}:ended`}
              className={`h-full items-center justify-center bg-zinc-950 ${activeId === t.id ? 'flex' : 'hidden'}`}
            >
              <div className="w-96 rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-center text-zinc-100">
                <h2 className="text-sm font-semibold">Session ended</h2>
                <p className="mt-2 text-sm text-zinc-400" data-testid="ended-reason">
                  {t.endedReason}
                </p>
                <div className="mt-5 flex justify-center gap-2">
                  <button
                    type="button"
                    className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
                    onClick={() =>
                      updateTab(t.id, { status: 'connecting', endedReason: null, attempt: t.attempt + 1 })
                    }
                  >
                    Reconnect
                  </button>
                  <button
                    type="button"
                    className="rounded-md px-3 py-1.5 text-sm hover:bg-white/10"
                    onClick={() => closeTab(t.id)}
                  >
                    Close tab
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <Viewer
              key={`${t.id}:${t.attempt}`}
              target={t.target}
              active={activeId === t.id}
              onStatus={(status, desktopName) =>
                setTabs((ts) =>
                  ts.map((x) =>
                    x.id === t.id && x.status !== 'ended'
                      ? {
                          ...x,
                          status,
                          // Unsaved sessions take the desktop's own name once known.
                          title: !x.savedId && desktopName ? desktopName : x.title
                        }
                      : x
                  )
                )
              }
              onExit={(exit) => onViewerExit(t, exit)}
            />
          )
        )}
      </div>

      {toast && (
        <div
          role="status"
          className="pointer-events-none fixed right-4 bottom-4 z-50 rounded-lg bg-zinc-900 px-4 py-2 text-sm text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900"
        >
          {toast}
        </div>
      )}

      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          title={`Delete “${dialog.session.name}”?`}
          message={
            dialog.session.hasPassword
              ? 'The session and its saved password will be removed. Open tabs stay connected.'
              : 'The session will be removed from the list. Open tabs stay connected.'
          }
          confirmLabel="Delete"
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            const c = dialog.session
            setDialog(null)
            void run(async () => {
              await window.truevnc.saved.remove(c.id)
              if (selectedId === c.id) setSelectedId(null)
              await refresh()
              setToast(`Deleted “${c.name}”`)
            })
          }}
        />
      )}
      {dialog?.kind === 'rename-folder' && (
        <PromptDialog
          title="Rename folder"
          label="Folder name (use / to nest it inside another folder)"
          initial={dialog.path}
          confirmLabel="Rename"
          onCancel={() => setDialog(null)}
          onConfirm={(to) => {
            const from = dialog.path
            setDialog(null)
            void run(async () => {
              await window.truevnc.saved.renameFolder(from, to)
              await refresh()
              setFormKey((k) => k + 1)
            })
          }}
        />
      )}
    </div>
  )
}
