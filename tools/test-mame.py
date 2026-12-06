"""Execute the unmodified release EXE and Estex DSS on a private FAT disk.

Only the socket transport is a deterministic L1 fixture. The DOS loader,
paging, user keyboard, FAT directory enumeration, data and rename are real.
"""
import gzip
import json
import os
import re
import shutil
import struct
import subprocess
import sys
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
folder = "/api/dir?path=%2FBOX"
inner = folder + "%2FINNER"
stored = "/api/file?path=%2FBOX%2FINNER%2FKEEP.BIN"
replaced = "/api/file?path=%2FREPLACE.BIN"
new_payload = b"shorter\x00\xff"
many = "/api/list?path=%2FMANY"
# NET2/NET3 are in the first 32 entries, NET1/NET4 on the next page.
folder_names = ["NET2", "NET3", *(f"F{i:02}" for i in range(36)), "NET1", "NET4"]
cases = [("PUT", name, payload), ("GET", "/api/list?path=%2F", b""), ("GET", name, b""),
         ("HEAD", name, b""), ("PUT", name, b"xyz"),
         ("PATCH", name + "&name=READY.BIN", b""), ("GET", name, b""),
         ("GET", renamed, b""), ("PUT", remove, b"data"), ("DELETE", remove, b""),
         ("GET", remove, b""), ("POST", folder, b""), ("POST", inner, b""),
         ("PUT", stored, payload), ("DELETE", inner, b""), ("GET", stored, b""),
         ("DELETE", stored, b""), ("DELETE", inner, b""), ("DELETE", folder, b""),
         ("POST", folder + "&extra=", b""), ("POST", "/api/dir?path=%2FREADY.BIN", b""),
         ("PUT", replaced, payload), ("PUT", replaced, new_payload), ("GET", replaced, b""),
         ("GET", many, b""), ("GET", many + "&cursor=1", b""),
         ("GET", "/", b""), ("GET", "/?final", b"")]
drives_mode = "--drives" in sys.argv[1:]
drive_list = "/api/list?path=%2F"
drive_file = "/api/file?path=%2FC%3A%2FWSDRVTST.BIN"
second_file = drive_file.replace("%2FC%3A", "%2FD%3A")
if drives_mode:
    cases = [("GET", drive_list, b"")]
    cases += [("GET", drive_list + drive + "%3A", b"") for drive in "ABCDEF"]
    cases += [("PUT", drive_file, payload), ("GET", drive_file, b""), ("DELETE", drive_file, b"")]
    cases += [("GET", second_file, b"")]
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
        if method in {"PUT", "PATCH", "DELETE", "POST"}:
            head += f"X-Sprinter-Request: 1\r\nContent-Length: {len(body)}\r\n"
        if route == replaced and body == new_payload:
            head += "X-Sprinter-Overwrite: 1\r\n"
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
    run("mmd", "-i", img, "::/PUB", "::/PUB/MANY")
    run("mmd", "-i", img, *["::/PUB/MANY/" + folder for folder in folder_names])
    script = fixture / "boot.lua"
    disks = []
    if drives_mode:
        script_copy = work / "boot.lua"
        script_copy.write_text(script.read_text().replace(r" -root b:\pub", "", 1))
        script = script_copy
        # A writable IDE slave with one FAT16 partition, on a private image.
        raw = work / "second.hd"
        sectors = 64 * 16 * 32
        start = 32
        mbr = bytearray(512)
        mbr[446:462] = struct.pack("<BBBBBBBBII", 0, 1, 1, 0, 6, 15, 32, 63, start, sectors - start)
        mbr[510:] = b"\x55\xaa"
        with raw.open("wb") as disk:
            disk.write(mbr)
            disk.truncate(sectors * 512)
        partition = f"{raw}@@{start * 512}"
        run("mformat", "-i", partition, "-T", sectors - start, "-h", 16, "-s", 32, "-H", start, "-c", 2, "::")
        (work / "WSDRVTST.BIN").write_bytes(b"on the second disk")
        run("mcopy", "-i", partition, "WSDRVTST.BIN", "::")
        run("chdman", "createhd", "-i", raw, "-o", "second.chd", "-chs", "64,16,32", "-c", "none")
        disks = ["-hard2", "second.chd"]
    run(mame, "sprinter", "-bios", "v3.06", "-rompath", resources / "roms", "-hard1", "system.chd",
        *disks,
        "-beta:wd179x:1", "35hd", "-flop2", img, "-video", "none", "-sound", "none", "-nothrottle",
        "-autoboot_script", script, "-seconds_to_run", "230",
        env=dict(os.environ, SDL_VIDEODRIVER="dummy"), timeout=180)
    capture = run("mtype", "-i", img, "::/REPLIES.BIN", capture_output=True).stdout
    expected = [201, 200, 200, 200, 409, 204, 404, 200, 201, 204, 404,
                204, 204, 201, 409, 200, 204, 204, 204, 400, 409, 201, 200, 200, 200, 200, 200, 404]
    if drives_mode:
        expected = [200, 400, 400, 200, 200, None, None, 201, 200, 204, 200]
    detected = ""
    for (method, route, _), status in zip(cases, expected):
        head, capture = capture.split(b"\r\n\r\n", 1)
        if status is None:
            status = 200 if route[-4] in detected else 404
        assert int(head.split()[1]) == status, head
        size = 0 if status == 204 else int(re.search(br"Content-Length: (\d+)", head)[1])
        count = 0 if method == "HEAD" else size
        body, capture = capture[:count], capture[count:]
        assert len(body) == count
        if drives_mode:
            if route == drive_list:
                detected = json.loads(body)["drives"]
                assert re.fullmatch(r"CDE?F?", detected), detected
            elif route.startswith(drive_list) and status == 200:
                page = json.loads(body)
                assert page["drives"] == detected
                assert page["path"] == "/" + route[-4] + ":"
            elif route == drive_file and method == "GET":
                assert body == payload
            elif route == second_file:
                assert body == b"on the second disk"
        elif method == "GET" and status == 200 and route in (name, renamed, stored):
            assert body == payload
        elif method == "GET" and route == replaced:
            assert body == new_payload
        elif method == "DELETE" and route == inner and status == 409:
            assert json.loads(body)["error"] == "dir_not_empty"
        elif route.startswith(many):
            page = json.loads(body)
            assert all(entry["kind"] == "dir" for entry in page["entries"])
            more = "&cursor=" in route
            assert [entry["name"] for entry in page["entries"]] == (folder_names[32:] if more else folder_names[:32])
            assert page["next"] == (None if more else "1")
        elif route.startswith("/api/list"):
            page = json.loads(body)
            assert "drives" not in page
            item, = [e for e in page["entries"] if e["kind"] == "file"]
            assert (item["name"], item["size"]) == ("TEST.BIN", len(payload))
        elif route == "/":
            asset = re.search(r'uiname: db "(.*?)"', (build / "ui.inc").read_text())[1]
            assert gzip.decompress(body) == (build / asset).read_bytes()
    assert not capture
    if drives_mode:
        print("MAME / Estex DSS: discovered " + detected + "; tested independent C:/D: paths and rejected A:/B:.")
        sys.exit(0)
    assert run("mtype", "-i", img, "::/PUB/READY.BIN", capture_output=True).stdout == payload
    assert run("mtype", "-i", img, "::/PUB/REPLACE.BIN", capture_output=True).stdout == new_payload
    entries = run("mdir", "-b", "-i", img, "::/PUB", capture_output=True).stdout.splitlines()
    assert set(entries) == {b"::/PUB/MANY/", b"::/PUB/READY.BIN", b"::/PUB/REPLACE.BIN"}, entries
    print("MAME / Estex DSS: FAT file and directory mutations verified, including overwrite and nonempty directory rejection.")
