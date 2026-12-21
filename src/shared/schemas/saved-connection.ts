import { z } from 'zod'
import { hostSchema, portSchema } from './connection'

export const MAX_SAVED_CONNECTIONS = 500
export const MAX_SAVED_PASSWORD_CHARS = 1024
export const MAX_NOTES_CHARS = 2000
/** Export/import file size limit (a full 500-session export is well under this). */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024

export const savedConnectionIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,64}$/, 'Invalid saved connection id')

export const SESSION_COLORS = ['none', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'] as const
export type SessionColor = (typeof SESSION_COLORS)[number]

export const SCALING_MODES = ['fit', 'original', 'remote'] as const
export type ScalingMode = (typeof SCALING_MODES)[number]

/**
 * A folder path such as "Office/Floor 2". Empty means the top level.
 * Segments are trimmed; empty segments are dropped.
 */
export const folderSchema = z
  .string()
  .max(200, 'Folder name is too long')
  .transform((s) =>
    s
      .split('/')
      .map((p) => p.trim())
      .filter(Boolean)
      .join('/')
  )

/** Per-session display options handed to noVNC. */
export const sessionOptionsSchema = z
  .object({
    viewOnly: z.boolean().default(false),
    scaling: z.enum(SCALING_MODES).default('fit'),
    /** JPEG quality 0 (worst) .. 9 (best). */
    quality: z.number().int().min(0).max(9).default(6),
    /** Compression 0 (none) .. 9 (most). */
    compression: z.number().int().min(0).max(9).default(2),
    /** Ask the server to keep other viewers connected. */
    shared: z.boolean().default(true),
    /** Show a small dot when the server hides its cursor. */
    showDotCursor: z.boolean().default(false)
  })
  .strict()

export type SessionOptions = z.output<typeof sessionOptionsSchema>
export const DEFAULT_SESSION_OPTIONS: SessionOptions = sessionOptionsSchema.parse({})

/** Fields that describe a session, shared by save input and import entries. */
const sessionFields = {
  name: z.string().trim().max(100, 'Name is too long'),
  host: hostSchema,
  port: portSchema,
  username: z.string().trim().max(255, 'Username is too long'),
  folder: folderSchema.default(''),
  favorite: z.boolean().default(false),
  color: z.enum(SESSION_COLORS).default('none'),
  notes: z.string().max(MAX_NOTES_CHARS, 'Notes are too long').default(''),
  options: sessionOptionsSchema.default(DEFAULT_SESSION_OPTIONS)
}

/**
 * Renderer -> main: create or update a saved connection.
 *
 * `password` has three meanings: a string stores (encrypts) that password,
 * `null` forgets any stored password, and leaving it out keeps whatever is
 * stored. That lets the renderer edit a connection without ever reading back
 * its password.
 */
export const savedConnectionInputSchema = z
  .object({
    id: savedConnectionIdSchema.optional(),
    ...sessionFields,
    password: z.string().max(MAX_SAVED_PASSWORD_CHARS).nullable().optional()
  })
  .strict()

export type SavedConnectionInput = z.input<typeof savedConnectionInputSchema>

/** Main -> renderer: a saved connection, never with its password. */
export interface SavedConnection {
  id: string
  name: string
  host: string
  port: number
  username: string
  folder: string
  favorite: boolean
  color: SessionColor
  notes: string
  options: SessionOptions
  hasPassword: boolean
  createdAt: string
  lastUsedAt: string | null
  useCount: number
}

/**
 * Exported session file. Passwords are never exported: they are encrypted
 * with a key that only exists on this machine anyway.
 */
export const EXPORT_FORMAT = 'truevnc-sessions'
export const exportFileSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(1),
  sessions: z
    .array(z.object({ ...sessionFields, name: sessionFields.name.default('') }).strip())
    .max(MAX_SAVED_CONNECTIONS, 'Too many sessions in file')
})
export type ExportFile = z.input<typeof exportFileSchema>

export const folderRenameSchema = z
  .object({ from: folderSchema, to: folderSchema })
  .strict()
  .refine((v) => v.from !== '', 'Choose a folder to rename')

export interface ImportResult {
  /** Sessions added. */
  added: number
  /** Sessions skipped because one with the same host, port and username already exists. */
  skipped: number
}
