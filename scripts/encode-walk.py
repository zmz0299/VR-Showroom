"""Create a silent browser copy of the wide showroom walkthrough. Requires PyAV 15."""
from pathlib import Path
import av
from fractions import Fraction

source = Path("照片与视频文件/视频/2b98c1b9a5e86d2b09a4632912d60959.mp4")
out = Path("web/walk/assets")
out.mkdir(parents=True, exist_ok=True)
cache = Path(".cache")
cache.mkdir(exist_ok=True)
with av.open(str(source)) as src:
    jpeg = av.CodecContext.create("mjpeg", "w")
    jpeg.width, jpeg.height = 1280, 720
    jpeg.pix_fmt = "yuvj420p"
    jpeg.options = {"qmin":"2","qmax":"2"}
    for second in [0, 33.4, 44, 52, 56, 60, 69]:
        src.seek(int(second * 1000000))
        frame = next(f for f in src.decode(video=0) if f.time >= second)
        (cache / f"a{second}.jpg").write_bytes(bytes(jpeg.encode(frame)[0]))

with av.open(str(source)) as src, av.open(str(out / "showroom.mp4"), "w", options={"movflags": "+faststart"}) as dest:
    video = src.streams.video[0]
    video.thread_type = "AUTO"
    stream = dest.add_stream("libx264", rate=30)
    stream.width, stream.height = video.width, video.height
    stream.pix_fmt = "yuv420p"
    stream.options = {"preset":"veryfast", "crf":"22"}
    for i, frame in enumerate(src.decode(video=0)):
        frame.pts = i
        frame.time_base = Fraction(1, 30)
        dest.mux(stream.encode(frame))
    dest.mux(stream.encode())
