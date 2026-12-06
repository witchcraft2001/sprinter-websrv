// Execute the release EXE as Z80 instructions. Only the DSS and DLL entry
// points are intercepted here. HTTP parsing, UTF-8 and all response bytes
// come from the executable, including on the simulated failure paths.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
global.window = {};
const Z80 = require(path.resolve(process.argv[2], 'tools/exe-harness/Z80core.js'));
const symbols = new Map([...fs.readFileSync('build/websrv.sym', 'utf8')
  .matchAll(/^([\w.]+): EQU 0x([0-9a-f]+)/gmi)].map(m => [m[1], parseInt(m[2], 16)]));
const exe = fs.readFileSync('build/WEBSRV.EXE');
const uiName = /uiname: db "(.*?)"/.exec(fs.readFileSync('build/ui.inc', 'utf8'))[1];
const ui = fs.readFileSync(path.join('build', uiName));
const host = '192.168.1.42:8080';
const url = p => '/api/file?path=' + encodeURIComponent(p);
const list = p => '/api/list?path=' + encodeURIComponent(p);
function request(method, uri, opts = {}) {
  const {headers = [], body = Buffer.alloc(0)} = opts;
  return Buffer.concat([Buffer.from([method + ' ' + uri + ' HTTP/1.1', 'Host: ' + host,
    ...headers, '', ''].join('\r\n')), body]);
}
function upload(p, body, headers = []) {
  return request('PUT', url(p), {headers: ['Content-Length: ' + body.length,
    'X-Sprinter-Request: 1', ...headers], body});
}
function decode(reply) {
  const split = reply.indexOf('\r\n\r\n');
  assert.ok(split > 0, 'missing HTTP response');
  const head = reply.subarray(0, split).toString();
  const status = Number(head.split(' ')[1]);
  const body = reply.subarray(split + 4);
  return {status, head, body, json: () => JSON.parse(body)};
}
function machine(args, jobs, options = {}) {
  const mem = Buffer.alloc(65536);
  exe.copy(mem, 0x8080);
  const cpu = new Z80({mem_read: a => mem[a], mem_write: (a, v) => {mem[a] = v;},
    io_read: () => 6, io_write: () => {}});
  const str = a => mem.toString('latin1', a, mem.indexOf(0, a));
  const setstr = (a, v) => {mem.write(v + '\0', a, 'latin1');};
  const dirs = new Set(['A:\\', 'B:\\', 'C:\\', 'C:\\BIN', 'C:\\PUB',
    'D:\\', 'D:\\PUB', 'D:\\PUB\\DIR', 'F:\\']);
  const files = new Map([['C:\\BIN\\' + uiName, ui],
    ['C:\\PUB\\F0', Buffer.from([246])],
    ...[...fs.readFileSync('build/ui.inc', 'utf8').matchAll(/gzname: db "(.*?)"/g)].map(m =>
      ['C:\\BIN\\' + m[1], fs.readFileSync(path.join('build',m[1]))]), ...Array.from({length: 65},
    (_, i) => ['D:\\PUB\\F' + i, Buffer.from([i])])]);
  const fd = new Map(), replies = [], consoleLines = [], chdirs = [];
  let cwd = 'C:\\BIN', search = [], pos = 0, offset = 0, packets = [], active;
  let pending = null, exit, ticks = 0, netCalls = 0, page = false, dll = false;
  let minSP = 65535, bodyWritten = 0, netInits = 0, channel = 1, sendError = 0, again = 0;
  const writes = [], reads = [], sendsPerJob = [];
  const rxErrors = new Map(Object.entries(options.rxErrors || {}).map(([job, code]) => [+job, code]));
  const full = name => (/^.:/.test(name) ? name : cwd.replace(/\\$/, '') + '\\' + name)
    .replace(/(.{3,})\\$/, '$1').toUpperCase();
  mem[0xf000] = args.length;
  mem.write(args, 0xf001, 'ascii');
  cpu.setState({...cpu.getState(), pc: exe.readUInt16LE(16), sp: 0xbff0, ix: 0xf000});
  const next = () => {
    active = jobs[pos];
    if (typeof active === 'function') active = active(replies);
    if (Buffer.isBuffer(active)) active = {data: active};
    offset = 0;
    packets = [];
  };
  next();
  const hook = new Set([0x10, symbols.get('LIBMAN.l_load'), symbols.get('LIBMAN.l_call'),
    symbols.get('LIBMAN.l_free')]);
  for (let step = 0; exit === undefined && step < 30e6; step++) {
    const s = cpu.getState();
    if (!hook.has(s.pc)) {cpu.run_instruction(); continue;}
    minSP = Math.min(minSP, s.sp);
    const hl = (s.h << 8) + s.l, de = (s.d << 8) + s.e;
    const setDE = v => {s.d = v >> 8; s.e = v & 255;};
    s.flags.C = 0;
    const err = code => {s.flags.C = 1; s.a = code;};
    const found = () => {
      const n = search.shift();
      if (!n) {err(3); return;}
      mem.fill(0, de, de + 256);
      setstr(de + 33, n.split('\\').at(-1));
      mem[de + 32] = dirs.has(n) ? 16 : 32;
      mem.writeUInt32LE(files.get(n)?.length || 0, de + 28);
      mem.writeUInt16LE((46 << 9) + (12 << 5) + 5, de + 24);
      mem.writeUInt16LE((10 << 11) + (15 << 5), de + 22);
    };
    if (s.pc === 0x10) {
      const name = () => full(str(hl));
      switch (s.c) {
        case 2: s.a = cwd.charCodeAt(0) - 65; break;
        case 0x1e: setstr(hl, cwd.slice(2)); break;
        case 0x1b:
          assert.ok(!files.has(name()) && !dirs.has(name()));
          dirs.add(name()); break;
        case 0x1c:
          assert.ok(dirs.has(name()));
          if ([...dirs, ...files.keys()].some(n => n.startsWith(name() + '\\'))) err(11);
          else dirs.delete(name());
          break;
        case 0x1d:
          chdirs.push(name());
          if (!dirs.has(name()) || (pos === options.unavailableRootAt && name() === 'D:\\PUB')) err(4);
          else cwd = name();
          break;
        case 0x47: setstr(hl, 'C:\\BIN\\'); break;
        case 0x3d: assert.equal(s.b, 1); page = true; s.a = 10; break;
        case 0x39: assert.ok(page); break;
        case 0x3e: assert.ok(page); page = false; break;
        case 0x46: {
          const val = {NET: options.net || 'RTL', NET_IP: host.split(':')[0]}[str(hl)];
          if (val) setstr(de, val);
          s.a = val ? 255 : 0; break;
        }
        case 0x41: exit = s.b; break;
        case 0x5c: consoleLines.push(str(hl)); break;
        case 0x31:
          s.flags.Z = Number(Boolean(active) && !(active.abort && bodyWritten > 0));
          s.b = options.ctrl ? 8 : 0; s.d = options.ctrl ? 0xac : 0; s.e = options.ctrl ? 3 : 27;
          break;
        case 0x21: s.b = Math.floor(ticks / 25) % 60; break;
        case 0x19:
          search = [...dirs, ...files.keys()].filter(n =>
            str(hl) === '*.*' ? n !== cwd && n.slice(0, n.lastIndexOf('\\')) === cwd.replace(/\\$/, '') : n === name());
          found(); break;
        case 0x1a: found(); break;
        case 0x0b:
          if (files.has(name()) || dirs.has(name())) {err(7); break;}
          files.set(name(), Buffer.alloc(0));
          fd.set(3, {name: name(), pieces: []}); s.a = 3; break;
        case 0x11:
          if (!files.has(name())) {err(3); break;}
          fd.set(3, {name: name(), at: 0}); s.a = 3; break;
        case 0x12: {
          const file = fd.get(s.a); assert.ok(file);
          if (file.pieces) files.set(file.name, Buffer.concat(file.pieces));
          fd.delete(s.a); break;
        }
        case 0x13: {
          const file = fd.get(s.a), buf = files.get(file.name);
          const n = Math.min(buf.length - file.at, de, 1231);
          reads.push({name: file.name, at: file.at, n: de});
          buf.copy(mem, hl, file.at, file.at + n); file.at += n; setDE(n); break;
        }
        case 0x14: {
          const file = fd.get(s.a);
          if (active.diskFull) {err(10); break;}
          writes.push({name: file.name, n: de});
          file.pieces.push(Buffer.from(mem.subarray(hl, hl + de))); bodyWritten += de; break;
        }
        case 0x0e: assert.ok(files.delete(name())); break;
        case 0x10: {
          const source = name();
          const dest = full(str(de));
          if ((active.publishError && /WS....\.TMP$/.test(source)) ||
              (active.restoreError && /WB....\.BAK$/.test(source))) {err(26); break;}
          if (files.has(dest)) {err(7); break;}
          assert.ok(files.has(name())); files.set(dest, files.get(name())); files.delete(name()); break;
        }
        default: throw Error('unexpected DSS call ' + s.c.toString(16) + ' ret ' + mem.readUInt16LE(s.sp).toString(16) + ' sp ' + s.sp.toString(16) + ' ' + consoleLines.join('') + ' job ' + pos);
      }
    } else if (s.pc === symbols.get('LIBMAN.l_load')) {
      assert.equal(s.a, 1); assert.equal(str(hl), options.driver || 'UNETRTL.DLL');
      dll = true; s.h = 0; s.l = 1;
    } else if (s.pc === symbols.get('LIBMAN.l_free')) {
      assert.ok(dll); dll = false;
    } else {
      assert.ok(dll); netCalls++; const fn = s.b; s.a = 0;
      switch (fn) {
        case 2: s.ix = 0x100; setDE(0x221); break;
        case 3: netInits++; sendError = 0; break;
        case 4: case 17: case 19: break;
        case 18: channel = 1; break;
        case 9: setDE(channel); break;
        case 7: {
          ticks++; assert.ok(de >= 0x8000 && de + s.ix <= 0xc000);
          if (rxErrors.has(pos) || pos === options.deadAt) {
            s.a = rxErrors.get(pos) || 1; rxErrors.delete(pos);
            channel = 0; setDE(0); s.ix = 0; break;
          }
          if (!active) {setDE(0); s.ix = 0; break;}
          const bytes = active.data;
          const room = offset < 110 ? (active.fragment || 11) : s.ix;
          const n = Math.min(s.ix, room, bytes.length - offset);
          bytes.copy(mem, de, offset, offset + n); offset += n;
          channel = 10;
          if (!n || (active.fin && offset === bytes.length)) s.a = 7;
          setDE(n); s.ix = 0; break;
        }
        case 6: {
          assert.ok(de >= 0x8000 && de + s.ix <= 0xc000);
          if (pos === options.sendErrorAt) sendError = 1;
          if (sendError) {s.a = sendError; setDE(0); break;}
          const buf = Buffer.from(mem.subarray(de, de + s.ix));
          if (!pending) {pending = {de, n: s.ix, buf}; again = options.again || 1;}
          if (again) {again--; s.a = 15; setDE(0); break;}
          assert.equal(de, pending.de); assert.equal(s.ix, pending.n); assert.deepEqual(buf, pending.buf);
          pending = null; packets.push(buf); setDE(s.ix); break;
        }
        case 8:
          channel = 1; replies.push(Buffer.concat(packets)); sendsPerJob.push(packets.length);
          pos++; next(); break;
        default: throw Error('unexpected UNET function ' + fn);
      }
    }
    s.pc = mem.readUInt16LE(s.sp); s.sp += 2; cpu.setState(s);
  }
  assert.notEqual(exit, undefined, 'hung at ' + cpu.getState().pc.toString(16) + ' ' + consoleLines.join(''));
  assert.equal(fd.size, 0); assert.equal(cwd, 'C:\\BIN'); assert.ok(!page && !dll && !pending);
  return {exit, files, replies, consoleLines, chdirs, minSP, netCalls, netInits, writes, reads, sendsPerJob};
}
const args = '-root D:\\PUB';
const data = crypto.randomBytes(4 * 1024 * 1024 + 17);
const p = '/DIR/ТЕСТ.BIN';
const scenarios = [
  request('GET', '/'), replies => request('GET', '/', {headers: ['If-None-Match: ' +
    /ETag: (.+)\r/i.exec(decode(replies[0]).head + '\r')[1]]}),
  request('GET', list('/')),
  replies => request('GET', list('/') + '&cursor=' + decode(replies[2]).json().next),
  replies => request('GET', list('/') + '&cursor=' + decode(replies[3]).json().next),
  {data: upload(p, data), fin: true}, request('GET', url(p)), request('HEAD', url(p)),
  upload(p, Buffer.from('other')), upload('/EMPTY', Buffer.alloc(0)),
  request('GET', list('/DIR')), request('GET', list('/') + '&cursor=1'),
  {data: request('PUT', url('/SHORT'), {headers: ['X-Sprinter-Request: 1', 'Content-Length: 65000'],
    body: data.subarray(0, 1100)}), fin: true},
  {data: upload('/FULL', Buffer.from('xx')), diskFull: true},
  request('GET', url('/../PRIVATE')), request('PUT', url('/NOMARK'), {headers: ['Content-Length: 0']}),
  upload('/ORIGIN', Buffer.alloc(0), ['Origin: http://example.org']),
  request('PUT', url('/NOCL'), {headers: ['X-Sprinter-Request: 1']}),
  upload('/EXPECT', Buffer.from('abc'), ['Expect: 100-continue']),
  request('PUT', url('/HUGE'), {headers:['Content-Length: 4294967296', 'X-Sprinter-Request: 1']}),
  request('GET', '/', {headers:['Accept-Encoding: br, gzip;q=0.5']}),
  request('GET', '/', {headers:['Accept-Encoding: gzip;q=0.000, br']}),
  request('GET', url('/MISSING')),
  request('GET', list('/' + 'a'.repeat(1100))),
  upload('/TOOLONG99', Buffer.alloc(0)),
  upload('/TEMP', Buffer.alloc(0), ['Transfer-Encoding: chunked']),

];
const run = machine(args, scenarios, {ctrl: true});
assert.equal(run.exit, 0, run.consoleLines.join(''));
assert.equal(run.replies.length, scenarios.length);
const http = run.replies.map(r => r.length ? decode(r) : null);
assert.deepEqual(http.map(r => r?.status || 0),
  [200,304,200,200,200,201,200,200,409,201,200,409,0,507,400,403,403,411,100,413,200,200,404,414,400,400]);
assert.deepEqual(require("node:zlib").gunzipSync(http[20].body), ui);
assert.deepEqual(http[21].body, ui);
assert.equal(http[24].json().error, "invalid_name");
assert.deepEqual(http[0].body, ui);
assert.equal(http[1].body.length, 0);
const pages = http.slice(2,5).map(r => r.json());
assert.deepEqual(pages.map(x => x.entries.length), [32,32,2]);
assert.equal(new Set(pages.flatMap(x => x.entries.map(e => e.name))).size, 66);
assert.equal(pages[2].next, null);
assert.deepEqual(http[5].json(), {path:p, size:data.length});
assert.deepEqual(http[6].body, data);
assert.equal(http[7].body.length, 0);
assert.ok(http[7].head.includes('Content-Length: ' + data.length));
assert.ok(http[6].head.includes('filename*=UTF-8'));
assert.equal(http[10].json().entries[0].name, 'ТЕСТ.BIN');
assert.equal(http[10].json().entries[0].mtime, '2026-12-05T10:15:00');
assert.equal(decode(http[18].body).status, 201);
assert.ok(![...run.files.keys()].some(n => /WS....\.TMP|SHORT|FULL$/.test(n)));
for (const [net, driver] of [['509B','UNET509B.DLL'],['WIFI','UNETESP.DLL']]) {
  const ro = machine(args + ' -ro', [upload('/DENIED', data.subarray(0, 8))], {net,driver});
  assert.equal(ro.exit, 0); assert.equal(decode(ro.replies[0]).json().error, 'read_only');
}
const marked = (method, target, headers = []) =>
  request(method, target, {headers: ['X-Sprinter-Request: 1', ...headers]});
const newPath = '/DIR/НОВЫЙ.BIN';
const newName = encodeURIComponent('НОВЫЙ.BIN');
const rename = (path, name) => marked('PATCH', url(path) + '&name=' + name);
const changes = machine(args, [
  upload(p, data.subarray(0, 2345)), request('GET', list('/')),
  rename(p, newName),
  replies => request('GET', list('/') + '&cursor=' + decode(replies[1]).json().next),
  request('GET', url(p)), request('GET', url(newPath)),
  rename(newPath, '%2FOTHER.BIN'), rename(newPath, 'PART1&name=PART2'),
  rename('/F0', 'DIR'), rename('/F0', 'F1'), rename('/F0', 'f0'),
  marked('DELETE', url('/DIR')), marked('DELETE', url('/')),
  request('DELETE', url(newPath)),
  marked('DELETE', url(newPath), ['Origin: http://example.org']),
  marked('DELETE', url(newPath), ['Content-Length: 1']),
  marked('DELETE', url(newPath), ['Content-Length: 0', 'Origin: http://' + host]),
  request('GET', url(newPath)), marked('DELETE', url(newPath)),
  request('GET', url('/F1')),
]);
const edits = changes.replies.map(decode);
assert.deepEqual(edits.map(r => r.status),
  [201, 200, 204, 409, 404, 200, 400, 400, 409, 409, 409, 404, 404, 403, 403, 400, 204, 404, 404, 200]);
assert.deepEqual(edits[5].body, data.subarray(0, 2345));
assert.equal(edits[2].body.length, 0);
assert.ok(!edits[16].head.includes('Content-Length'));
assert.deepEqual(edits[19].body, Buffer.from([1]));
const readonlyChanges = machine(args + ' -ro', [rename('/F0', 'FNEW'), marked('DELETE', url('/F0'))]);
assert.deepEqual(readonlyChanges.replies.map(reply => decode(reply).json().error), ['read_only', 'read_only']);
assert.deepEqual(readonlyChanges.files.get('D:\\PUB\\F0'), Buffer.from([0]));
console.log('PATCH/DELETE: CP866 rename, byte preservation, read-only, destination conflicts and stale cursors passed.');
const dirUrl = p => '/api/dir?path=' + encodeURIComponent(p);
const directory = (method, path) => marked(method, dirUrl(path));
const folder = '/АРХИВ';
const folders = machine(args, [
  request('GET', list('/')),
  directory('POST', folder),
  replies => request('GET', list('/') + '&cursor=' + decode(replies[0]).json().next),
  directory('POST', folder),
  directory('POST', '/F1'),
  directory('POST', folder + '/СЮДА'),
  directory('DELETE', folder),
  directory('DELETE', '/F1'),
  marked('DELETE', dirUrl(folder), ['Origin: http://example.org']),
  directory('DELETE', folder + '/СЮДА'),
  directory('DELETE', folder),
  directory('DELETE', '/'),
  directory('POST', '/BAD//NAME'),
  request('POST', dirUrl('/UNMARKED')),
]);
const folderReplies = folders.replies.map(decode);
assert.deepEqual(folderReplies.map(r => r.status), [200,204,409,409,409,204,409,404,403,204,204,404,400,403]);
assert.equal(folderReplies[6].json().error, 'dir_not_empty');
const locked = machine(args + ' -ro', [directory('POST', '/OTHER'), directory('DELETE', '/DIR')]);
assert.ok(locked.replies.every(r => decode(r).json().error === 'read_only'));
console.log('Directory creation/deletion: nesting, nonempty, conflict, permissions and cursor invalidation passed.');
const overwrite = ['X-Sprinter-Overwrite: 1'];
const newBytes = Buffer.from([17, 0, 42]);
const interrupted = request('PUT', url('/F1'), {
  headers: ['X-Sprinter-Request: 1', 'Content-Length: 9000', ...overwrite],
  body: Buffer.from([0, 128, 255])
});
const overwriteRun = machine(args, [
  upload('/F1', newBytes), request('GET', url('/F1')),
  {data: interrupted, fin: true}, request('GET', url('/F1')),
  {data: upload('/F1', newBytes, overwrite), diskFull: true}, request('GET', url('/F1')),
  {data: upload('/F1', newBytes, overwrite), publishError: true}, request('GET', url('/F1')),
  upload('/DIR', newBytes, overwrite), upload('/F1', newBytes, ['X-Sprinter-Overwrite: 0']),
  upload('/F1', newBytes, overwrite), request('GET', url('/F1')),
  upload('/F1', Buffer.alloc(0), overwrite), request('GET', url('/F1')),
  upload('/NEW', newBytes, overwrite),
]);
const overwriteReplies = overwriteRun.replies.map(reply => reply.length ? decode(reply) : {status:0});
assert.deepEqual(overwriteReplies.map(r => r.status), [409,200,0,200,507,200,500,200,409,400,200,200,200,200,201]);
for (const i of [1, 3, 5, 7]) assert.deepEqual(overwriteReplies[i].body, Buffer.from([1]));
assert.equal(overwriteReplies[8].json().error, 'not_file');
assert.deepEqual(overwriteReplies[10].json(), {path:'/F1', size:3});
assert.deepEqual(overwriteReplies[11].body, newBytes);
assert.equal(overwriteReplies[13].body.length, 0);
assert.ok(![...overwriteRun.files.keys()].some(path => /W[SB]....\.(TMP|BAK)$/.test(path)));
const recovery = machine(args, [{data: upload('/F1', newBytes, overwrite), publishError:true, restoreError:true}]);
assert.equal(decode(recovery.replies[0]).status, 500);
const backup = [...recovery.files.entries()].find(([path]) => /WB....\.BAK$/.test(path));
assert.deepEqual(backup[1], Buffer.from([1]));
assert.ok(recovery.consoleLines.includes(backup[0].split('\\').at(-1)));
const roOverwrite = machine(args + ' -ro', [upload('/F1', newBytes, overwrite)]);
assert.equal(decode(roOverwrite.replies[0]).status, 403);
console.log('Overwrite confirmation, truncated PUT, disk full, failed publish/rollback and zero bytes verified.');
// The upload reaches DSS in whole sectors from offset 0, each reply leaves in
// one SEND, a download reads whole sectors, and a SEND that waits through
// 600 resumes without an ACK is not abandoned.
const sized = data.subarray(0, 100003);
const io = machine(args, [upload('/IO.BIN', sized), request('GET', url('/IO.BIN'))], {again: 600});
assert.deepEqual(io.replies.map(reply => decode(reply).status), [201, 200]);
assert.deepEqual(io.files.get('D:\\PUB\\IO.BIN'), sized);
assert.deepEqual(decode(io.replies[1]).body, sized);
assert.equal(io.sendsPerJob[0], 1);
const pieces = io.writes.filter(w => /WS....\.TMP$/.test(w.name)).map(w => w.n);
assert.equal(pieces.reduce((a, b) => a + b), sized.length);
assert.ok(pieces.slice(0, -1).every(n => n % 512 === 0 && n >= 3584), pieces.join());
assert.ok(pieces.length <= Math.ceil(sized.length / 3584));
const asked = io.reads.filter(r => r.name.endsWith('IO.BIN'));
assert.ok(asked.every(r => r.n % 512 === 0 || r.at + r.n === sized.length), asked.map(r => r.n).join());
assert.ok(!io.consoleLines.join('').includes('SEND #'));
console.log('Whole-sector PUT writes and GET reads, one SEND per short reply, slow ACK tolerated.');
const cancel = machine(args, [{data: upload('/CANCEL', data), abort: true}]);
assert.equal(cancel.exit, 0);
assert.ok(![...cancel.files.keys()].some(n => /WS....\.TMP|CANCEL$/.test(n)));
console.log('Z80 EXE passed: 4 MiB+17 PUT/GET byte comparison, HEAD, empty files, UTF-8,');
console.log('pagination, ETag, read-only, interrupts, short body, disk full, staged responses and adapter selection.');

// A transient driver failure immediately after a successful upload must not
// terminate the server before the browser's next directory request.
for (const code of [1, 11]) {
  const result = machine(args, [upload('/RECOVER.BIN', Buffer.from([42])), request('GET', list('/'))],
    {rxErrors: {1: code}});
  assert.equal(result.exit, 0, result.consoleLines.join(''));
  assert.equal(result.netInits, 2);
  assert.deepEqual(result.replies.map(reply => decode(reply).status), [201,200]);
  assert.deepEqual(result.files.get('D:\\PUB\\RECOVER.BIN'), Buffer.from([42]));
  assert.ok(result.consoleLines.includes('Server TCP RECV #'));
}
const saved = () => upload('/RECOVER.BIN', Buffer.from([42]));
const listing = () => request('GET', list('/'));
const disk = machine(args, [saved(), listing(), listing()], {unavailableRootAt: 1});
assert.deepEqual(disk.replies.map(reply => decode(reply).status), [201,404,200]);
assert.equal(disk.exit, 0);
const dirList = request('GET', list('/DIR'));
const relist = machine(args, [upload('/DIR/RECOVER.BIN', Buffer.from([42])), dirList, dirList], {sendErrorAt: 1});
assert.equal(relist.exit, 0);
assert.equal(relist.netInits, 2, relist.consoleLines.join(''));
assert.match(relist.consoleLines.join(''), /GET DIR +Server TCP SEND #01\r\n200 OK \(response incomplete\)/);
assert.equal(decode(relist.replies[0]).status, 201);
const page = decode(relist.replies.at(-1));
assert.equal(page.status, 200);
assert.deepEqual(page.json().entries.map(({name, size}) => [name, size]), [['RECOVER.BIN', 1]]);
assert.equal(Number(/Content-Length: (\d+)/.exec(page.head)[1]), page.body.length);
assert.deepEqual(relist.files.get('D:\\PUB\\DIR\\RECOVER.BIN'), Buffer.from([42]));
const dead = machine(args, [saved(), listing()], {deadAt: 1});
assert.equal(dead.exit, 3);
assert.equal(dead.netInits, 4);
assert.match(dead.consoleLines.join(''), /Server stopped: TCP recovery failed/);
assert.deepEqual(dead.files.get('D:\\PUB\\RECOVER.BIN'), Buffer.from([42]));
console.log('Relist after PUT survives temporary receive, send and disk failures; persistent driver failure is logged.');

const content = Buffer.from([0x5a]);
const across = machine('', [
  listing(), request('GET', list('/D:/PUB')),
  replies => request('GET', list('/C:/PUB') + '&cursor=' + decode(replies[1]).json().next),
  replies => request('GET', list('/D:/PUB') + '&cursor=' + decode(replies[1]).json().next),
  request('GET', url('/C:/PUB/F0')), request('GET', url('/D:/PUB/F0')),
  request('GET', list('/A:')), request('GET', list('/B:')), request('GET', list('/E:')),
  request('GET', list('/d:')), request('GET', list('/F:')),
  upload('/F:/NEW.BIN', content),
  marked('PATCH', url('/F:/NEW.BIN') + '&name=READY.BIN'),
  request('GET', url('/F:/READY.BIN')), marked('DELETE', url('/F:/READY.BIN')),
  marked('POST', '/api/dir?path=%2FF%3A%2FBOX'), marked('DELETE', '/api/dir?path=%2FF%3A%2FBOX'),
  upload('/NEW.BIN', content), request('GET', '/'),
]);
const volumes = across.replies.map(decode);
assert.deepEqual(volumes.map(r => r.status), [200, 200, 409, 200, 200, 200, 400, 400, 404, 200, 200,
  201, 204, 200, 204, 204, 204, 400, 200]);
assert.deepEqual(volumes[0].json(), {path: '/', writable: false, next: null, drives: 'CDF',
  entries: ['C:', 'D:', 'F:'].map(name => ({name, kind: 'dir', size: null, mtime: null}))});
assert.equal(volumes[1].json().drives, 'CDF');
assert.deepEqual(volumes[4].body, Buffer.from([246]));
assert.deepEqual(volumes[5].body, Buffer.from([0]));
assert.deepEqual(volumes[11].json(), {path: '/F:/NEW.BIN', size: 1});
assert.deepEqual(volumes[13].body, content);
assert.deepEqual(volumes[18].body, ui);
assert.ok(across.chdirs.every(dir => !/^[AB]:/.test(dir)));
const fixed = machine(args, [listing(), request('GET', list('/C:')), upload('/F:/OUT.BIN', content)]);
assert.deepEqual(fixed.replies.map(reply => decode(reply).status), [200, 400, 400]);
assert.equal(decode(fixed.replies[0]).json().drives, undefined);
assert.ok(!fixed.chdirs.includes('F:\\'));
const readonlyVolumes = machine('-ro', [request('GET', list('/F:')), upload('/F:/NEW.BIN', content)]);
assert.equal(decode(readonlyVolumes.replies[0]).json().writable, false);
assert.equal(decode(readonlyVolumes.replies[1]).status, 403);
console.log('Drive discovery, independent disk paths, fixed root, read-only mode and cross-drive cursor rejection passed.');
