# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

WEBSRV is an HTTP file server for the Sprinter (a Z80 computer running Estex DSS), plus the browser file navigator it serves. The server is a Z80 DSS `.EXE` written in sjasmplus assembly. It talks to the network through UNET backend DLLs (RTL8019A, 3C509B or ESP8266) that libman loads. The client is a single self-contained HTML page built on the PC.

The requirements live in two Russian-language specs, and they are authoritative:
- `specs.md`: the server TZ. §4 covers DSS lifecycle, keyboard, timeouts, files and memory. §5 is the HTTP contract (routes, error codes, limits, security headers). §7 lists the stages and acceptance criteria.
- `web.md`: the browser client TZ.

User-facing docs (`server/README.md`, `web/README.md`) and JS comments are in Russian. Asm and tools comments are in English. `server/README.md` is shipped as `README.TXT` in CP866 with CRLF line endings, so it must stay CP866-representable.

## Commands

Server (from the repo root; needs `sjasmplus` and sibling checkouts of the network kits):
```sh
make              # build/WEBSRV.EXE (+ build/websrv.sym, build/ui.inc, hashed UI assets)
make test         # Z80-emulated EXE tests: tools/test-server.js, then tools/test-rtl.js
make dist         # build/WEBSRV.zip + build/kit/ (EXE, UI assets, 3 UNET DLLs, licences, README.TXT)
make image        # build/websrv.img, a 1.44 MB floppy with the kit (needs mtools)
make run CARD=rtl # boot MAME with the kit on B: (CARD = rtl | 509b | esp)
make test-mame    # full Estex DSS run in headless MAME (needs mtools, MAME + Sprinter ROMs, DSS disk, ../libman/src, Python 3.10+)
```
The Make variables `RTL`, `EL3` and `ESP` point to the kits (defaults `../../sprinter-rtl8019a`, `../../sprinter-3C509B`, `../../sprinter_wifi/network`). Assembly includes (`dss.inc`, `unet.inc`, `libman13.asm`) and the Z80 test harness (`tools/exe-harness/`) come from the RTL kit. `UI` overrides the page that gets embedded (default `web/dist/index.html`).

Run one server test directly: `node tools/test-server.js ../../sprinter-rtl8019a` (after `make`).

Web client (in `web/`, Node 22):
```sh
npm ci
npm run build     # dist/index.html + dist/index.html.gz
npm test          # build, then node --test test/build.test.js test/api.test.js
npm run preview   # emulated WEBSRV at http://127.0.0.1:8710/
node --test --test-name-pattern '<name>' test/api.test.js   # a single test (run npm run build first)
```

Throughput benchmark against a real device: `python3 tools/bench.py http://IP:8080 --dir /TEST --size 262144 --runs 3`.

## Architecture

### Server (`server/*.asm`)
- `websrv.asm` is the entry point and owns the whole lifecycle. It sets up the EXE header at `#8080` and code at `#8100`. It parses the CLI (`-root`, `-port`, `-ro`, `-net AUTO|RTL|509B|ESP`, `-mode`), allocates one 16 KiB page, saves and restores the drive and directory, and picks the adapter from the `NET`/`NET_IP` environment. It loads the UNET DLL through libman, checks the ABI and `CAP_TCP|CAP_LISTEN`, and then runs `listen_loop`. It also holds the network wrappers (`refill`/`refill_at`; `send`, which stages a reply in the shared 4288-byte `iobuf` = `rx`+`tx`, and `flush`/`send_tx` with `NERR_AGAIN` resume), the keyboard polling for Esc/Ctrl+C, and the teardown chain (`stop_*` → `unload` → `restore` → `release_page` → `exit`). `util.asm`, `http.asm`, `files.asm` and `libman13.asm` are pulled in with `include` near the end, so they are not separate translation units.
- `http.asm` holds the incremental request reader (header bytes split across TCP buffers, keeping the body bytes that arrive with the header), `parse_http`, `dispatch` (routing, length, Expect, Host, Origin and `X-Sprinter-Request` checks), URL/UTF-8 path decoding and response building.
- `files.asm` implements the DSS file ops: directory listing via FFIRST/FNEXT with cursor and generation, GET/HEAD streaming, and PUT into a `CREATE.NEW` temp file `WSxxxx.TMP` that is then renamed (new files only; an existing name gives 409).
- `paths.asm` validates the public path and converts it to a DSS 8.3 path in CP866 (`cp866.inc` is the UTF-8→CP866 table).
- Memory map: code, network buffers and stack sit in WIN2 (`8000h–BFFFh`, stack from `BFF0h`). WIN1 (`4000h–7FFFh`) is the scratch page for headers, the listing and paths, except during a network call, when libman maps the DLL there. Do not touch WIN1 data across UNET calls. Limits: 4 KiB of headers, 32 fields, 32 entries per listing page, 32-bit file sizes.
- The UI is not embedded in the EXE. `tools/ui.py` (run by `make` on every build) hashes `web/dist/index.html` and writes it as `build/<SHA8>.HTM` and `build/<SHA8>.GZ`. It also writes `build/ui.inc`, which holds the file names, ETags and header strings. The server serves these files from its own application directory (`GET /` picks gzip from `Accept-Encoding`, with ETag/304). Asset names change with the content, so the EXE and the HTM/GZ files must ship together.

### Tests (`tools/`)
- `test-server.js` loads `build/WEBSRV.EXE` into a JS Z80 core and runs the real code. It intercepts only the DSS `rst` entry and the DLL entry points, using an in-memory filesystem and scripted network jobs. Addresses come from `build/websrv.sym`, so tests can probe labels.
- `test-rtl.js` runs the EXE with the real `UNETRTL.DLL` against an emulated NIC that does a TCP handshake.
- `test-mame.py` runs the unmodified EXE under real Estex DSS in MAME. `tools/mame/fixture.asm` builds an offline `UNETESP.DLL` replacement that feeds canned HTTP requests and captures the replies to `REPLIES.BIN`. `profile.asm` and `boot.lua` drive the boot.

### Web client (`web/`)
- `build.mjs`: esbuild bundles and minifies `src/js/main.js` and `src/style.css` into `.assets/`, and Eleventy (`src/index.11ty.js`) inlines them into a single `dist/index.html`. gzip is written with mtime 0, so output is reproducible. The build fails if `concept/sprinter.min.svg` changes (SHA-256 pinned). Going over the 12 288-byte budget prints a warning but does not fail the build; this is a known, accepted deviation documented in `web/README.md`.
- JS modules: `api.js` is the single-channel request scheduler (one transfer at a time, navigation deferred while a transfer runs, 503 retry). `nav.js` handles hash routing (`/#/PATH`), the listing, pagination, the tree and stale-response guards. `queue.js` is the upload queue (8.3/CP866 name checks, rename/skip on 409, XHR progress). `util.js` holds DOM refs `E` and `esc()`.
- `test/server.js` is an in-memory WEBSRV emulator that implements the §5 contract. It has `/__test/config|reset|log` hooks for injecting latency, errors, read-only mode and dropped GETs.
- `web/dist/` is committed and is the deliverable that `make` consumes. Rebuild and commit it after changing `web/src`.

`concept/` holds the visual reference (`navigator.html`) and the logo SVG.
