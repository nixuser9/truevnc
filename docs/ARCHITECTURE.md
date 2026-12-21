# Architecture

TrueVNC is a single Electron application split into the three usual processes. There is no
backend service and no external websockify.

```
┌──────────────────────── Renderer (sandboxed, no Node) ───────────────────────┐
│ React UI  ──►  noVNC RFB client  ──►  canvas                                  │
│                   │ WebSocket (binary)        window.truevnc (preload API)    │
└───────────────────┼─────────────────────────────────────┼─────────────────────┘
                    │ ws://127.0.0.1:<random>/session/<id>?token=<256-bit>      │ IPC (allowlisted)
┌───────────────────▼───────────────── Main process ──────▼─────────────────────┐
│ TcpBridge (ws server, loopback only)  ◄──  ConnectionManager  ◄── IPC handlers│
│        │ net.Socket                                            (Zod-validated)│
└────────┼──────────────────────────────────────────────────────────────────────┘
         ▼ TCP
   VNC server (TigerVNC, TightVNC, UltraVNC, RealVNC, macOS, …)
```

## Why this shape

* **noVNC for RFB.** It is the most widely deployed JavaScript RFB implementation and already
  handles RFB 3.3/3.7/3.8, VNC auth, Apple ARD auth, RealVNC RA2, UltraVNC MSLogonII, VeNCrypt
  (plain), Tight/ZRLE/Hextile/RRE/CopyRect/Raw/JPEG/H.264 encodings, DesktopSize and extended
  clipboard. We use it as a library (`@novnc/novnc`, `core/rfb.js`) and do not reimplement the
  protocol.
* **A bridge inside the main process.** Browsers cannot open raw TCP sockets, and noVNC only
  speaks WebSocket. Instead of shipping websockify, the main process runs a tiny `ws` server on
  `127.0.0.1` and pipes each WebSocket to one TCP connection.
* **Credentials never leave the renderer.** The renderer only sends `{host, port}` over IPC. The
  password goes straight into noVNC, which performs the challenge/response over the bridge. The
  main process sees ciphertext bytes it does not inspect or log.
* **Saved connections** live in the main process (`ConnectionStore`, a JSON file in the user
  data folder). Passwords in it are encrypted with `safeStorage`; the renderer gets the list
  without passwords and asks for one password, decrypted, only when the user connects to that
  server. See docs/SECURITY.md.

## Connection lifecycle

1. The user submits host and port. The renderer validates them with the shared Zod schema.
2. `window.truevnc.session.open({host, port})` invokes `session:open`. The main process checks
   the sender frame is our own renderer, validates again with the same schema (strict, so extra
   fields such as a password are rejected) and asks `ConnectionManager` for a session.
3. `TcpBridge.createSession` reserves a session id and a random 32-byte token valid for 15 s and
   returns `ws://127.0.0.1:<port>/session/<id>?token=…`. The destination is fixed at this point.
4. The renderer constructs `new RFB(element, url, {credentials})`. On upgrade the bridge checks
   the peer is loopback, the session is pending and unexpired, and the token matches (constant
   time). The token is then spent.
5. The bridge opens the TCP connection (10 s timeout) and forwards bytes in both directions.
   TCP reads pause when more than 4 MB is queued on the WebSocket; WebSocket reads pause when
   the TCP write buffer is full.
6. Any TCP error is mapped to a user-facing message ("Connection refused by …", "Host … could not
   be found", …), sent to the owning window over `session:event`, and the WebSocket is closed
   with an application close code (4001 to 4003).
7. Disconnect, window close, renderer crash or app quit all tear the session down: the
   `ConnectionManager` closes every session owned by a destroyed `webContents`, and
   `before-quit` stops the bridge.

## IPC surface

| Channel | Direction | Payload | Validation |
|---|---|---|---|
| `session:open` | renderer → main | `{host, port}` | strict Zod schema, trusted sender |
| `session:close` | renderer → main | session id | id regex, must be owned by caller |
| `session:event` | main → renderer | `{sessionId, type, message?}` | sent only to the owning window |
| `clipboard:read` | renderer → main | none | trusted sender, 1M character cap |
| `clipboard:write` | renderer → main | string | Zod max length, trusted sender |

The preload exposes exactly these through `contextBridge` as `window.truevnc`
(`src/shared/types/api.ts`). Nothing else from Node or Electron is reachable.

## Rendering and performance

noVNC draws into its own canvas. React state only changes on lifecycle events (connecting,
connected, credentials prompt, disconnected), so framebuffer updates never re-render React.
Fit-to-window uses noVNC's `scaleViewport`; original size lets noVNC's container scroll.

## Build

`electron-vite` builds three bundles: main (CommonJS, Node target), preload (single CommonJS file
with everything but `electron` inlined, as sandboxed preloads cannot `require` local files) and
renderer (ESM, `esnext` target because noVNC uses top-level await). `electron-builder` packages
NSIS and portable builds for Windows, and AppImage, deb and rpm for Linux.
