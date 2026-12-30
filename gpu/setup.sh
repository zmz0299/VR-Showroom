#!/bin/bash
# GPU worker profile for the A800 host. Reuse the existing read-only torch installation.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
test -x /usr/local/cuda-12.1/bin/nvcc
host=$(python3 -c 'import torch,pathlib;assert torch.__version__=="2.0.1+cu117"; print(pathlib.Path(torch.__file__).resolve().parents[1])')
test -x .venv/bin/python || python3 -m venv .venv
export PIP_CACHE_DIR="$PWD/cache"
mkdir -p logs
.venv/bin/python -m pip install --only-binary=:all: numpy==1.26.4 pillow==10.4.0 ninja==1.11.1.1 jaxtyping==0.2.36 rich==13.9.4 packaging==24.2 pycolmap==0.6.1 scipy==1.13.1 opencv-python-headless==4.11.0.86
.venv/bin/python -m pip install --no-deps gsplat==1.4.0
site=$(.venv/bin/python -c 'import site;print(site.getsitepackages()[0])')
echo "$host" > "$site/host-torch.pth"
.venv/bin/python -c 'import gsplat,pycolmap,torch; print(gsplat.__version__, pycolmap.__version__,torch.__version__)'
