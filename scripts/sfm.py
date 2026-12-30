"""CPU feasibility pass. Keep independent COLMAP models in separate frames."""
from collections import Counter
from pathlib import Path
import csv
import json
import sqlite3
import sys
import tempfile

import cv2 as cv
import numpy as np
import pycolmap as pc

cv.setNumThreads(4)
root = Path(sys.argv[1])
images = root / "images"
database = str(root / "colmap.db")
cpu = pc.Device.cpu
if not (root / "features.ok").exists():
    opt = pc.SiftExtractionOptions(num_threads=8, first_octave=0, max_num_features=3000)
    pc.extract_features(database, str(images), camera_mode=pc.CameraMode.PER_FOLDER,
                        sift_options=opt, device=cpu)
    (root / "features.ok").touch()
if not (root / "sequence.ok").exists():
    pc.match_sequential(database, sift_options=pc.SiftMatchingOptions(num_threads=8),
                        matching_options=pc.SequentialMatchingOptions(overlap=6, quadratic_overlap=False),
                        device=cpu)
    (root / "sequence.ok").touch()

# Add time-sampled cross-clip candidates. Keep descriptor matches separate from geometric inliers.
db = pc.Database(database)
names = {im.image_id: im.name for im in db.read_all_images()}
groups = [[i for i in sorted(names, key=names.get) if names[i].startswith(d.name + "/")]
          for d in sorted(images.iterdir()) if d.is_dir()]
pairs = root / "pairs.txt"
if not (root / "cross.ok").exists():
    matcher = cv.BFMatcher(cv.NORM_L2)
    cache = {}
    def descriptors(i):
        if i not in cache:
            desc = db.read_descriptors(i)
            cache[i] = np.asarray(desc, dtype=np.float32)[:800]
        return cache[i]

    with pairs.open("w") as f:
        for n, group in enumerate(groups):
            for other in groups[n+1:]:
                for a in group[::3]:
                    for b in other[::2]:
                        if db.exists_inlier_matches(a, b):
                            continue
                        if not db.exists_matches(a, b):
                            x, y = descriptors(a), descriptors(b)
                            if min(len(x), len(y)) < 2:
                                continue
                            matches = sorted((m for m, s in matcher.knnMatch(x, y, k=2)
                                              if m.distance < .74*s.distance), key=lambda m:m.distance)
                            unique = {m.trainIdx: m.queryIdx for m in reversed(matches)}
                            if len(unique) < 20:
                                continue
                            db.write_matches(a, b, np.array([(v,k) for k,v in unique.items()], np.uint32))
                        print(names[a], names[b], file=f)
    db.close()
    if pairs.stat().st_size:
        pc.verify_matches(database, str(pairs))
    (root / "cross.ok").touch()
else:
    db.close()
with sqlite3.connect(database) as con:
    edges = []
    for pair, count, config in con.execute("SELECT pair_id,rows,config FROM two_view_geometries WHERE rows>=15 ORDER BY rows DESC"):
        a,b = divmod(pair, 2147483647)
        if names[a].split("/")[0] != names[b].split("/")[0]:
            edges.append([names[a], names[b], count, config])
with (root / "cross.csv").open("w", newline="") as f:
    csv.writer(f).writerows([["a", "b", "inliers", "configuration"], *edges])
print("Cross-clip edges:", len(edges), edges[:5], flush=True)
if (root / "sfm.json").exists():
    folder = root / json.loads((root / "sfm.json").read_text())["folder"]
else:
    folder = Path(tempfile.mkdtemp(prefix="sparse.", dir=root))
    options = pc.IncrementalPipelineOptions(num_threads=8, min_model_size=5)
    options.snapshot_path = str(folder / "snapshots")
    options.snapshot_frames_freq = 30
    (folder / "snapshots").mkdir()
    pc.incremental_mapping(database, str(images), str(folder), options=options)
# The mapper may sort models on disk differently from the in-memory map.
models = {int(d.name): pc.Reconstruction(str(d)) for d in sorted(folder.iterdir())
          if d.is_dir() and d.name.isdigit()}
report = dict(inputs=len(names), cross_edges=len(edges), folder=folder.name, models=[])
registered = set()
poses = []
for k, model in models.items():
    model.export_PLY(str(folder / f"{k}.ply"))
    photos = [model.image(i) for i in model.reg_image_ids()]
    registered.update(im.name for im in photos)
    for im in photos:
        poses.append([k, im.name, *im.projection_center()])
    rotations = np.array([im.cam_from_world().rotation.matrix() for im in photos])
    report["models"].append(dict(id=k, images=len(photos), points=model.num_points3D(),
        up=(-rotations[:,1].mean(axis=0)).tolist(), forward=rotations[:,2].mean(axis=0).tolist(),
        by_clip=Counter(im.name.split("/")[0] for im in photos),
        mean_track=model.compute_mean_track_length(), error_px=model.compute_mean_reprojection_error()))
report["unique_registered"] = len(registered)
print(json.dumps(report), flush=True)
with (root / "poses.csv").open("w", newline="") as f:
    csv.writer(f).writerows([["model", "image", "x", "y", "z"], *sorted(poses)])
(root / "sfm.tmp").write_text(json.dumps(report, indent=2))
(root / "sfm.tmp").replace(root / "sfm.json")
