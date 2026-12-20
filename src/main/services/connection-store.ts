import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import {
  MAX_SAVED_CONNECTIONS,
  savedConnectionInputSchema,
  type SavedConnection,
  type SavedConnectionInput
} from '../../shared/schemas/saved-connection'

/** Encrypts saved passwords. In the app this is Electron safeStorage. */
export interface SecretCipher {
  /** False when the OS offers no real key store, e.g. Linux without a keyring. */
  isAvailable(): Promise<boolean>
  encrypt(plain: string): Promise<Buffer>
  /** `shouldReEncrypt` is set when the OS key was rotated since encryption. */
  decrypt(cipher: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>
}

const storedSchema = z.object({
  id: z.string(),
  name: z.string(),
  host: z.string(),
  port: z.number(),
  username: z.string(),
  /** base64 of the safeStorage ciphertext; never plain text. */
  passwordEnc: z.string().nullable(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable()
})
type Stored = z.infer<typeof storedSchema>

const fileSchema = z.object({ version: z.literal(1), connections: z.array(storedSchema) })

export class PasswordStorageUnavailableError extends Error {
  constructor() {
    super(
      'This system has no secure key store, so TrueVNC cannot save passwords. On Linux, install and unlock a keyring such as GNOME Keyring or KWallet.'
    )
  }
}

/**
 * Saved connections, kept in one JSON file in the user data folder. Passwords
 * are encrypted with the OS key store (DPAPI on Windows, libsecret/KWallet on
 * Linux) and only ever decrypted on request, one at a time.
 */
export class ConnectionStore {
  private cache: Stored[] | null = null
  private writing: Promise<void> = Promise.resolve()

  constructor(
    private readonly filePath: string,
    private readonly cipher: SecretCipher,
    private readonly now: () => Date = () => new Date()
  ) {}

  canSavePasswords(): Promise<boolean> {
    return this.cipher.isAvailable()
  }

  async list(): Promise<SavedConnection[]> {
    const all = await this.load()
    return [...all]
      .sort((a, b) => (b.lastUsedAt ?? b.createdAt).localeCompare(a.lastUsedAt ?? a.createdAt))
      .map(toPublic)
  }

  async save(raw: SavedConnectionInput): Promise<SavedConnection> {
    const input = savedConnectionInputSchema.parse(raw)
    const wantsPassword = typeof input.password === 'string' && input.password !== ''
    if (wantsPassword && !(await this.cipher.isAvailable())) throw new PasswordStorageUnavailableError()
    const passwordEnc = wantsPassword
      ? (await this.cipher.encrypt(input.password as string)).toString('base64')
      : undefined
    const all = await this.load()
    let entry = input.id ? all.find((c) => c.id === input.id) : undefined
    if (input.id && !entry) throw new Error('Saved connection not found')
    if (!entry) {
      if (all.length >= MAX_SAVED_CONNECTIONS) throw new Error('Too many saved connections')
      entry = {
        id: randomBytes(12).toString('base64url'),
        name: '',
        host: '',
        port: 0,
        username: '',
        passwordEnc: null,
        createdAt: this.now().toISOString(),
        lastUsedAt: null
      }
      all.push(entry)
    }
    entry.name = input.name || input.host
    entry.host = input.host
    entry.port = input.port
    entry.username = input.username
    if (input.password === null || input.password === '') {
      entry.passwordEnc = null
    } else if (passwordEnc !== undefined) {
      entry.passwordEnc = passwordEnc
    }
    await this.persist()
    return toPublic(entry)
  }

  async remove(id: string): Promise<void> {
    const all = await this.load()
    const i = all.findIndex((c) => c.id === id)
    if (i === -1) return
    all.splice(i, 1)
    await this.persist()
  }

  /** Decrypts the stored password, or returns null when none is saved. */
  async getPassword(id: string): Promise<string | null> {
    const entry = (await this.load()).find((c) => c.id === id)
    if (!entry) throw new Error('Saved connection not found')
    if (!entry.passwordEnc) return null
    if (!(await this.cipher.isAvailable())) throw new PasswordStorageUnavailableError()
    const { result, shouldReEncrypt } = await this.cipher.decrypt(
      Buffer.from(entry.passwordEnc, 'base64')
    )
    if (shouldReEncrypt) {
      entry.passwordEnc = (await this.cipher.encrypt(result)).toString('base64')
      await this.persist()
    }
    return result
  }

  async markUsed(id: string): Promise<void> {
    const entry = (await this.load()).find((c) => c.id === id)
    if (!entry) return
    entry.lastUsedAt = this.now().toISOString()
    await this.persist()
  }

  private async load(): Promise<Stored[]> {
    if (this.cache) return this.cache
    let text: string
    try {
      text = await fs.readFile(this.filePath, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return (this.cache = [])
      throw err
    }
    const parsed = fileSchema.safeParse(safeJson(text))
    if (!parsed.success) {
      // Keep the unreadable file for inspection instead of overwriting it.
      await fs.rename(this.filePath, `${this.filePath}.corrupt-${Date.now()}`).catch(() => {})
      return (this.cache = [])
    }
    return (this.cache = parsed.data.connections)
  }

  /** Writes are serialized and atomic (temp file + rename), owner-only on POSIX. */
  private persist(): Promise<void> {
    const data = JSON.stringify({ version: 1, connections: this.cache ?? [] }, null, 2)
    const run = async (): Promise<void> => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.${process.pid}.tmp`
      await fs.writeFile(tmp, data, { encoding: 'utf8', mode: 0o600 })
      await fs.rename(tmp, this.filePath)
    }
    this.writing = this.writing.then(run, run)
    return this.writing
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function toPublic(c: Stored): SavedConnection {
  return {
    id: c.id,
    name: c.name,
    host: c.host,
    port: c.port,
    username: c.username,
    hasPassword: c.passwordEnc !== null,
    createdAt: c.createdAt,
    lastUsedAt: c.lastUsedAt
  }
}
