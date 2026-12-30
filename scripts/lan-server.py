"""Serve the compiled showroom on the selected private IPv4 interface only."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.client import HTTPConnection, HTTPException
from ipaddress import IPv4Interface, IPv4Address
from pathlib import Path
import argparse
import re
import math
import os
from urllib.parse import parse_qs

ROOT = Path(__file__).resolve().parent / "public"
TYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png",
    ".webp": "image/webp", ".mp4": "video/mp4", ".txt": "text/plain",
}


class Showroom(BaseHTTPRequestHandler):
    timeout = 15
    protocol_version = "HTTP/1.1"

    def handle(self):
        try:
            super().handle()
        except ConnectionError:
            pass  # A viewer closed a keep-alive connection.

    def log_request(self, code="-", size="-"):
        if not self.path.startswith(("/api/camera/frame", "/api/lab/readings")):
            super().log_request(code, size)

    def lab_readings(self):
        # Only relay the filtered showroom endpoint via a local, private tunnel.
        # No lab credentials or general API forwarding on the LAN server.
        if (self.command != "GET" or self.path != "/api/lab/readings"
                or self.headers.get("X-Showroom") != "readings"
                or self.headers.get("Sec-Fetch-Site") not in (None, "same-origin")
                or self.headers.get("Origin") not in (None, "http://" + self.server.site)):
            return self.send_error(403)
        conn = HTTPConnection("127.0.0.1", self.server.lab_port, timeout=5)
        payload = b""
        try:
            conn.request("GET", "/api/lab/readings", headers={
                "Host": "127.0.0.1:4176", "X-Showroom": "readings", "Sec-Fetch-Site": "same-origin"
            })
            response = conn.getresponse()
            if response.status == 200 and response.headers.get_content_type() == "application/json":
                body = response.read(16385)
                if len(body) <= 16384:
                    payload = body
        except (OSError, HTTPException):
            pass
        finally:
            conn.close()
        self.send_response(200 if payload else 503)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def camera_frame(self):
        site = self.headers.get("Sec-Fetch-Site")
        if (self.command != "GET" or self.headers.get("X-Showroom") != "camera"
                or site not in (None, "same-origin")
                or self.headers.get("Origin") not in (None, "http://" + self.server.site)):
            return self.send_error(403)
        try:
            params = parse_qs(self.path.partition("?")[2], max_num_fields=2)
            after = float(params.get("after", ["0"])[0])
            if not math.isfinite(after) or after < 0 or params.get("camera_id") != ["cam_main"]:
                raise ValueError()
        except ValueError:
            return self.send_error(400)
        frame = self.server.camera.frame(after)
        self.send_response(200 if frame else 503)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Length", str(len(frame[0])) if frame else "0")
        if frame:
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("X-Captured-At", str(frame[1]))
        else:
            self.send_header("Retry-After", "3")
        self.end_headers()
        if frame:
            self.wfile.write(frame[0])

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if IPv4Address(self.client_address[0]) not in self.server.lan:
            return self.send_error(403)
        if self.headers.get("Host") != self.server.site:
            return self.send_error(403)
        url = self.path.partition("?")[0]
        if url == "/api/lab/readings" and self.server.lab_port:
            return self.lab_readings()
        if url == "/api/camera/frame" and self.server.camera:
            return self.camera_frame()
        name = "index.html" if url == "/" else url[1:]
        if not re.fullmatch(r"(?:assets/)?[a-zA-Z0-9_.-]+", name):
            return self.send_error(404)
        path = (ROOT / name).resolve()
        if ROOT not in path.parents or path.suffix not in TYPES or not path.is_file():
            return self.send_error(404)
        with path.open("rb") as file:
            # Keep the file at byte zero for the Windows sendfile fallback.
            size = os.fstat(file.fileno()).st_size
            start, end = 0, size - 1
            requested = self.headers.get("Range")
            if requested:
                match = re.fullmatch(r"bytes=(\d{0,18})-(\d{0,18})", requested)
                if match:
                    first, last = match.groups()
                    start = int(first) if first else max(0, size - int(last or 0))
                    if first and last:
                        end = min(end, int(last))
                if not match or start > end:
                    self.send_response(416)
                    self.send_header("Content-Length", "0")
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.end_headers()
                    return
            self.send_response(206 if requested else 200)
            if requested:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.send_header("Content-Type", TYPES[path.suffix])
            self.send_header("Content-Length", str(end - start + 1))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
            self.end_headers()
            if self.command == "HEAD":
                return
            try:
                self.connection.sendfile(file, offset=start, count=end - start + 1)
            except (ConnectionError, TimeoutError):
                pass  # Browser stopped playback or sought to another position.


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--interface", type=IPv4Interface, default="192.168.1.253/24")
    parser.add_argument("--port", type=int, default=4176)
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--lab-port", type=int, help="Loopback port of the filtered showroom service")
    args = parser.parse_args()
    if not args.interface.network.is_private or args.interface.ip.is_unspecified:
        parser.error("Select a private LAN interface")
    if args.lab_port is not None and (not 1 <= args.lab_port <= 65535 or
                                     (args.interface.ip.is_loopback and args.lab_port == args.port)):
        parser.error("Select a distinct local showroom port")
    with ThreadingHTTPServer((str(args.interface.ip), args.port), Showroom) as httpd:
        httpd.lab_port = args.lab_port
        httpd.camera = None
        if args.live:
            from lan_camera import Camera
            httpd.camera = Camera()
        httpd.lan = args.interface.network
        httpd.site = f"{args.interface.ip}:{args.port}"
        print(f"http://{httpd.site}/", flush=True)
        httpd.serve_forever()
