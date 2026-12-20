import { z } from 'zod'
import { hostSchema, portSchema } from './connection'

export const MAX_SAVED_CONNECTIONS = 500
export const MAX_SAVED_PASSWORD_CHARS = 1024

export const savedConnectionIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,64}$/, 'Invalid saved connection id')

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
    name: z.string().trim().max(100, 'Name is too long'),
    host: hostSchema,
    port: portSchema,
    username: z.string().trim().max(255, 'Username is too long'),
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
  hasPassword: boolean
  createdAt: string
  lastUsedAt: string | null
}
