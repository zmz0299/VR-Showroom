"""Read-only loopback preview. Reach via an SSH tunnel, no LAN exposure."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse
import shutil

ap = argparse.ArgumentParser()
ap.add_argument("run", type=Path)
ap.add_argument("--port", type=int, default=4174)
args = ap.parse_args()
root = Path(__file__).resolve().parent.parent
assets = root / "web"
scene = args.run / 'gs0'
files = {'/': assets / 'tour.html', '/tour.js': assets / 'tour.js',
         '/splats.js': assets / 'splats.js', '/three.module.js': assets / 'three.module.js',
         '/three.core.js': assets / 'three.core.js', '/scene.splat': scene / 'scene.splat',
         '/cameras.json': scene / 'cameras.json'}
mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript', '.json':'application/json'}
class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        target = files.get(self.path.split('?')[0])
        if not target or not target.is_file():
            self.send_error(404)
            return
        with target.open('rb') as f:
            self.send_response(200)
            self.send_header('Content-Type', mime.get(target.suffix, 'application/octet-stream'))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(target.stat().st_size))
            self.end_headers()
            shutil.copyfileobj(f,self.wfile)

ThreadingHTTPServer(('127.0.0.1',args.port),Page).serve_forever()
