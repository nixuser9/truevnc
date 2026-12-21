import { mkdtemp, readFile, rm, stat, writeFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ConnectionStore,
  PasswordStorageUnavailableError,
  type SecretCipher
} from '../../src/main/services/connection-store'

/** Reversible stand-in for safeStorage that clearly is not plain text. */
function fakeCipher(available = true, rotated = false): SecretCipher {
  const prefix = rotated ? 'en2:' : 'enc:'
  return {
    isAvailable: async () => available,
    encrypt: async (s) => Buffer.from(`${prefix}${[...s].reverse().join('')}`),
    decrypt: async (b) => ({
      result: [...b.toString().slice(4)].reverse().join(''),
      shouldReEncrypt: !b.toString().startsWith(prefix)
    })
  }
}

let dir: string
let file: string
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'truevnc-store-'))
  file = path.join(dir, 'connections.json')
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('ConnectionStore', () => {
  it('saves, lists and reloads a connection without exposing the password', async () => {
    const store = new ConnectionStore(file, fakeCipher())
    const c = await store.save({ name: 'Lab', host: ' [::1] ', port: 5901, username: 'kim', password: 's3cret' })
    expect(c).toMatchObject({ name: 'Lab', host: '::1', port: 5901, username: 'kim', hasPassword: true })
    expect(c).not.toHaveProperty('password')
    expect(c).not.toHaveProperty('passwordEnc')

    const raw = await readFile(file, 'utf8')
    expect(raw).not.toContain('s3cret')

    const reopened = new ConnectionStore(file, fakeCipher())
    expect(await reopened.list()).toEqual([c])
    expect(await reopened.getPassword(c.id)).toBe('s3cret')
  })

  it('writes the file owner-only on POSIX', async () => {
    if (process.platform === 'win32') return
    await new ConnectionStore(file, fakeCipher()).save({ name: '', host: 'a', port: 1, username: '' })
    expect((await stat(file)).mode & 0o777).toBe(0o600)
  })

  it('defaults the name to the host', async () => {
    const c = await new ConnectionStore(file, fakeCipher()).save({ name: '  ', host: 'pc.local', port: 5900, username: '' })
    expect(c.name).toBe('pc.local')
    expect(c.hasPassword).toBe(false)
  })

  it('keeps, replaces or forgets the password on update', async () => {
    const store = new ConnectionStore(file, fakeCipher())
    const c = await store.save({ name: 'x', host: 'h', port: 5900, username: '', password: 'one' })

    await store.save({ id: c.id, name: 'renamed', host: 'h', port: 5901, username: '' })
    expect(await store.getPassword(c.id)).toBe('one')

    await store.save({ id: c.id, name: 'renamed', host: 'h', port: 5901, username: '', password: 'two' })
    expect(await store.getPassword(c.id)).toBe('two')

    const forgotten = await store.save({ id: c.id, name: 'renamed', host: 'h', port: 5901, username: '', password: null })
    expect(forgotten.hasPassword).toBe(false)
    expect(await store.getPassword(c.id)).toBeNull()
    expect(await store.list()).toHaveLength(1)
  })

  it('refuses to store a password without a secure key store, and saves nothing', async () => {
    const store = new ConnectionStore(file, fakeCipher(false))
    expect(await store.canSavePasswords()).toBe(false)
    await expect(store.save({ name: '', host: 'h', port: 1, username: '', password: 'pw' })).rejects.toBeInstanceOf(
      PasswordStorageUnavailableError
    )
    expect(await store.list()).toEqual([])
    // Without a password it still works.
    await store.save({ name: '', host: 'h', port: 1, username: '' })
    expect(await store.list()).toHaveLength(1)
  })

  it('rejects invalid input and unknown ids', async () => {
    const store = new ConnectionStore(file, fakeCipher())
    await expect(store.save({ name: '', host: 'bad host', port: 1, username: '' })).rejects.toThrow()
    await expect(store.save({ name: '', host: 'h', port: 70000, username: '' })).rejects.toThrow()
    await expect(store.save({ id: 'doesnotexist', name: '', host: 'h', port: 1, username: '' })).rejects.toThrow(
      'not found'
    )
    await expect(store.getPassword('doesnotexist')).rejects.toThrow('not found')
  })

  it('removes connections and sorts by most recently used', async () => {
    let t = 0
    const store = new ConnectionStore(file, fakeCipher(), () => new Date(Date.UTC(2026, 0, 1, 0, 0, t++)))
    const a = await store.save({ name: 'a', host: 'a', port: 1, username: '' })
    const b = await store.save({ name: 'b', host: 'b', port: 1, username: '' })
    expect((await store.list()).map((c) => c.name)).toEqual(['b', 'a'])
    await store.markUsed(a.id)
    expect((await store.list()).map((c) => c.name)).toEqual(['a', 'b'])
    await store.remove(b.id)
    await store.remove(b.id) // idempotent
    expect((await store.list()).map((c) => c.name)).toEqual(['a'])
  })

  it('re-encrypts a password when the OS key was rotated', async () => {
    const c = await new ConnectionStore(file, fakeCipher()).save({ name: '', host: 'h', port: 1, username: '', password: 'pw' })
    expect(await readFile(file, 'utf8')).toContain(Buffer.from('enc:wp').toString('base64'))
    const rotated = new ConnectionStore(file, fakeCipher(true, true))
    expect(await rotated.getPassword(c.id)).toBe('pw')
    expect(await readFile(file, 'utf8')).toContain(Buffer.from('en2:wp').toString('base64'))
  })

  it('moves a corrupt file aside instead of overwriting it', async () => {
    await writeFile(file, '{not json')
    const store = new ConnectionStore(file, fakeCipher())
    expect(await store.list()).toEqual([])
    const files = await readdir(dir)
    expect(files.some((f) => f.startsWith('connections.json.corrupt-'))).toBe(true)
  })
})
