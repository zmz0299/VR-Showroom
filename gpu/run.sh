#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
export CUDA_HOME=/usr/local/cuda-12.1
export LD_LIBRARY_PATH="$CUDA_HOME/lib64${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export PATH="$PWD/.venv/bin:$CUDA_HOME/bin:$PATH"
export TORCH_EXTENSIONS_DIR="$PWD/cache/torch-ext" TORCH_CUDA_ARCH_LIST=8.0 MAX_JOBS=5
export OMP_NUM_THREADS=4 OPENBLAS_NUM_THREADS=2 PYTHONNOUSERSITE=1 CUDA_VISIBLE_DEVICES=0
export CUDA_CACHE_PATH="$PWD/cache/cuda"
mkdir -p logs
exec 8>logs/train.lock
flock -n 8 || exit 2
test "$(nvidia-smi --id=0 --query-gpu=memory.free --format=csv,noheader,nounits)" -gt 3900 || { echo 'Insufficient GPU headroom'; exit 3; }
echo $$ >logs/train.pid
date -Is
exec python -u gpu/train.py "$@"
