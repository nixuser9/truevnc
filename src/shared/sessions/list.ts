import type { SavedConnection } from '../schemas/saved-connection'

export function formatAddress(c: { host: string; port: number }): string {
  const host = c.host.includes(':') ? `[${c.host}]` : c.host
  return `${host}:${c.port}`
}

/** "just now", "5 min ago", "yesterday", or a date. */
export function formatWhen(iso: string, now: Date = new Date()): string {
  const t = new Date(iso)
  const s = Math.round((now.getTime() - t.getTime()) / 1000)
  if (Number.isNaN(s)) return ''
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 2 * 86400) return 'yesterday'
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} days ago`
  return t.toLocaleDateString()
}

export type SortMode = 'name' | 'recent' | 'most-used'

export function sortSessions(list: SavedConnection[], mode: SortMode): SavedConnection[] {
  const byName = (a: SavedConnection, b: SavedConnection): number =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
  const lastUsed = (c: SavedConnection): string => c.lastUsedAt ?? ''
  return [...list].sort((a, b) => {
    if (mode === 'recent') return lastUsed(b).localeCompare(lastUsed(a)) || byName(a, b)
    if (mode === 'most-used') return b.useCount - a.useCount || byName(a, b)
    return byName(a, b)
  })
}

export function matchesSearch(c: SavedConnection, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [c.name, c.host, String(c.port), c.username, c.folder, c.notes].some((f) =>
    f.toLowerCase().includes(q)
  )
}

export interface FolderNode {
  /** Full path, e.g. "Office/Floor 2". */
  path: string
  name: string
  folders: FolderNode[]
  sessions: SavedConnection[]
  /** Sessions in this folder and every subfolder. */
  total: number
}

/** Groups sessions into a folder tree. Folders sort by name, before sessions. */
export function buildTree(list: SavedConnection[], mode: SortMode): FolderNode {
  const root: FolderNode = { path: '', name: '', folders: [], sessions: [], total: 0 }
  for (const c of sortSessions(list, mode)) {
    let node = root
    node.total++
    for (const part of c.folder ? c.folder.split('/') : []) {
      const path = node.path ? `${node.path}/${part}` : part
      let next = node.folders.find((f) => f.path === path)
      if (!next) {
        next = { path, name: part, folders: [], sessions: [], total: 0 }
        node.folders.push(next)
      }
      node = next
      node.total++
    }
    node.sessions.push(c)
  }
  const sortFolders = (n: FolderNode): void => {
    n.folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
    n.folders.forEach(sortFolders)
  }
  sortFolders(root)
  return root
}

/** Every folder path in use, including parents, sorted. */
export function allFolders(list: SavedConnection[]): string[] {
  const set = new Set<string>()
  for (const c of list) {
    const parts = c.folder ? c.folder.split('/') : []
    for (let i = 1; i <= parts.length; i++) set.add(parts.slice(0, i).join('/'))
  }
  return [...set].sort((a, b) => a.localeCompare(b))
}

/**
 * Parses a quick-connect string the way common VNC viewers do: "host",
 * "host:port", "user@host:port", "[v6]:port". A number below 100 after a single
 * colon is a display number (":1" is port 5901); "host::port" is always a port.
 * A bare IPv6 address is taken as the host; put it in [brackets] to add a port.
 */
export function parseQuickConnect(
  text: string,
  defaultPort: number
): { host: string; port: number; username: string } | null {
  let t = text.trim()
  if (!t) return null
  let username = ''
  const at = t.lastIndexOf('@')
  if (at > 0) {
    username = t.slice(0, at)
    t = t.slice(at + 1)
  }
  let host = t
  let port = defaultPort
  const v6 = /^\[([^\]]+)\](?::(\d+))?$/.exec(t)
  if (v6) {
    host = v6[1] ?? ''
    if (v6[2]) port = Number(v6[2])
  } else if (/^[^:]+::\d+$/.test(t) && !/^[0-9a-fA-F]{1,4}::/.test(t)) {
    // "host::port" (but "fe80::1" is an IPv6 address)
    const [h, p] = t.split('::')
    host = h ?? ''
    port = Number(p)
  } else if ((t.match(/:/g) ?? []).length === 1) {
    const [h, p] = t.split(':')
    host = h ?? ''
    if (!/^\d+$/.test(p ?? '')) return null
    port = Number(p)
    if (port < 100) port += 5900
  }
  if (!host) return null
  return { host, port, username }
}
