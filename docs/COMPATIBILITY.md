# Compatibility matrix

Only combinations that were actually exercised are marked as tested. Everything else is
"expected" (noVNC supports it) or "unknown".

## Viewer platforms

| Platform | Status |
|---|---|
| Linux x64 (Ubuntu 24.04, X11 via Xvfb) | Tested: dev build and packaged `linux-unpacked` build pass the E2E suite |
| Windows 10 / 11 x64 | Packaged in CI (NSIS + portable). Not yet run against a server |
| Other Linux distributions | AppImage, deb and rpm are built. Untested |

## Remote servers

| Server | Host OS | Version | Security type | Result |
|---|---|---|---|---|
| TigerVNC (`Xtigervnc`) | Ubuntu 24.04 | 1.13.1 | VncAuth | Tested: connect, framebuffer, keyboard, mouse buttons 1 to 3, wheel, password prompt, wrong password, disconnect |
| TigerVNC (`Xtigervnc`) | Ubuntu 24.04 | 1.13.1 | VeNCrypt Plain (username + password via PAM) | Tested: login from the form, wrong password, username/password prompt |
| TigerVNC | Windows | | | Unknown |
| TightVNC | Windows | | | Expected (VncAuth, Tight encoding) |
| UltraVNC | Windows | | | Expected for VncAuth. MSLogonII supported by noVNC, untested |
| RealVNC Server | any | | | Only with "VNC password" authentication. RA2 needs server verification UI (not yet) |
| macOS Screen Sharing | macOS | | | Expected via Apple ARD auth (noVNC), untested |
| GNOME Remote Desktop (VNC) | Linux | | | Unknown |

## Protocol features

| Feature | Tested |
|---|---|
| RFB 3.8 handshake | Yes (TigerVNC) |
| RFB 3.3 / 3.7 | Not yet |
| VNC authentication | Yes |
| Username + password (VeNCrypt Plain) | Yes |
| Wrong password error | Yes |
| Refused connection error | Yes |
| Framebuffer updates | Yes |
| Keyboard events | Yes |
| Pointer events (buttons 1 to 3, wheel up) | Yes |
| Clipboard | Not yet |
| DesktopSize (resolution change) | Not yet |
