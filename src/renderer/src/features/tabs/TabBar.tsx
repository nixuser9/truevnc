import type { ViewerStatus } from '../viewer/Viewer'

export interface TabInfo {
  id: string
  title: string
  status: ViewerStatus | 'ended'
}

const DOT: Record<TabInfo['status'], string> = {
  connecting: 'animate-pulse bg-amber-400',
  connected: 'bg-emerald-400',
  disconnected: 'bg-zinc-500',
  ended: 'bg-red-500'
}

/** Home plus one tab per open session, like a terminal session manager. */
export function TabBar(props: {
  tabs: TabInfo[]
  activeId: string | 'home'
  onActivate: (id: string | 'home') => void
  onClose: (id: string) => void
}): React.JSX.Element {
  const base =
    'group flex h-8 max-w-56 shrink-0 items-center gap-2 rounded-t-md border border-b-0 px-3 text-xs font-medium focus:outline-none'
  const on = 'border-zinc-300 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100'
  const off =
    'border-transparent text-zinc-600 hover:bg-zinc-200 dark:text-zinc-400 dark:hover:bg-zinc-800'
  return (
    <nav
      role="tablist"
      aria-label="Open sessions"
      className="flex h-9 shrink-0 items-end gap-0.5 overflow-x-auto border-b border-zinc-300 bg-zinc-200/80 px-1.5 dark:border-zinc-700 dark:bg-zinc-900"
    >
      <button
        type="button"
        role="tab"
        aria-selected={props.activeId === 'home'}
        className={`${base} ${props.activeId === 'home' ? on : off}`}
        onClick={() => props.onActivate('home')}
      >
        <span className="flex h-4 w-4 items-center justify-center rounded bg-indigo-600 text-[10px] font-bold text-white">
          T
        </span>
        Home
      </button>
      {props.tabs.map((t) => (
        <div
          key={t.id}
          role="tab"
          tabIndex={0}
          aria-selected={props.activeId === t.id}
          data-testid="session-tab"
          title={t.title}
          className={`${base} cursor-default ${props.activeId === t.id ? on : off}`}
          onClick={() => props.onActivate(t.id)}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && props.onActivate(t.id)}
          onAuxClick={(e) => e.button === 1 && props.onClose(t.id)}
        >
          <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[t.status]}`} aria-hidden />
          <span className="truncate">{t.title}</span>
          <button
            type="button"
            aria-label={`Close tab ${t.title}`}
            title="Close tab (middle-click)"
            className="-mr-1 rounded px-1 text-zinc-400 hover:bg-zinc-300 hover:text-zinc-900 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
            onClick={(e) => {
              e.stopPropagation()
              props.onClose(t.id)
            }}
          >
            ×
          </button>
        </div>
      ))}
    </nav>
  )
}
