#!/bin/bash
# Serve only the standalone listening room; leave the existing Cover demo alone.
set -eu
cd "$(dirname "$0")/listening-room"
exec python3 - "$@" <<'PY'
import errno, http.server, os, sys, urllib.request, webbrowser
port = int(os.environ.get('RETONE_LISTEN_PORT', 8767))
url = f'http://127.0.0.1:{port}/'
launch = '--no-open' not in sys.argv
class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js':'text/javascript', '.mp3':'audio/mpeg'}
    def list_directory(self, path):
        self.send_error(404)
try:
    server = http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler)
except OSError as exc:
    if exc.errno != errno.EADDRINUSE: raise
    try:
        with urllib.request.urlopen(url, timeout=2) as r:
            existing = 'ReTone · 个人听感' in r.read(8192).decode('utf-8')
    except Exception:
        existing = False
    if not existing: sys.exit(f'端口 {port} 已占用。请换用 RETONE_LISTEN_PORT。')
    if launch: webbrowser.open(url)
    print('已有个人听感试听页：', url); sys.exit(0)
print('个人听感试听页：', url, '（按 Ctrl+C 停止）', flush=True)
if launch: webbrowser.open(url)
try: server.serve_forever()
except KeyboardInterrupt: pass
finally: server.server_close()
PY
