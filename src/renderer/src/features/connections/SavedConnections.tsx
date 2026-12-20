import { useState } from 'react'
import type { SavedConnection } from '@shared/schemas/saved-connection'

const small =
  'rounded-md px-2 py-1 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/40'

function formatAddress(c: SavedConnection): string {
  const host = c.host.includes(':') ? `[${c.host}]` : c.host
  return `${host}:${c.port}`
}

export function SavedConnections(props: {
  connections: SavedConnection[]
  editingId: string | null
  busy?: boolean
  onConnect: (c: SavedConnection) => void
  onEdit: (c: SavedConnection) => void
  onDelete: (c: SavedConnection) => void
}): React.JSX.Element | null {
  const [confirmId, setConfirmId] = useState<string | null>(null)
  if (props.connections.length === 0) return null

  return (
    <section aria-label="Saved connections" className="mb-4">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        Saved connections
      </h2>
      <ul className="divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900/60">
        {props.connections.map((c) => (
          <li
            key={c.id}
            data-testid="saved-connection"
            className={`flex items-center gap-3 px-4 py-2.5 ${
              props.editingId === c.id ? 'bg-indigo-50 dark:bg-indigo-950/40' : ''
            }`}
          >
            <button
              type="button"
              disabled={props.busy}
              onDoubleClick={() => props.onConnect(c)}
              onClick={() => props.onEdit(c)}
              className="min-w-0 flex-1 text-left"
              title="Click to edit, double-click to connect"
            >
              <div className="truncate text-sm font-medium">{c.name}</div>
              <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                {formatAddress(c)}
                {c.username && ` · ${c.username}`}
                {c.hasPassword && ' · password saved'}
              </div>
            </button>
            {confirmId === c.id ? (
              <>
                <button
                  type="button"
                  className={`${small} bg-red-600 text-white hover:bg-red-500`}
                  onClick={() => {
                    setConfirmId(null)
                    props.onDelete(c)
                  }}
                >
                  Delete
                </button>
                <button
                  type="button"
                  className={`${small} hover:bg-zinc-100 dark:hover:bg-zinc-800`}
                  onClick={() => setConfirmId(null)}
                >
                  Keep
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={props.busy}
                  aria-label={`Connect to ${c.name}`}
                  className={`${small} bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60`}
                  onClick={() => props.onConnect(c)}
                >
                  Connect
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${c.name}`}
                  className={`${small} text-zinc-500 hover:bg-zinc-100 hover:text-red-600 dark:hover:bg-zinc-800`}
                  onClick={() => setConfirmId(c.id)}
                >
                  Remove
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
