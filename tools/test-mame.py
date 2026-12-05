"""Execute the unmodified release EXE and Estex DSS on a private FAT disk.

Only the socket transport is a deterministic L1 fixture. The DOS loader,
paging, user keyboard, FAT directory enumeration, data and rename are real.
"""
import gzip
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

root = Path.cwd()
build = root / "build"
resources = Path(os.environ.get("MAME_DIR", "../../mame_images/mame_release_v306_25.05.2025")).resolve()
mame = Path(os.environ.get("MAME", "../../mame-holub/sprinter")).resolve()
boot = Path(os.environ.get("DSS_IMAGE", resources / "IMG/sp_hdd_sys.chd")).resolve()
fixture = root / "tools/mame"
payload = bytes(range(256)) * 5
name = "/api/file?path=%2FTEST.BIN"
renamed = "/api/file?path=%2FREADY.BIN"
remove = "/api/file?path=%2FREMOVE.BIN"
cases = [("PUT", name, payload), ("GET", "/api/list?path=%2F", b""), ("GET", name, b""),
         ("HEAD", name, b""), ("PUT", name, b"xyz"),
         ("PATCH", name + "&name=READY.BIN", b""), ("GET", name, b""),
         ("GET", renamed, b""), ("PUT", remove, b"data"), ("DELETE", remove, b""),
         ("GET", remove, b""), ("GET", "/", b""), ("GET", "/?final", b"")]
with tempfile.TemporaryDirectory(dir=build, prefix="dss-") as directory:
    work = Path(directory)
    def run(*args, **kwargs):
        return subprocess.run(list(map(str, args)), cwd=work, check=True, **kwargs)
    img = work / "test.img"
    shutil.copyfile(build / "websrv.img", img)
    shutil.copyfile(boot, work / "system.chd")
    requests = []
    for method, route, body in cases:
        head = f"{method} {route} HTTP/1.1\r\nHost: 127.0.0.1:18082\r\n"
        if method in {"PUT", "PATCH", "DELETE"}:
            head += f"X-Sprinter-Request: 1\r\nContent-Length: {len(body)}\r\n"
        if route == "/":
            head += "Accept-Encoding: gzip\r\n"
        packet = (head + "\r\n").encode() + body
        requests.append(f"    dw {len(packet)}")
        for pos in range(0, len(packet), 24):
            requests.append("    db " + ",".join(map(str, packet[pos:pos + 24])))
    (work / "requests.inc").write_text("\n".join(requests) + "\n    dw 0\n")
    run("sjasmplus", "--nologo", "--raw=PROFILE.EXE", fixture / "profile.asm")
    run(os.environ.get("MKDLL_PYTHON", shutil.which("python3.11") or "python3"), "-m", "sprinter_mkdll.cli", "build",
        fixture / "fixture.asm", "--format", "l1", "--target", "1.3", "--assembler", "sjasmplus",
        "-I", work, "--name", "OFFLINE", "--version", "1.0", "--no-compress", "-o", "OFFLINE.DLL",
        env=dict(os.environ, PYTHONPATH=str((root / "../libman/src").resolve())))
    run("mcopy", "-i", img, "PROFILE.EXE", "::")
    run("mcopy", "-o", "-i", img, "OFFLINE.DLL", "::/UNETESP.DLL")
    run("mmd", "-i", img, "::/PUB")
    run(mame, "sprinter", "-bios", "v3.06", "-rompath", resources / "roms", "-hard1", "system.chd",
        "-beta:wd179x:1", "35hd", "-flop2", img, "-video", "none", "-sound", "none", "-nothrottle",
        "-autoboot_script", fixture / "boot.lua", "-seconds_to_run", "230",
        env=dict(os.environ, SDL_VIDEODRIVER="dummy"), timeout=180)
    capture = run("mtype", "-i", img, "::/REPLIES.BIN", capture_output=True).stdout
    expected = [201, 200, 200, 200, 409, 204, 404, 200, 201, 204, 404, 200, 404]
    for (method, route, _), status in zip(cases, expected):
        head, capture = capture.split(b"\r\n\r\n", 1)
        assert int(head.split()[1]) == status, head
        size = 0 if status == 204 else int(re.search(br"Content-Length: (\d+)", head)[1])
        count = 0 if method == "HEAD" else size
        body, capture = capture[:count], capture[count:]
        assert len(body) == count
        if method == "GET" and status == 200 and route in (name, renamed):
            assert body == payload
        elif route.startswith("/api/list"):
            item, = json.loads(body)["entries"]
            assert (item["name"], item["size"]) == ("TEST.BIN", len(payload))
        elif route == "/":
            asset = re.search(r'uiname: db "(.*?)"', (build / "ui.inc").read_text())[1]
            assert gzip.decompress(body) == (build / asset).read_bytes()
    assert not capture
    assert run("mtype", "-i", img, "::/PUB/READY.BIN", capture_output=True).stdout == payload
    entries = run("mdir", "-b", "-i", img, "::/PUB", capture_output=True).stdout.splitlines()
    assert entries == [b"::/PUB/READY.BIN"], entries
    print("MAME / Estex DSS: 13 HTTP responses and the actual FAT rename/delete verified.")
