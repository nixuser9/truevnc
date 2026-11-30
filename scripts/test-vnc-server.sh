#!/usr/bin/env bash
# Start a throwaway TigerVNC server for integration / e2e tests.
#
#   scripts/test-vnc-server.sh start   # display :42 on port 5942, password "truevnc"
#   scripts/test-vnc-server.sh stop
#
# Requires: Xtigervnc and vncpasswd (Debian/Ubuntu: tigervnc-standalone-server,
# tigervnc-tools). Optional: xterm and xev, used by the e2e test as remote apps.
set -euo pipefail

DISPLAY_NUM="${TRUEVNC_TEST_DISPLAY:-42}"
PORT=$((5900 + DISPLAY_NUM))
PASSWORD="${TRUEVNC_TEST_PASSWORD:-truevnc}"
STATE_DIR="${TMPDIR:-/tmp}/truevnc-test-vnc"

start() {
  mkdir -p "$STATE_DIR"
  echo "$PASSWORD" | vncpasswd -f >"$STATE_DIR/passwd"
  chmod 600 "$STATE_DIR/passwd"
  Xtigervnc ":$DISPLAY_NUM" \
    -geometry 1280x800 -depth 24 \
    -rfbport "$PORT" -localhost=1 \
    -SecurityTypes VncAuth -rfbauth "$STATE_DIR/passwd" \
    -AlwaysShared -desktop "TrueVNC test desktop" \
    >"$STATE_DIR/server.log" 2>&1 &
  echo $! >"$STATE_DIR/server.pid"
  for _ in $(seq 1 50); do
    (echo >/dev/tcp/127.0.0.1/$PORT) 2>/dev/null && break
    sleep 0.1
  done
  echo "TigerVNC test server on 127.0.0.1:$PORT (display :$DISPLAY_NUM)"
}

stop() {
  if [[ -f "$STATE_DIR/server.pid" ]]; then
    kill "$(cat "$STATE_DIR/server.pid")" 2>/dev/null || true
    rm -f "$STATE_DIR/server.pid"
  fi
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  *) echo "usage: $0 start|stop" >&2; exit 2 ;;
esac
