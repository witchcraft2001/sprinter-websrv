// A TCP peer dials the public listener of the release EXE. The actual RTL
// DLL executes the handshake, processes frames and transmits both responses.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const kit = path.resolve(process.argv[2]);
const {runExe} = require(path.join(kit, 'tools/exe-harness/harness'));
const {parseTcpSegment, buildTcpSegment} = require(path.join(kit, 'tools/exe-harness/net-builders'));
const sym = Object.fromEntries([...fs.readFileSync('build/websrv.sym','utf8').matchAll(/^([\w.]+): EQU 0x(\w+)/gm)]
  .map(m => [m[1], parseInt(m[2],16)]));
const peer = {clientIp:[192,168,7,2], clientMac:[2,128,25,17,34,51], clientPort:8080,
  serverIp:[192,168,7,1], serverMac:[170,187,204,221,238,1], serverPort:54321};
let begun = false, seq = 12345, ack = 0;
const bytes = [];
const r = runExe('build/WEBSRV.EXE', '', {
  currentDir:'C:\\NET', appDir:'C:\\NET', timeStepSeconds:0.01,
  environment:{NET:'RTL', NET_IP:'192.168.7.2', NET_MASK:'255.255.255.0',
    NET_GW:'192.168.7.1', NET_MAC:'02:80:19:11:22:33', NET_RTL_HW:'1/#300'},
  files:{'C:\\NET\\UNETRTL.DLL':fs.readFileSync(path.join(kit,'build/UNETRTL.DLL'))},
  keys:['escape'], keyAtScan:28, distinctBlockIds:true,
  cpuProbes:{[sym['listen_loop.wait']]:({card}) => {
    if (begun) return;
    begun = true;
    const wire = (flags, payload = [], after = 1) => {
      card.schedule(after, buildTcpSegment(peer, {flags, seq, ack, payload}));
      seq += payload.length + ((flags & 3) ? 1 : 0);
    };
    card.onTransmit = frame => {
      const seg = parseTcpSegment(frame);
      if (!seg) return;
      if (seg.flags & 2) {
        ack = seg.seq + 1;
        wire(16);
        wire(24, Buffer.from('GET /absent HTTP/1.1\r\nHost: 192.168.7.2:8080\r\n\r\n'), 5);
      } else if (seg.payload.length || seg.flags & 1) {
        if (seg.seq === ack) {
          bytes.push(...seg.payload);
          ack += seg.payload.length + (seg.flags & 1);
        }
        wire((seg.flags & 1) ? 17 : 16);
      }
    };
    wire(2);
  }}
});
assert.equal(r.exitCode,0,r.output);
assert.match(Buffer.from(bytes).toString(), /^HTTP\/1.1 404[^]*\r\n\r\n\{"error":"not_found"\}$/);
assert.ok(r.cleanup.isaClosed && r.cleanup.filesClosed);
console.log('Real UNETRTL.DLL: incoming SYN, HTTP, TCP acknowledgements, close and Esc passed.');
