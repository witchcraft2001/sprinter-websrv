"""Round-trip speed and integrity test for a real Sprinter filesystem."""
import argparse
import hashlib
import http.client
import json
import secrets
import statistics
import time
from urllib.parse import urlencode, urlsplit

parser = argparse.ArgumentParser(description="PUT + GET a new FAT file per run, then compare SHA-256.")
parser.add_argument("url", help="Server URL, e.g. http://192.168.1.20:8080")
parser.add_argument("--dir", default="/", help="Existing published test directory")
parser.add_argument("--size", type=int, default=262144)
parser.add_argument("--runs", type=int, default=3)
args = parser.parse_args()
base = urlsplit(args.url)
if base.scheme != "http" or not base.hostname or args.runs < 1 or args.size < 0:
    parser.error("Use an HTTP URL, nonnegative size and positive run count")
data = secrets.token_bytes(args.size)
digest = hashlib.sha256(data).hexdigest()
times = {"PUT": [], "GET": []}
for _ in range(args.runs):
    filename = args.dir.rstrip("/") + "/" + secrets.token_hex(4).upper() + ".BIN"
    target = "/api/file?" + urlencode({"path": filename})
    for method in times:
        conn = http.client.HTTPConnection(base.hostname, base.port, timeout=120)
        start = time.monotonic()
        try:
            conn.request(method, target, body=data if method == "PUT" else None,
                         headers={"X-Sprinter-Request": "1"} if method == "PUT" else {})
            response = conn.getresponse()
            output = response.read()
        finally:
            conn.close()
        seconds = time.monotonic() - start
        if method == "PUT":
            if response.status != 201 or json.loads(output).get("size") != len(data):
                raise SystemExit(f"{filename} PUT {response.status}: {output[:240]!r}")
        elif response.status != 200 or hashlib.sha256(output).hexdigest() != digest:
            raise SystemExit(f"{filename} GET {response.status}: byte verification failed")
        speed = len(data) / (1024 * seconds)
        times[method].append(speed)
        print(f"{filename} {method} {seconds:.3f} s, {speed:.2f} KiB/s")
print("SHA-256", digest)
for method, speeds in times.items():
    print(f"{method} median {statistics.median(speeds):.2f} KiB/s")
