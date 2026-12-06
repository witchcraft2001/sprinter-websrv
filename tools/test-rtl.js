// Drive the real RTL DLL through multiple HTTP connections. Fail a SYN+ACK
// and then the first response segment of an accepted HTTP request.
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
let phase = 0, seq = 12345, ack = 0, finished = false, sendFault = false;
const messages = [];
const r = runExe('build/WEBSRV.EXE', '', {
  currentDir:'C:\\NET', appDir:'C:\\NET', timeStepSeconds:0.01,
  environment:{NET:'RTL', NET_IP:'192.168.7.2', NET_MASK:'255.255.255.0',
    NET_GW:'192.168.7.1', NET_MAC:'02:80:19:11:22:33', NET_RTL_HW:'1/#300'},
  files:{'C:\\NET\\UNETRTL.DLL':fs.readFileSync(process.env.WEBSRV_RTL_DLL || path.join(kit,'build/UNETRTL.DLL'))},
  keys:['escape'], keyAtScan:70, distinctBlockIds:true,
  cpuProbes:{
  [sym.send_tx]: ({card}) => {
    if (phase === 3 && !sendFault) {
      sendFault = true;
      card.scenario.txError = {attempts: [card.txAttempts + 1]};
    }
  },
  [sym['listen_loop.wait']]:({card, read}) => {
    const wire = (flags, payload = [], after = 1) => {
      card.schedule(after, buildTcpSegment(peer, {flags, seq, ack, payload}));
      seq += payload.length + ((flags & 3) ? 1 : 0);
    };
    if (phase === 0) {
      phase = 1;
      card.onTransmit = frame => {
        const seg = parseTcpSegment(frame);
        if (!seg || seg.dstPort !== peer.serverPort) return;
        if (seg.flags & 2) {
          ack = seg.seq + 1;
          messages.push([]);
          wire(16);
          wire(24, Buffer.from('GET /absent HTTP/1.1\r\nHost: 192.168.7.2:8080\r\n\r\n'), 5);
        } else if (seg.payload.length || seg.flags & 1) {
          if (seg.seq === ack) {
            messages.at(-1).push(...seg.payload);
            ack += seg.payload.length + (seg.flags & 1);
          }
          wire((seg.flags & 1) ? 17 : 16);
          if (seg.flags & 1) finished = true;
        }
      };
      wire(2);
    } else if (phase === 1 && finished) {
      phase = 2;
      peer.serverPort++;
      ack = 0;
      card.scenario.txError = {attempts: [card.txAttempts + 1]};
      wire(2);
    } else if (phase === 2 && read(sym.recovery_count)) {
      phase = 3;
      peer.serverPort++;
      ack = 0;
      wire(2);
    } else if (phase === 3 && sendFault && read(sym.recovery_count)) {
      phase = 4;
      peer.serverPort++;
      ack = 0;
      wire(2);
    }
  }}
});
assert.equal(r.exitCode,0,r.output);
assert.match(r.output, /Server TCP RECV #01/);
assert.match(r.output, /Server TCP SEND #01/);
assert.equal([...r.output.matchAll(/Listening again/g)].length, 2, r.output);
assert.equal(messages.length, 3, r.output);
assert.deepEqual(messages[1], []);
for (const bytes of [messages[0], messages[2]]) {
  assert.match(Buffer.from(bytes).toString(), /^HTTP\/1.1 404[^]*\r\n\r\n\{"error":"not_found"\}$/);
}
assert.ok(r.cleanup.isaClosed && r.cleanup.filesClosed);
assert.ok(r.minimumSp >= sym.tx + sym.quantum + 128);
console.log('Real UNETRTL.DLL: recovers from hardware faults during SYN+ACK and HTTP response transmission.');
