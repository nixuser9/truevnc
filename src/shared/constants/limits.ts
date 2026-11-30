export const DEFAULT_VNC_PORT = 5900
/** Maximum concurrent bridge sessions (pending + active). */
export const MAX_SESSIONS = 8
/** TCP connect timeout to the VNC server. */
export const CONNECT_TIMEOUT_MS = 10_000
/** How long a freshly issued bridge URL stays valid before it must be used. */
export const SESSION_TOKEN_TTL_MS = 15_000
/** Largest clipboard text we move in either direction (characters). */
export const MAX_CLIPBOARD_CHARS = 1_000_000
