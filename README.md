# TrueVNC

A lightweight, standalone VNC viewer for **Windows and Linux**, built with Electron, React and
[noVNC](https://github.com/novnc/noVNC). It connects directly to any RFB-compatible server
(TigerVNC, TightVNC, UltraVNC, RealVNC, macOS Screen Sharing and others). No cloud account, no
backend service and no separate websockify proxy are needed.

![Viewer connected to a TigerVNC desktop](docs/screenshot-viewer.png)

## Status

This is the **vertical slice** (milestones 1 and 2 of the plan, plus the basic input and display
parts of milestone 3). It works end to end, and the claims below are backed by automated tests
against a real TigerVNC server.

| Area | Status |
|---|---|
| Electron + React + TypeScript (strict) + Vite + Tailwind shell | Done |
| Secure IPC (context isolation, sandboxed renderer, allowlisted channels, Zod validation) | Done |
| Main-process WebSocket-to-TCP bridge (loopback only, one-time tokens, backpressure, limits) | Done |
| noVNC RFB client: handshake, VNC password auth, username + password auth, framebuffer rendering | Done, tested on TigerVNC 1.13.1 |
| Keyboard and mouse (left, middle, right, wheel), Ctrl+Alt+Del | Done, tested |
| Fit-to-window and original size, fullscreen | Done |
| Text clipboard in both directions (1M character cap) | Implemented, not yet covered by automated tests |
| Clear errors for refused connections, bad hosts, wrong passwords, lost connections | Done, partly tested |
| Saved connections with optional saved password (`safeStorage`: DPAPI, libsecret, KWallet), most recently used first | Done, tested on Linux with GNOME Keyring |
| Session manager: sidebar list with folders, favourites, colour tags, notes, search, sort, right-click menu, duplicate, recent sessions, quick connect, export/import (no passwords) | Done, tested on Linux |
| Several sessions at once in tabs, reconnect after a dropped session | Done, tested with two sessions |
| Per-session display options: scaling (fit, original, resize remote), quality, compression, view only, shared | Implemented; fit/original tested, the rest not yet covered by automated tests |
| SQLite profile store | Planned (milestone 5) |
| SSH tunnelling | Planned (milestone 6) |
| Zoom controls, settings, themes toggle | Planned |
| Windows, macOS and other server compatibility testing | Planned (milestone 4) |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/SECURITY.md](docs/SECURITY.md) and
[docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## Using it

1. Enter the server's host name or IP address and port (5900 is the VNC default; display `:1`
   is usually port 5901).
2. Enter the password. Fill in **Username** too for servers that log in with an account
   (TigerVNC/RealVNC "Plain" user login, macOS Screen Sharing, UltraVNC MSLogon). Classic VNC
   password servers ignore it. Leave both empty and TrueVNC asks for whatever the server needs.
3. **Save to session list** is ticked by default: give the session a name and, optionally, a
   folder (`Office/Floor 2` nests folders), colour, favourite star and notes. Leave **Remember
   password** ticked to log in without being asked. On Linux, saving passwords needs GNOME
   Keyring or KWallet; without one TrueVNC saves the server but not the password.
   **Display and input** holds per-session scaling, image quality, compression, view-only and
   shared-session settings.
4. Click **Connect** (or **Save** to store it without connecting). Each session opens in its own
   tab; the **Home** tab stays available, and up to 8 sessions can be open at once. The viewer
   toolbar has Disconnect, View only, Ctrl+Alt+Del, scaling and fullscreen. If a session drops,
   its tab offers **Reconnect**.

The **Home** tab's left sidebar is the session manager. Click a session to edit it (an empty
password box keeps the saved password), double-click or press Enter to connect, and right-click
for Connect view-only, Duplicate, favourites, Copy address and Delete. Right-click a folder to
open all its sessions, add a session to it, rename it or remove it (its sessions move up a
level). Search (Ctrl+F) matches name, address, username, folder and notes; the star button
shows favourites only; the sort menu orders by name, recent use or use count. **Quick connect**
takes `host`, `host:port`, `host:1` (display 1, port 5901), `host::port` or `user@host:port`
and connects without saving. **Export** writes every session to a JSON file without passwords;
**Import** adds sessions from such a file and skips ones already in the list. Ctrl+N starts a
new session.

Standard VNC traffic is **not encrypted**, and the viewer says so on every connection. On
untrusted networks, connect through an SSH tunnel or a VPN until built-in SSH tunnelling lands.

## Development

Requirements: Node.js 22+ and npm. End users do not need Node.js; packaged builds bundle
everything.

```bash
npm install
npm run dev          # app with hot reload
npm run build        # typecheck + production bundle into out/
npm run lint         # strict TypeScript checks
npm test             # unit tests (Vitest)
npm run test:e2e     # Playwright E2E against a real VNC server (see below)
npm run build:win    # Windows NSIS installer + portable .exe into dist/ (on Windows)
npm run build:win:on-linux  # the same Windows packages, built on Linux without Wine
npm run build:linux  # AppImage, .deb and .rpm into dist/
npm run package      # installers for the current platform
```

On Linux running as root (for example in containers), Electron needs `--no-sandbox`:
`npx electron-vite dev --noSandbox`.

### Testing

Unit tests cover the bridge (ordering of an 8 MB round trip, token checks, one-time use,
expiry, session limits, refused connections, cleanup in both directions, text-frame
rejection), the connection manager (event routing, ownership, window teardown) and input
validation.

The E2E suite launches the real app, connects to a real TigerVNC server, types a shell command
into a remote `xterm` and checks that the file appears, and moves and clicks the mouse over a
remote `xev` window and checks the buttons and coordinates X reports. On Debian/Ubuntu:

```bash
sudo apt-get install tigervnc-standalone-server tigervnc-tools xterm x11-utils xvfb
npm run build
scripts/test-vnc-server.sh start          # 127.0.0.1:5942, password "truevnc"
TRUEVNC_TEST_VNC=127.0.0.1:5942 TRUEVNC_TEST_DISPLAY=:42 xvfb-run -a npm run test:e2e
scripts/test-vnc-server.sh stop
```

To also test username + password login, start a TigerVNC server that checks system accounts
through PAM and point the suite at it:

```bash
Xtigervnc :43 -rfbport 5943 -localhost=1 -SecurityTypes Plain -PlainUsers=$USER -desktop "TrueVNC plain auth" &
TRUEVNC_TEST_PLAIN_VNC=127.0.0.1:5943 TRUEVNC_TEST_PLAIN_USER=$USER TRUEVNC_TEST_PLAIN_PASSWORD=... npm run test:e2e
```

The saved-password tests need an unlocked keyring. Playwright forces Electron's insecure
`basic` store, so name the real one in `TRUEVNC_PASSWORD_STORE` (honoured by unpackaged builds
only). Without it those tests are skipped and a no-keyring test runs instead:

```bash
sudo apt-get install gnome-keyring dbus-x11
dbus-run-session -- sh -c 'echo -n test | gnome-keyring-daemon --unlock --components=secrets >/dev/null;
  TRUEVNC_PASSWORD_STORE=gnome-libsecret TRUEVNC_TEST_VNC=127.0.0.1:5942 xvfb-run -a npm run test:e2e'
```

Set `TRUEVNC_E2E_EXECUTABLE=dist/linux-unpacked/truevnc` to run the same suite against a
packaged build. CI (`.github/workflows/ci.yml`) runs all of this on every pull request and
builds the Windows and Linux packages.

## Releases

Download installers from the
[Releases page](https://github.com/nixuser9/truevnc/releases):

| Platform | File |
|---|---|
| Windows 10/11 x64, installer | `TrueVNC-<version>-win-x64-setup.exe` |
| Windows 10/11 x64, no install | `TrueVNC-<version>-win-x64-portable.exe` |
| Linux x64, any distribution | `TrueVNC-<version>-linux-x86_64.AppImage` (`chmod +x` and run) |
| Debian / Ubuntu | `TrueVNC-<version>-linux-amd64.deb` (`sudo apt install ./TrueVNC-*.deb`) |
| Fedora / RHEL / openSUSE | `TrueVNC-<version>-linux-x86_64.rpm` (`sudo dnf install ./TrueVNC-*.rpm`) |

The builds are not code-signed yet, so Windows SmartScreen will warn on first run.

To cut a release, bump `version` in `package.json`, merge to `main`, then tag and push:

```bash
git tag v0.2.0 && git push origin v0.2.0
```

`.github/workflows/release.yml` checks that the tag matches `package.json`, runs the tests,
builds on Windows and Linux runners, uploads everything to a draft release, and then publishes
it. Tags with a suffix (for example `v0.2.0-beta.1`) are published as pre-releases.

## Project layout

```
src/
  main/        Electron main process: window, security policy, IPC handlers,
               WebSocket-to-TCP bridge, connection manager, clipboard
  preload/     The only bridge between renderer and main (window.truevnc)
  renderer/    React UI; noVNC runs here and draws the remote screen
  shared/      IPC channel names, limits, Zod schemas, API types
tests/
  unit/        Vitest
  e2e/         Playwright (Electron)
scripts/       test VNC server helper
resources/     app icons
```

## License

Apache-2.0. noVNC is MPL-2.0.
