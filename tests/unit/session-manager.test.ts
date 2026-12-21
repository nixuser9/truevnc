import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConnectionStore, type SecretCipher } from '../../src/main/services/connection-store'
import {
  allFolders,
  buildTree,
  matchesSearch,
  parseQuickConnect,
  sortSessions
} from '../../src/shared/sessions/list'
import { DEFAULT_SESSION_OPTIONS, type SavedConnection } from '../../src/shared/schemas/saved-connection'

const cipher: SecretCipher = {
  isAvailable: async () => true,
  encrypt: async (s) => Buffer.from(`enc:${s}`),
  decrypt: async (b) => ({ result: b.toString().slice(4), shouldReEncrypt: false })
}

let dir: string
let file: string
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'truevnc-sessions-'))
  file = path.join(dir, 'connections.json')
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('ConnectionStore session manager features', () => {
  it('loads files written by 0.1.x with default folder, options and counters', async () => {
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        connections: [
          {
            id: 'abcdefghijkl',
            name: 'Old',
            host: 'h',
            port: 5900,
            username: '',
            passwordEnc: null,
            createdAt: '2026-12-01T00:00:00.000Z',
            lastUsedAt: null
          }
        ]
      })
    )
    const [c] = await new ConnectionStore(file, cipher).list()
    expect(c).toMatchObject({
      name: 'Old',
      folder: '',
      favorite: false,
      color: 'none',
      notes: '',
      useCount: 0,
      options: DEFAULT_SESSION_OPTIONS
    })
  })

  it('stores folder, favorite, color, notes and display options', async () => {
    const store = new ConnectionStore(file, cipher)
    const c = await store.save({
      name: 'Lab',
      host: 'lab',
      port: 5901,
      username: '',
      folder: ' Office / Floor 2 /',
      favorite: true,
      color: 'green',
      notes: 'rack 3',
      options: { viewOnly: true, scaling: 'remote', quality: 9, compression: 0, shared: false, showDotCursor: true }
    })
    expect(c.folder).toBe('Office/Floor 2')
    const [again] = await new ConnectionStore(file, cipher).list()
    expect(again).toEqual(c)
    await expect(
      store.save({ name: '', host: 'h', port: 1, username: '', options: { quality: 12 } as never })
    ).rejects.toThrow()
  })

  it('counts connections', async () => {
    const store = new ConnectionStore(file, cipher)
    const c = await store.save({ name: 'a', host: 'a', port: 1, username: '' })
    await store.markUsed(c.id)
    await store.markUsed(c.id)
    expect((await store.list())[0]?.useCount).toBe(2)
  })

  it('duplicates a session with its password', async () => {
    const store = new ConnectionStore(file, cipher)
    const c = await store.save({ name: 'Box', host: 'box', port: 1, username: 'u', password: 'pw', folder: 'F' })
    await store.markUsed(c.id)
    const copy = await store.duplicate(c.id)
    expect(copy).toMatchObject({ name: 'Box (copy)', host: 'box', folder: 'F', hasPassword: true, useCount: 0, lastUsedAt: null })
    expect(copy.id).not.toBe(c.id)
    expect(await store.getPassword(copy.id)).toBe('pw')
    await expect(store.duplicate('doesnotexist')).rejects.toThrow('not found')
  })

  it('renames and removes folders, including subfolders', async () => {
    const store = new ConnectionStore(file, cipher)
    await store.save({ name: 'a', host: 'a', port: 1, username: '', folder: 'Office' })
    await store.save({ name: 'b', host: 'b', port: 1, username: '', folder: 'Office/Floor 2' })
    await store.save({ name: 'c', host: 'c', port: 1, username: '', folder: 'Officer' })
    expect(await store.renameFolder({ from: 'Office', to: 'HQ' })).toBe(2)
    const byName = Object.fromEntries((await store.list()).map((c) => [c.name, c.folder]))
    expect(byName).toEqual({ a: 'HQ', b: 'HQ/Floor 2', c: 'Officer' })
    // Removing a folder moves its sessions to the parent.
    expect(await store.renameFolder({ from: 'HQ/Floor 2', to: 'HQ' })).toBe(1)
    expect(await store.renameFolder({ from: 'HQ', to: '' })).toBe(2)
    expect((await store.list()).filter((c) => c.folder === '')).toHaveLength(2)
  })

  it('exports without passwords and imports without duplicates', async () => {
    const store = new ConnectionStore(file, cipher)
    await store.save({ name: 'A', host: 'a', port: 5900, username: 'u', password: 'secret', folder: 'X', favorite: true })
    await store.save({ name: 'B', host: 'b', port: 5901, username: '' })
    const exported = await store.exportAll()
    const text = JSON.stringify(exported)
    expect(text).not.toContain('secret')
    expect(text).not.toContain('passwordEnc')
    expect(exported.sessions).toHaveLength(2)

    const other = new ConnectionStore(path.join(dir, 'other.json'), cipher)
    await other.save({ name: 'B already here', host: 'B', port: 5901, username: '' })
    expect(await other.importAll(JSON.parse(text))).toEqual({ added: 1, skipped: 1 })
    const imported = (await other.list()).find((c) => c.name === 'A')
    expect(imported).toMatchObject({ host: 'a', folder: 'X', favorite: true, hasPassword: false })
    // Importing again adds nothing.
    expect(await other.importAll(JSON.parse(text))).toEqual({ added: 0, skipped: 2 })
    expect(await readFile(path.join(dir, 'other.json'), 'utf8')).not.toContain('secret')
  })

  it('rejects files that are not TrueVNC session exports', async () => {
    const store = new ConnectionStore(file, cipher)
    await expect(store.importAll({ hello: 1 })).rejects.toThrow('not a TrueVNC sessions file')
    await expect(
      store.importAll({ format: 'truevnc-sessions', version: 1, sessions: [{ host: 'bad host', port: 1, username: '' }] })
    ).rejects.toThrow('not a TrueVNC sessions file')
    expect(await store.list()).toEqual([])
  })
})

function s(name: string, extra: Partial<SavedConnection> = {}): SavedConnection {
  return {
    id: name,
    name,
    host: `${name}.lan`,
    port: 5900,
    username: '',
    folder: '',
    favorite: false,
    color: 'none',
    notes: '',
    options: DEFAULT_SESSION_OPTIONS,
    hasPassword: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    lastUsedAt: null,
    useCount: 0,
    ...extra
  }
}

describe('session list helpers', () => {
  it('builds a folder tree with counts', () => {
    const tree = buildTree(
      [s('pc10'), s('pc2', { folder: 'Office' }), s('nas', { folder: 'Office/Rack' }), s('mac', { folder: 'Home' })],
      'name'
    )
    expect(tree.folders.map((f) => [f.name, f.total])).toEqual([
      ['Home', 1],
      ['Office', 2]
    ])
    expect(tree.folders[1]?.folders[0]).toMatchObject({ path: 'Office/Rack', total: 1 })
    expect(tree.sessions.map((c) => c.name)).toEqual(['pc10'])
    expect(allFolders([s('a', { folder: 'A/B/C' })])).toEqual(['A', 'A/B', 'A/B/C'])
  })

  it('sorts by name, recent use and use count', () => {
    const list = [
      s('pc10', { useCount: 1, lastUsedAt: '2026-01-03T00:00:00Z' }),
      s('pc2', { useCount: 5, lastUsedAt: '2026-01-01T00:00:00Z' }),
      s('Alpha')
    ]
    expect(sortSessions(list, 'name').map((c) => c.name)).toEqual(['Alpha', 'pc2', 'pc10'])
    expect(sortSessions(list, 'recent').map((c) => c.name)).toEqual(['pc10', 'pc2', 'Alpha'])
    expect(sortSessions(list, 'most-used').map((c) => c.name)).toEqual(['pc2', 'pc10', 'Alpha'])
  })

  it('searches name, host, user, folder and notes', () => {
    const c = s('Build box', { username: 'kim', folder: 'Lab', notes: 'GPU rig' })
    for (const q of ['build', 'BOX.LAN', 'kim', 'lab', 'gpu', '5900', '  ']) expect(matchesSearch(c, q)).toBe(true)
    expect(matchesSearch(c, 'nope')).toBe(false)
  })

  it('parses quick connect text like other VNC viewers', () => {
    expect(parseQuickConnect('pc.local', 5900)).toEqual({ host: 'pc.local', port: 5900, username: '' })
    expect(parseQuickConnect('pc.local:5905', 5900)).toEqual({ host: 'pc.local', port: 5905, username: '' })
    expect(parseQuickConnect('pc.local:1', 5900)).toEqual({ host: 'pc.local', port: 5901, username: '' })
    expect(parseQuickConnect('pc.local::22', 5900)).toEqual({ host: 'pc.local', port: 22, username: '' })
    expect(parseQuickConnect('kim@10.0.0.5:5901', 5900)).toEqual({ host: '10.0.0.5', port: 5901, username: 'kim' })
    expect(parseQuickConnect('[::1]:5902', 5900)).toEqual({ host: '::1', port: 5902, username: '' })
    expect(parseQuickConnect('fe80::1', 5900)).toEqual({ host: 'fe80::1', port: 5900, username: '' })
    expect(parseQuickConnect('host:abc', 5900)).toBeNull()
    expect(parseQuickConnect('  ', 5900)).toBeNull()
  })
})
