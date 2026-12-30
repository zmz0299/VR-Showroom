import hashlib, io, json, pathlib, urllib.request, zipfile
root = pathlib.Path('.')
def fetch(url):
    with urllib.request.urlopen(url, timeout=90) as response:
        return response.read()
info = json.loads(fetch('https://pypi.org/pypi/uv/0.8.22/json'))
wheel = next(f for f in info['urls'] if 'manylinux' in f['filename'] and 'x86_64' in f['filename'])
data = fetch(wheel['url'])
if hashlib.sha256(data).hexdigest() != wheel['digests']['sha256']:
    raise RuntimeError('uv checksum mismatch')
with zipfile.ZipFile(io.BytesIO(data)) as z:
    uv = root / 'uv'
    uv.write_bytes(z.read(next(n for n in z.namelist() if n.endswith('/bin/uv') or n.endswith('/scripts/uv'))))
    uv.chmod(0o700)
