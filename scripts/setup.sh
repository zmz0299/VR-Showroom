set -eu
umask 077
export UV_CACHE_DIR="$PWD/.cache" UV_PYTHON_INSTALL_DIR="$PWD/.python"
[ -x ./uv ] || python3 scripts/bootstrap.py
./uv --version
[ -x .venv/bin/python ] || ./uv venv --python 3.11 .venv
./uv pip install -r requirements.txt
.venv/bin/python -c "import av, cv2, numpy, pycolmap; print(av.library_versions, cv2.__version__, numpy.__version__, pycolmap.__version__, pycolmap.has_cuda)"
