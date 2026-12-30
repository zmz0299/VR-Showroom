#!/bin/bash
set -eu
umask 077
cd "$(dirname "$0")/.."
mkdir -p logs
exec 7>logs/queue.lock
flock -n 7 || exit 2
export CUDA_MODULE_LOADING=LAZY
for cycle in {1..120}; do
    available=$(nvidia-smi --id=0 --query-gpu=memory.free --format=csv,noheader,nounits)
    echo "$(date -Is) $available MiB available"
    if [ "$available" -gt 3900 ]; then
        status=0
        bash gpu/run.sh "$@" || status=$?
        case "$status" in
          0) exit 0 ;;
          3|75) echo "waiting for headroom" ;;
          *) exit "$status" ;;
        esac
    fi
    sleep 8
done
exit 75
