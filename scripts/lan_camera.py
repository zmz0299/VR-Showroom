"""One on-demand, silent RTSP decoder shared by LAN viewers."""
import threading
import time
from fractions import Fraction
from pathlib import Path

import av

av.logging.set_level(av.logging.PANIC)
SOURCE = Path(__file__).with_name("camera.url")


class Camera:
    def __init__(self):
        self.condition = threading.Condition()
        self.running = False
        self.requested = self.updated = self.stamp = 0
        self.jpeg = None

    def frame(self, after):
        with self.condition:
            self.requested = time.monotonic()
            if not self.running:
                self.running = True
                threading.Thread(target=self.decode, daemon=True).start()
            deadline = self.requested + 8
            while self.running:
                now = time.monotonic()
                if self.jpeg and self.stamp > after and now - self.updated < 3:
                    return self.jpeg, self.stamp
                if now >= deadline:
                    break
                self.condition.wait(deadline - now)
            return None

    def decode(self):
        try:
            url = SOURCE.read_text(encoding="utf-8").strip()
            if not url.startswith("rtsp://"):
                return
            with av.open(url, options={"rtsp_transport": "tcp"}, timeout=(6, 5)) as stream:
                encoder = av.CodecContext.create("mjpeg", "w")
                encoder.width = 1280
                video = stream.streams.video[0]
                encoder.height = 2 * round(640 * video.height / video.width)
                encoder.pix_fmt = "yuvj420p"
                encoder.time_base = Fraction(1, 25)
                encoder.options = {"qmin": "5", "qmax": "8"}
                for i, frame in enumerate(stream.decode(video=0)):
                    if time.monotonic() - self.requested > 15:
                        break
                    scaled = frame.reformat(width=encoder.width, height=encoder.height, format=encoder.pix_fmt)
                    scaled.pts = i
                    scaled.time_base = encoder.time_base
                    for packet in encoder.encode(scaled):
                        with self.condition:
                            self.jpeg = bytes(packet)
                            self.updated, self.stamp = time.monotonic(), time.time()
                            self.condition.notify_all()
        except Exception as exc:
            # Decoder messages can contain the private input URL.
            print("Camera unavailable:", type(exc).__name__, flush=True)
        finally:
            with self.condition:
                self.running = False
                self.jpeg = None
                self.condition.notify_all()
