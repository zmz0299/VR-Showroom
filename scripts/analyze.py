"""Decode all frames using FFmpeg libraries. Run from the remote project root."""
from collections import Counter, defaultdict
from pathlib import Path
import csv
import hashlib
import json
import sys

import av
import cv2 as cv
import numpy as np

cv.setNumThreads(2)
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)


def digest(src):
    with src.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def analyze(src, label):
    dest = out / "images" / label
    dest.mkdir(parents=True, exist_ok=False)
    rows, bins = [], defaultdict(list)
    with av.open(str(src)) as video:
        stream = video.streams.video[0]
        stream.thread_type = "AUTO"
        info = dict(source=src.name, sha256=digest(src),
                    codec=stream.codec_context.name, width=stream.width, height=stream.height,
                    fps=float(stream.average_rate), duration=stream.duration * float(stream.time_base),
                    container_seconds=video.duration / av.time_base, declared=stream.frames,
                    bitrate=stream.bit_rate)
        for i, frame in enumerate(video.decode(stream)):
            t = float(frame.time)
            gray = frame.to_ndarray(format="gray")
            small = cv.resize(gray, (stream.width // 2, stream.height // 2), interpolation=cv.INTER_AREA)
            sharp = cv.Laplacian(small, cv.CV_32F).var()
            mean, dark, bright = small.mean(), (small <= 5).mean(), (small >= 250).mean()
            reason = "exposure" if mean < 25 or mean > 230 or dark + bright > .45 else ""
            rows.append(dict(index=i, seconds=round(t, 5), focus=round(float(sharp), 2),
                             mean=round(float(mean), 2), dark=round(float(dark), 4),
                             bright=round(float(bright), 4), status=reason))
            bins[int(t * 2)].append(i)
    if not rows or (info['declared'] and len(rows) != info["declared"]):
        raise ValueError("incomplete decode")
    for key in ["focus", "mean", "bright", "dark"]:
        info[key] = np.percentile([r[key] for r in rows], [5, 50, 95]).tolist()
    threshold = max(10, info["focus"][1] * .23)
    info["min_focus"] = threshold
    selected = set()
    for group in bins.values():
        eligible = []
        for i in group:
            r = rows[i]
            if not r["status"]:
                if r["focus"] < threshold:
                    r["status"] = "soft"
                else:
                    eligible.append(i)
                    r["status"] = "lower_rank"
        if eligible:
            selected.add(max(eligible, key=lambda i: rows[i]["focus"]))
    previous = []
    thumbs = []
    with av.open(str(src)) as video:
        video.streams.video[0].thread_type = "AUTO"
        for i, frame in enumerate(video.decode(video=0)):
            if i not in selected:
                continue
            bgr = frame.to_ndarray(format="bgr24")
            thumb = cv.resize(bgr, (162, 288), interpolation=cv.INTER_AREA)
            tiny = cv.cvtColor(cv.resize(thumb, (90, 160)), cv.COLOR_BGR2GRAY)
            if any(cv.norm(tiny, old, cv.NORM_L1) / tiny.size < 4.5 for old in previous):
                rows[i]["status"] = "duplicate"
                continue
            previous.append(tiny)
            name = f"{i:06d}.jpg"
            if not cv.imwrite(str(dest / name), bgr, [cv.IMWRITE_JPEG_QUALITY, 96]):
                raise IOError(name)
            rows[i]["status"] = "keep"
            cv.rectangle(thumb, (0, 0), (161, 19), (0, 0, 0), -1)
            cv.putText(thumb, f"{label} {i}  {rows[i]['seconds']:.1f}s", (3, 14),
                       cv.FONT_HERSHEY_SIMPLEX, .41, (255, 255, 255), 1, cv.LINE_AA)
            thumbs.append(thumb)
    info["counts"] = Counter(r["status"] for r in rows)
    info["decoded"] = len(rows)
    with (out / (label + ".csv")).open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)
    if thumbs:
        n = min(30, len(thumbs))
        sheet = np.zeros((((n+5)//6)*288, 972, 3), np.uint8)
        for j, k in enumerate(np.linspace(0, len(thumbs)-1, n, dtype=int)):
            y, x = j//6 * 288, j%6 * 162
            sheet[y:y+288, x:x+162] = thumbs[k]
        cv.imwrite(str(out / (label + ".jpg")), sheet)
    print(json.dumps(info), flush=True)
    return info


clips = list(map(Path, sys.argv[2:])) or sorted(Path("materials").glob("*.mp4"))
if not clips:
    raise ValueError("No mp4 inputs")
results = {f"v{i}": analyze(p, f"v{i}") for i, p in enumerate(clips, 1)}
(out / "analysis.json").write_text(json.dumps(results, indent=2))
