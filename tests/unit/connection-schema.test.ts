import { describe, expect, it } from 'vitest'
import { isValidHost, sessionOpenRequestSchema } from '../../src/shared/schemas/connection'

describe('host validation', () => {
  it.each(['localhost', '192.168.1.20', 'my-pc.local', 'vnc.example.com', '::1', '[fe80::1]', 'FE80::abcd:1'])(
    'accepts %s',
    (h) => expect(isValidHost(h)).toBe(true)
  )

  it.each(['', ' ', '999.1.1.1', '-bad.com', 'a..b', 'host name', 'host:5900', 'http://x', 'a::b::c', '1.2.3'])(
    'rejects %j',
    (h) => expect(isValidHost(h)).toBe(false)
  )
})

describe('sessionOpenRequestSchema', () => {
  it('accepts host and port, trims and unbrackets', () => {
    expect(sessionOpenRequestSchema.parse({ host: ' [::1] ', port: 5901 })).toEqual({ host: '::1', port: 5901 })
  })

  it('rejects bad ports', () => {
    for (const port of [0, 65536, 59.5, Number.NaN]) {
      expect(sessionOpenRequestSchema.safeParse({ host: 'h', port }).success).toBe(false)
    }
  })

  it('rejects unknown keys (no credentials over IPC)', () => {
    expect(sessionOpenRequestSchema.safeParse({ host: 'h', port: 5900, password: 'x' }).success).toBe(false)
  })
})
