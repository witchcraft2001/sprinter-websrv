"""Compile names and validators of immutable, separately stored UI files."""
import gzip
import hashlib
import sys
from pathlib import Path

build = Path("build")
build.mkdir(exist_ok=True)
def write_changed(path, data):
    if not path.exists() or path.read_bytes() != data:
        path.write_bytes(data)

source = Path(sys.argv[1])
html = source.read_bytes() if source.is_file() else b'<title>Sprinter</title><a href="/api/list?path=%2F">Sprinter files</a>'
labels = []
for prefix, ext, data in [("ui", "HTM", html), ("gz", "GZ", gzip.compress(html, compresslevel=9, mtime=0))]:
    digest = hashlib.sha256(data).hexdigest()
    name = digest[:8].upper() + "." + ext
    write_changed(build / name, data)
    encoding = '"Content-Encoding: gzip",13,10,' if prefix == "gz" else ''
    labels += [f'{prefix}name: db "{name}",0',
               f'{prefix}tag: db 34,"{digest}",34,0',
               f'{prefix}headers: db {encoding}"Vary: Accept-Encoding",13,10,'
               f'"Cache-Control: no-cache",13,10,"ETag: ",34',
               f'    db "{digest}",34,13,10,0']
write_changed(build / "ui.inc", ("\n".join(labels) + "\n").encode())
