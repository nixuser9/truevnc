import { useEffect, useMemo, useState } from 'react'
import type { SavedConnection } from '@shared/schemas/saved-connection'
import { ContextMenu, type MenuEntry } from '../../components/ContextMenu'
import { COLOR_DOT } from './colors'
import {
  buildTree,
  formatAddress,
  matchesSearch,
  sortSessions,
  type FolderNode,
  type SortMode
} from '@shared/sessions/list'

export interface SessionActions {
  select: (c: SavedConnection) => void
  connect: (c: SavedConnection, opts?: { viewOnly?: boolean }) => void
  duplicate: (c: SavedConnection) => void
  toggleFavorite: (c: SavedConnection) => void
  copyAddress: (c: SavedConnection) => void
  remove: (c: SavedConnection) => void
  newSession: (folder?: string) => void
  renameFolder: (path: string) => void
  removeFolder: (path: string) => void
  openFolder: (sessions: SavedConnection[]) => void
  quickConnect: (text: string) => void
  importSessions: () => void
  exportSessions: () => void
}

type Menu =
  | { kind: 'session'; x: number; y: number; session: SavedConnection }
  | { kind: 'folder'; x: number; y: number; folder: FolderNode }

const COLLAPSED_KEY = 'truevnc.collapsedFolders'
const SORT_KEY = 'truevnc.sessionSort'

function loadCollapsed(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

function loadSort(): SortMode {
  const v = localStorage.getItem(SORT_KEY)
  return v === 'recent' || v === 'most-used' ? v : 'name'
}

const toolButton =
  'rounded-md px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-200 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'

function collectSessions(node: FolderNode): SavedConnection[] {
  return [...node.sessions, ...node.folders.flatMap(collectSessions)]
}

/**
 * The session list on the left of the home tab: quick connect, search,
 * favorites filter, and every saved session in a folder tree.
 */
export function SessionSidebar(props: {
  sessions: SavedConnection[]
  selectedId: string | null
  /** Saved sessions that have an open tab right now. */
  openIds: Set<string>
  busy?: boolean
  searchRef?: React.Ref<HTMLInputElement>
  actions: SessionActions
}): React.JSX.Element {
  const { sessions, actions } = props
  const [query, setQuery] = useState('')
  const [quick, setQuick] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [sort, setSort] = useState<SortMode>(loadSort)
  const [collapsed, setCollapsed] = useState<Set<string>>(loadCollapsed)
  const [menu, setMenu] = useState<Menu | null>(null)

  useEffect(() => localStorage.setItem(SORT_KEY, sort), [sort])
  useEffect(() => localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed])), [collapsed])

  const visible = useMemo(
    () => sessions.filter((c) => (!favoritesOnly || c.favorite) && matchesSearch(c, query)),
    [sessions, favoritesOnly, query]
  )
  const searching = query.trim() !== ''
  const tree = useMemo(() => buildTree(visible, sort), [visible, sort])
  const favoriteCount = sessions.filter((c) => c.favorite).length

  function toggleFolder(path: string): void {
    setCollapsed((s) => {
      const next = new Set(s)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  function sessionMenu(c: SavedConnection): MenuEntry[] {
    return [
      { label: 'Connect', onSelect: () => actions.connect(c) },
      { label: 'Connect view-only', onSelect: () => actions.connect(c, { viewOnly: true }) },
      'separator',
      { label: 'Edit', onSelect: () => actions.select(c) },
      { label: 'Duplicate', onSelect: () => actions.duplicate(c) },
      {
        label: c.favorite ? 'Remove from favorites' : 'Add to favorites',
        onSelect: () => actions.toggleFavorite(c)
      },
      { label: 'Copy address', onSelect: () => actions.copyAddress(c) },
      'separator',
      { label: 'Delete…', danger: true, onSelect: () => actions.remove(c) }
    ]
  }

  function folderMenu(f: FolderNode): MenuEntry[] {
    const all = collectSessions(f)
    return [
      {
        label: `Open all (${all.length})`,
        disabled: all.length === 0,
        onSelect: () => actions.openFolder(all)
      },
      { label: 'New session here', onSelect: () => actions.newSession(f.path) },
      'separator',
      { label: 'Rename folder…', onSelect: () => actions.renameFolder(f.path) },
      { label: 'Remove folder (keep sessions)', onSelect: () => actions.removeFolder(f.path) }
    ]
  }

  function renderSession(c: SavedConnection, depth: number): React.JSX.Element {
    const selected = props.selectedId === c.id
    const open = props.openIds.has(c.id)
    return (
      <li
        key={c.id}
        data-testid="saved-connection"
        role="treeitem"
        aria-selected={selected}
        className={`group flex items-center rounded-md pr-1 ${
          selected
            ? 'bg-indigo-100 text-indigo-950 dark:bg-indigo-500/20 dark:text-indigo-50'
            : 'hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70'
        }`}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left focus:outline-none"
          style={{ paddingLeft: 8 + depth * 14 }}
          title={`${formatAddress(c)}${c.notes ? `\n${c.notes}` : ''}\nDouble-click to connect, right-click for more`}
          onClick={() => actions.select(c)}
          onDoubleClick={() => !props.busy && actions.connect(c)}
          onContextMenu={(e) => {
            e.preventDefault()
            actions.select(c)
            setMenu({ kind: 'session', x: e.clientX, y: e.clientY, session: c })
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (!props.busy) actions.connect(c)
            } else if (e.key === 'Delete') {
              e.preventDefault()
              actions.remove(c)
            } else if (e.key === 'F2') {
              e.preventDefault()
              actions.select(c)
              document.querySelector<HTMLInputElement>('input[name="name"]')?.focus()
            } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
              e.preventDefault()
              const r = e.currentTarget.getBoundingClientRect()
              setMenu({ kind: 'session', x: r.left + 24, y: r.bottom, session: c })
            }
          }}
        >
          <MonitorIcon open={open} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              {c.color !== 'none' && (
                <span className={`h-2 w-2 shrink-0 rounded-full ${COLOR_DOT[c.color]}`} aria-hidden />
              )}
              <span className="truncate text-sm font-medium">{c.name}</span>
              {c.favorite && (
                <span className="text-xs text-amber-500" aria-label="Favorite">
                  ★
                </span>
              )}
            </span>
            <span className="block truncate text-[11px] text-zinc-500 dark:text-zinc-400">
              {c.username ? `${c.username}@` : ''}
              {formatAddress(c)}
              {c.hasPassword && ' · password saved'}
            </span>
          </span>
        </button>
        <button
          type="button"
          disabled={props.busy}
          aria-label={`Connect to ${c.name}`}
          title="Connect"
          onClick={() => actions.connect(c)}
          className={`shrink-0 rounded px-1.5 py-1 text-xs text-indigo-600 hover:bg-indigo-600 hover:text-white focus:opacity-100 disabled:opacity-40 dark:text-indigo-300 ${
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          ▶
        </button>
      </li>
    )
  }

  function renderFolder(f: FolderNode, depth: number): React.JSX.Element {
    const isCollapsed = collapsed.has(f.path) && !searching
    return (
      <li key={`folder:${f.path}`} role="treeitem" aria-expanded={!isCollapsed} data-testid="session-folder">
        <button
          type="button"
          className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-sm font-medium hover:bg-zinc-200/70 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:hover:bg-zinc-800/70"
          style={{ paddingLeft: 4 + depth * 14 }}
          onClick={() => toggleFolder(f.path)}
          onContextMenu={(e) => {
            e.preventDefault()
            setMenu({ kind: 'folder', x: e.clientX, y: e.clientY, folder: f })
          }}
        >
          <span className="w-3 text-[10px] text-zinc-500" aria-hidden>
            {isCollapsed ? '▶' : '▼'}
          </span>
          <span aria-hidden>📁</span>
          <span className="truncate">{f.name}</span>
          <span className="ml-auto text-[11px] font-normal text-zinc-500">{f.total}</span>
        </button>
        {!isCollapsed && (
          <ul role="group">
            {f.folders.map((sub) => renderFolder(sub, depth + 1))}
            {f.sessions.map((c) => renderSession(c, depth + 1))}
          </ul>
        )}
      </li>
    )
  }

  return (
    <aside
      aria-label="Sessions"
      className="flex w-72 shrink-0 flex-col border-r border-zinc-200 bg-zinc-100/80 dark:border-zinc-800 dark:bg-zinc-900/80"
    >
      <div className="space-y-2 border-b border-zinc-200 p-3 dark:border-zinc-800">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!quick.trim()) return
            actions.quickConnect(quick)
            setQuick('')
          }}
        >
          <input
            aria-label="Quick connect"
            placeholder="Quick connect: host:port ↵"
            value={quick}
            onChange={(e) => setQuick(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 dark:border-zinc-700 dark:bg-zinc-950"
          />
        </form>
        <div className="flex items-center gap-1">
          <input
            ref={props.searchRef}
            type="search"
            aria-label="Search sessions"
            placeholder="Search sessions (Ctrl+F)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
            spellCheck={false}
            className="min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 dark:border-zinc-700 dark:bg-zinc-950"
          />
          <button
            type="button"
            aria-pressed={favoritesOnly}
            aria-label="Show favorites only"
            title={`Show favorites only (${favoriteCount})`}
            onClick={() => setFavoritesOnly((v) => !v)}
            className={`rounded-md border px-2 py-1 text-sm ${
              favoritesOnly
                ? 'border-amber-400 bg-amber-100 text-amber-600 dark:bg-amber-500/20'
                : 'border-zinc-300 text-zinc-400 hover:text-amber-500 dark:border-zinc-700'
            }`}
          >
            ★
          </button>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            Saved sessions
            <span className="ml-1 font-normal normal-case tracking-normal" data-testid="session-count">
              ({sessions.length})
            </span>
          </span>
          <select
            aria-label="Sort sessions"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortMode)}
            className="rounded bg-transparent text-xs text-zinc-600 outline-none dark:text-zinc-400"
          >
            <option value="name">Name</option>
            <option value="recent">Recently used</option>
            <option value="most-used">Most used</option>
          </select>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {sessions.length === 0 ? (
          <div className="px-2 py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
            <p>No saved sessions yet.</p>
            <p className="mt-1 text-xs">
              Fill in the form and press Connect or Save. Sessions you save appear here.
            </p>
          </div>
        ) : visible.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
            {searching ? `Nothing matches “${query.trim()}”.` : 'No favorites yet. Right-click a session to add one.'}
          </p>
        ) : searching ? (
          <ul role="tree" aria-label="Search results" className="space-y-0.5">
            {sortSessions(visible, sort).map((c) => renderSession(c, 0))}
          </ul>
        ) : (
          <ul role="tree" aria-label="All sessions" className="space-y-0.5">
            {tree.folders.map((f) => renderFolder(f, 0))}
            {tree.sessions.map((c) => renderSession(c, 0))}
          </ul>
        )}
      </div>

      <div className="flex items-center gap-1 border-t border-zinc-200 p-2 dark:border-zinc-800">
        <button
          type="button"
          className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          onClick={() => actions.newSession()}
          title="New session (Ctrl+N)"
        >
          + New session
        </button>
        <span className="flex-1" />
        <button type="button" className={toolButton} onClick={actions.importSessions} title="Import sessions from a file">
          Import
        </button>
        <button
          type="button"
          className={toolButton}
          onClick={actions.exportSessions}
          disabled={sessions.length === 0}
          title="Export sessions to a file (passwords are not exported)"
        >
          Export
        </button>
      </div>

      {menu?.kind === 'session' && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={`${menu.session.name} actions`}
          items={sessionMenu(menu.session)}
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'folder' && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={`${menu.folder.name} folder actions`}
          items={folderMenu(menu.folder)}
          onClose={() => setMenu(null)}
        />
      )}
    </aside>
  )
}

function MonitorIcon(props: { open: boolean }): React.JSX.Element {
  return (
    <span className="relative shrink-0" aria-hidden>
      <svg width="16" height="16" viewBox="0 0 16 16" className="text-zinc-500 dark:text-zinc-400">
        <rect x="1.5" y="2" width="13" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <path d="M5.5 14h5M8 11v3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
      {props.open && (
        <span className="absolute -right-0.5 -bottom-0.5 h-2 w-2 rounded-full border border-white bg-emerald-500 dark:border-zinc-900" />
      )}
    </span>
  )
}
