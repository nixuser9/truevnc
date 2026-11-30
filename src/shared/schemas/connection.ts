import { z } from 'zod'
import { MAX_CLIPBOARD_CHARS } from '../constants/limits'

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
const HOSTNAME =
  /^(?=.{1,253}\.?$)[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.?$/
// Loose IPv6 shape check (hex groups, '::' compression, optional embedded IPv4).
const IPV6 = /^(?=.*:)[0-9a-fA-F:.]{2,45}$/

/** Strip [brackets] from an IPv6 literal. */
export function normalizeHost(host: string): string {
  const h = host.trim()
  return h.startsWith('[') && h.endsWith(']') ? h.slice(1, -1) : h
}

export function isValidHost(host: string): boolean {
  const h = normalizeHost(host)
  if (IPV4.test(h)) return true
  if (h.includes(':')) return IPV6.test(h) && (h.match(/::/g) ?? []).length <= 1
  // Reject all-numeric names that are not valid IPv4 (e.g. "999.1.1.1").
  if (/^[\d.]+$/.test(h)) return false
  return HOSTNAME.test(h)
}

export const hostSchema = z
  .string()
  .trim()
  .min(1, 'Enter a hostname or IP address')
  .max(255)
  .refine(isValidHost, 'Not a valid hostname or IP address')
  .transform(normalizeHost)

export const portSchema = z
  .number({ error: 'Port must be a number' })
  .int('Port must be a whole number')
  .min(1, 'Port must be between 1 and 65535')
  .max(65535, 'Port must be between 1 and 65535')

/** Renderer -> main: open a bridge session to a VNC server. No credentials here. */
export const sessionOpenRequestSchema = z
  .object({
    host: hostSchema,
    port: portSchema
  })
  .strict()

export type SessionOpenRequest = z.input<typeof sessionOpenRequestSchema>

export const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, 'Invalid session id')

export const clipboardTextSchema = z.string().max(MAX_CLIPBOARD_CHARS)
