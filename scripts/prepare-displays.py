"""Create browser assets from an unmodified board photo and two HEVC clips (PyAV 15)."""
from fractions import Fraction
from pathlib import Path
from shutil import copyfile
import argparse
import av

args = argparse.ArgumentParser()
args.add_argument("photo", type=Path)
args.add_argument("demo", type=Path)
args.add_argument("showcase", type=Path)
files = args.parse_args()
out = Path("web/walk/assets")
out.mkdir(parents=True, exist_ok=True)
copyfile(files.photo, out / "board-hd.jpg")

# Keep full frames. The scene maps the individual bays with their own UV corners.
with av.open(str(files.showcase)) as src:
    jpeg = av.CodecContext.create("mjpeg", "w")
    jpeg.width, jpeg.height = 1280, 720
    jpeg.pix_fmt = "yuvj420p"
    jpeg.options = {"qmin":"2", "qmax":"2"}
    for i, frame in enumerate(src.decode(video=0)):
        if i in (0, 245):
            name = "display-right" if not i else "display-main"
            (out / (name + ".jpg")).write_bytes(bytes(jpeg.encode(frame)[0]))
        if i == 245:
            break

with av.open(str(files.demo)) as src, av.open(str(out / "meter-walk.mp4"), "w", options={"movflags":"+faststart"}) as dst:
    video = src.streams.video[0]
    video.thread_type = "AUTO"
    stream = dst.add_stream("libx264", rate=30)
    stream.width, stream.height = video.width, video.height
    stream.pix_fmt = "yuv420p"
    stream.options = {"preset":"veryfast", "crf":"19"}
    for i, frame in enumerate(src.decode(video=0)):
        frame.pts = i
        frame.time_base = Fraction(1, 30)
        dst.mux(stream.encode(frame))
    dst.mux(stream.encode())
