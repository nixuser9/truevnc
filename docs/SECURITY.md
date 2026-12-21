# Security

## What is in place (vertical slice)

**Electron hardening**

* `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webviewTag: false`.
* Content Security Policy in `src/renderer/index.html`: `default-src 'none'`, scripts only from
  the app, network only to `ws://127.0.0.1:*`. Development mode relaxes `script-src` for Vite's
  inline HMR preamble; production builds never do.
* All permission requests are denied except fullscreen, sanitized clipboard write and pointer
  lock.
* Navigation away from the app, new windows and `<webview>` attachment are blocked. `https://`
  links open in the system browser.
* A single-instance lock.

**IPC**

* Eleven allowlisted channels, each exposed through a typed preload method.
* Every handler checks the calling frame is our renderer (the Vite dev server URL only when the
  app is unpackaged) and validates arguments with Zod in the main process.
* The open-session schema is strict, so credentials cannot be sent to the main process even by
  mistake.

**Transport bridge**

* Bound to `127.0.0.1` on a random port, never a public interface. Non-loopback peers are
  rejected.
* The destination is chosen by the main process after validation. A WebSocket client cannot
  pick a host or port.
* 256-bit random token per session, compared in constant time, single use, 15 s lifetime.
* At most 8 concurrent sessions, a 16 MB maximum WebSocket message, binary frames only, a 10 s
  connect timeout.
* Sessions are closed when their window is destroyed and when the app quits.
* Payloads are never logged. Logs (electron-log) contain host, port and session id only.

**Credentials**

* A typed password lives only in renderer memory for the duration of the connection attempt and
  is handed to noVNC. It is never logged.
* **Saved connections** are kept in `connections.json` in the user data folder (owner-only file
  mode on Linux, written atomically). A password is stored only when the user ticks
  **Remember password**, and only encrypted with Electron `safeStorage`: DPAPI on Windows,
  GNOME Keyring / libsecret or KWallet on Linux. Plain text is never written.
* On Linux without a keyring Electron falls back to a fixed built-in key (`basic_text`). That is
  obfuscation, not encryption, so TrueVNC refuses to remember passwords there and says why. The
  server, port and username can still be saved.
* The renderer never reads stored passwords in bulk. The list it gets has a `hasPassword` flag
  only. When the user connects, the main process decrypts that one password on request
  (`saved:get-password`) and the renderer passes it to noVNC. Editing a connection never shows
  the stored password; an empty password box keeps it.
* If the OS key was rotated, a password is re-encrypted with the new key the next time it is
  read.
* **Session export never includes passwords**, encrypted or not. Export and import paths come
  only from a native file dialog shown by the main process, never from the renderer; imported
  files are size-capped (2 MB) and every entry is validated with the same Zod schema as a
  hand-entered session. Duplicating a session copies its encrypted password inside the main
  process without decrypting it.

## Known gaps (planned)

* **Username + password over VeNCrypt Plain is sent in clear text.** noVNC cannot do the TLS
  layer of VeNCrypt, so when a server offers only "Plain", the username and password cross the
  network unencrypted (unlike classic VNC auth, which never sends the password itself). Only
  use it on a trusted network or through an SSH tunnel or VPN. Apple ARD and UltraVNC MSLogonII
  encrypt the credentials with a Diffie-Hellman exchange.
* **Transport encryption.** Classic VNC authentication protects the password with DES
  challenge/response but does not encrypt the session. The viewer labels every connection
  "Unencrypted" and the connection form warns about it. Built-in SSH tunnelling is
  milestone 6. Until then, use an SSH tunnel (`ssh -L 5901:localhost:5900 host`) or a VPN.
* **Saved passwords and the logged-in user.** `safeStorage` protects saved passwords from other
  users and from someone who copies the file, not from malware running as the same user.
* **Server identity.** noVNC can raise `serververification` for RA2; the UI does not handle it
  yet, so RA2 servers are not supported in this slice.
* **Destination policy.** Any host and port the user types is allowed. A configurable
  allow/deny policy is planned for milestone 6.
* Running E2E tests as root or on some CI kernels requires `--no-sandbox`. This flag is used by
  tests only and never by the packaged app.
