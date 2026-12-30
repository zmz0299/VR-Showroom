#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
export OMP_NUM_THREADS=6 OPENBLAS_NUM_THREADS=1
stage=${1:-analysis}
case "$stage" in analysis|sfm) ;; *) echo "Use analysis or sfm" >&2; exit 2 ;; esac
sources=(materials/*.mp4)
if [ -f inputs.sha256 ]; then
  sha256sum -c inputs.sha256
  mapfile -t sources < <(cut -c67- inputs.sha256)
fi
test -f "${sources[0]}"
id=$(sha256sum "${sources[@]}" scripts/analyze.py requirements.txt | sha256sum | cut -c1-16)
run="runs/$id"
mkdir -p "$run"
exec 9>"$run/lock"
flock -n 9 || { echo "Already running $run"; exit 1; }
echo "$run"
echo "$$" > "$run/pid"
printf '%s\n' "$run" > runs/latest
exec >>"$run/pipeline.log" 2>&1
trap 'echo "failed $stage at line $LINENO" > "$run/state"' ERR
date -Is
echo "running $stage" > "$run/state"
if ! test -s "$run/analysis.json"; then
  tmp=$(mktemp -d "$run/decode.XXXXXX")
  .venv/bin/python -u scripts/analyze.py "$tmp" "${sources[@]}"
  shopt -s nullglob
  mv -T "$tmp"/images "$run/images"
  mv "$tmp"/*.csv "$tmp"/*.jpg "$run/"
  mv "$tmp"/analysis.json "$run/"
  rmdir "$tmp"
fi
if [ "$stage" = sfm ]; then
  .venv/bin/python -u scripts/sfm.py "$run"
fi
echo "completed $stage" > "$run/state"
date -Is
