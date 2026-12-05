"""Build a DOS 8.3 distribution containing exactly the selected artifacts."""
import re
import sys
import zipfile
from pathlib import Path

rtl, el3, esp = map(Path, sys.argv[1:])
build = Path("build")
assets = re.findall(r'(?:ui|gz)name: db "([^"]+)"', (build / "ui.inc").read_text())
kit = build / "kit"
kit.mkdir(parents=True, exist_ok=True)
inputs = [build / "WEBSRV.EXE", *(build / name for name in assets), rtl / "build/UNETRTL.DLL",
          el3 / "build/UNET509B.DLL", esp / "UNETESP.DLL"]
with zipfile.ZipFile(build / "WEBSRV.zip", "w", zipfile.ZIP_DEFLATED) as archive:
    for src in inputs:
        data = src.read_bytes()
        (kit / src.name).write_bytes(data)
        archive.writestr(src.name, data)
    for label, source in [("LIC509B.TXT", el3 / "LICENSE"), ("LICESP.TXT", esp / "LICENSE")]:
        license_text = source.read_bytes()
        (kit / label).write_bytes(license_text)
        archive.writestr(label, license_text)
    readme = Path("server/README.md").read_text().replace("\n", "\r\n").encode("cp866")
    (kit / "README.TXT").write_bytes(readme)
    archive.writestr("README.TXT", readme)
