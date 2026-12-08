// Playing from anywhere (games/remote.js): the internet door. Run against an
// instance started with REMOTE_PORT=3997 REMOTE_URL=https://game.example.ts.net
// (see run.js). npm test -- remote
const BASE = process.env.TEST_URL || 'http://localhost:3999';
const REMOTE = process.env.REMOTE_TEST_URL || 'http://127.0.0.1:3997';
const PUBLIC = 'https://game.example.ts.net';
const { io } = require('socket.io-client');
const fs = require('fs');
const os = require('os');
const path = require('path');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 4000) { const e = Date.now() + ms; while (Date.now() < e) { try { if (await fn()) return true; } catch (x) {} await sleep(30); } return false; }

// A socket through either door. headers = extra request headers (e.g. X-Forwarded-For).
function sock(url, reg, headers) {
  const s = io(url, { transports: ['websocket'], forceNew: true, ...(headers ? { extraHeaders: headers } : {}) });
  s.rejected = 0;
  s.on('state', p => { s.st = p; });
  s.on('arcade', p => { s.ar = p; });
  s.on('tvSound', d => { s.sound = d.sound; });
  s.on('registerError', (e) => { s.rejected++; s.reason = e && e.reason; });
  if (reg) s.on('connect', () => s.emit('register', typeof reg === 'function' ? reg() : reg));
  return s;
}
const got = (s) => !!(s.st || s.ar);
async function getJson(url, headers) { const r = await fetch(url, { headers }); return { status: r.status, body: await r.json().catch(() => null) }; }

(async () => {
  console.log('\n# the remote module on its own (keys are kept, rotate, survive a broken file)');
  {
    const createRemote = require('../games/remote');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtm-remote-'));
    const file = path.join(dir, 'remote.json');
    const fakeServer = { prependListener() {}, emit() {} };
    const r1 = createRemote({ port: 1, url: PUBLIC, file, server: fakeServer });
    const k1 = r1.info();
    ok(k1 && /^[a-z2-9]{8}$/.test(k1.key) && /^[a-z2-9]{10}$/.test(k1.hostKey) && k1.key !== k1.hostKey, `first start makes a players key and a longer host key (${k1.key} / ${k1.hostKey})`);
    const r2 = createRemote({ port: 1, url: PUBLIC, file, server: fakeServer });
    ok(r2.info().key === k1.key && r2.info().hostKey === k1.hostKey, 'a restart keeps the same keys (links stay valid)');
    r2.rotate();
    ok(r2.info().key !== k1.key && r2.info().hostKey !== k1.hostKey, '"Make new links" changes both keys');
    ok(r2.keyOk(r2.info().hostKey, 'host') && r2.keyOk(r2.info().hostKey, 'player') && r2.keyOk(r2.info().key, 'tv'), 'host key works everywhere, players key for players and TVs');
    ok(!r2.keyOk(r2.info().key, 'host') && !r2.keyOk(k1.key, 'player') && !r2.keyOk('', 'player') && !r2.keyOk(undefined, 'tv'), 'players key is not a host key; old/empty keys fail');
    ok(r2.keyOk(r2.info().key.toUpperCase(), 'player'), 'a capitalised key still counts (phones capitalise)');
    fs.writeFileSync(file, '{ broken');
    const r3 = createRemote({ port: 1, url: PUBLIC, file, server: fakeServer });
    ok(r3.info() && r3.info().key.length === 8, 'a broken keys file just means new keys');
    const off = createRemote({ port: 0, url: '', file: path.join(dir, 'none.json'), server: fakeServer });
    ok(!off.enabled && off.info() === null && !fs.existsSync(path.join(dir, 'none.json')), 'without REMOTE_PORT: disabled, no keys file');
    ok(off.placeOf({ headers: { 'x-forwarded-for': '9.9.9.9' }, socket: {} }) === 'home', 'a LAN request is "home" whatever headers it sends');
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log('\n# home WiFi door: unchanged');
  const lanInfo = await getJson(BASE + '/join-info');
  ok(lanInfo.body.remote === false && lanInfo.body.pinRequired === false && /^http:\/\/[\d.]+:3999\/player\.html$/.test(lanInfo.body.url), `LAN /join-info: LAN address, no PIN (${lanInfo.body.url})`);
  const host = sock(BASE, { role: 'host' });
  const hubHost = sock(BASE, { role: 'host', view: 'arcade' });
  const lanPlayer = sock(BASE, { role: 'player', id: 'lan1', name: 'Home' });
  const lanTv = sock(BASE, { role: 'tv', screen: 'screen-home1', kiosk: true });
  ok(await until(() => got(host) && got(hubHost) && got(lanPlayer) && got(lanTv)), 'host, player and TV join at home without any key');
  const keys = host.st.remote;
  ok(keys && keys.url === PUBLIC && keys.key && keys.hostKey, 'music host gets the invite links (url + keys)');
  ok(hubHost.ar.remote && hubHost.ar.remote.key === keys.key, 'hub host gets them too');
  ok(!JSON.stringify(lanPlayer.st).includes(keys.key) && !JSON.stringify(lanTv.st).includes(keys.key), 'players and TV never see the keys');
  const lanQr = await fetch(BASE + '/qr.png');
  ok(lanQr.status === 200, 'LAN QR code works as before');

  console.log('\n# internet door: pages load, but nothing joins without a key');
  const page = await fetch(REMOTE + '/player.html');
  ok(page.status === 200, 'the pages themselves load');
  const rInfo = await getJson(REMOTE + '/join-info');
  ok(rInfo.body.remote === true && rInfo.body.pinRequired === true && rInfo.body.url === PUBLIC + '/player.html', 'remote /join-info: internet address, key required');
  ok(!JSON.stringify(rInfo.body).includes(keys.key), 'and it never gives the key away');
  const noKey = sock(REMOTE, { role: 'player', id: 'r0', name: 'NoKey' });
  const badKey = sock(REMOTE, { role: 'player', id: 'r1', name: 'Bad', pin: 'abcdefgh' });
  const noKeyTv = sock(REMOTE, { role: 'tv', screen: 'screen-r0' });
  ok(await until(() => noKey.rejected && badKey.rejected && noKeyTv.rejected), 'player without key, wrong key, TV without key: all turned away');
  await sleep(300);
  ok(!got(noKey) && !got(badKey) && !got(noKeyTv) && noKeyTv.sound === undefined, 'and they receive no game state at all');
  ok(!host.st.players.some(p => ['r0', 'r1'].includes(p.id)), 'and do not show up as players');
  const sneaky = sock(REMOTE, null, { host: 'localhost:3999', 'x-forwarded-for': '127.0.0.1' });
  await until(() => sneaky.connected);
  sneaky.emit('register', { role: 'host' });
  sneaky.emit('host:hub:select', { game: 'mafia' });
  await sleep(700);
  ok(sneaky.rejected && hubHost.ar.activeGame === 'hub', 'faking a local Host / X-Forwarded-For header changes nothing: still a stranger, no host control');

  console.log('\n# internet door with the invite links');
  const rPlayer = sock(REMOTE, { role: 'player', id: 'r2', name: 'Faraway', pin: keys.key });
  const rPlayerCaps = sock(REMOTE, { role: 'player', id: 'r3', name: 'Caps', pin: keys.key[0].toUpperCase() + keys.key.slice(1) });
  ok(await until(() => got(rPlayer) && got(rPlayerCaps)), 'players with the players key are in (also with a capital first letter)');
  ok(await until(() => host.st.players.some(p => p.id === 'r2' && p.connected)), 'and appear on the host page');
  const rHostWrong = sock(REMOTE, { role: 'host', pin: keys.key });
  const rHost = sock(REMOTE, { role: 'host', view: 'arcade', pin: keys.hostKey });
  ok(await until(() => rHostWrong.rejected && got(rHost)), 'the players key does NOT open the host page; the host key does');
  ok(rHost.ar.remote && rHost.ar.remote.hostKey === keys.hostKey, 'a host from outside sees the invite links too');

  console.log('\n# /api and the QR code through the internet door');
  const api0 = await fetch(REMOTE + '/api/preflight', { method: 'POST' });
  const api1 = await fetch(REMOTE + '/api/preflight', { method: 'POST', headers: { 'x-join-pin': keys.key } });
  const api2 = await fetch(REMOTE + '/api/preflight', { method: 'POST', headers: { 'x-join-pin': keys.hostKey } });
  ok(api0.status === 401 && api1.status === 401 && api2.status === 200, `/api: no key 401, players key 401, host key 200 (${api0.status}/${api1.status}/${api2.status})`);
  const lanApi = await fetch(BASE + '/api/preflight', { method: 'POST' });
  ok(lanApi.status === 200, '/api at home: no key needed (no JOIN_PIN set)');
  const qr0 = await fetch(REMOTE + '/qr.png');
  const qr1 = await fetch(REMOTE + '/qr.png?pin=' + keys.key);
  ok(qr0.status === 403 && qr1.status === 200 && (qr1.headers.get('content-type') || '').includes('png'), 'remote QR code only for a page holding a key');

  console.log('\n# each place gets its own sound');
  const tvA1 = sock(REMOTE, { role: 'tv', screen: 'screen-a1', pin: keys.key }, { 'x-forwarded-for': '203.0.113.5' });
  await until(() => tvA1.sound !== undefined);
  const tvA2 = sock(REMOTE, { role: 'tv', screen: 'screen-a2', pin: keys.key }, { 'x-forwarded-for': '203.0.113.5' });
  const tvB = sock(REMOTE, { role: 'tv', screen: 'screen-b1', pin: keys.hostKey }, { 'x-forwarded-for': '198.51.100.7, 10.0.0.1' });
  ok(await until(() => tvA2.sound !== undefined && tvB.sound !== undefined), 'TV screens in other homes join with the key');
  ok(lanTv.sound === true && tvA1.sound === true && tvB.sound === true && tvA2.sound === false, 'home kiosk, first screen in home A and the screen in home B all play sound; the 2nd screen in home A is muted');
  ok(await until(() => host.st.tvScreens && host.st.tvScreens.count === 4 && host.st.tvScreens.places === 3 && host.st.tvScreens.away === 3), 'host: 4 screens in 3 places, 3 of them away');
  tvA2.emit('tv:claimSound');
  ok(await until(() => tvA2.sound === true && tvA1.sound === false), '"Play the sound here" in home A moves it within home A...');
  ok(lanTv.sound === true && tvB.sound === true, '...and home and home B keep theirs');
  ok(await until(() => got(tvA1) && got(tvB)), 'remote TV screens get the game state');

  console.log('\n# "Make new links"');
  const oldKeys = { ...keys };
  rHost.emit('host:remote:newLinks');
  ok(await until(() => host.st.remote && host.st.remote.key !== oldKeys.key && host.st.remote.hostKey !== oldKeys.hostKey), 'new keys reach the host pages');
  const fresh = host.st.remote;
  ok(await until(() => rPlayer.rejected > 0 && tvA1.rejected > 0), 'players and TVs that came in from outside with the old key are sent back to the key screen');
  ok(await until(() => rPlayer.connected && rPlayer.rejected >= 2, 6000), 'their page reconnects by itself and the old key is turned away');
  ok(await until(() => host.st.players.some(p => p.id === 'r2' && !p.connected)), 'so they show as offline');
  ok(lanPlayer.connected && lanTv.connected && host.st.players.find(p => p.id === 'lan1').connected, 'people at home are not affected');
  ok(rHost.connected && !rHost.rejected && rHost.ar.remote.hostKey === fresh.hostKey, 'the host who pressed it stays in and gets the new host key');
  const again = sock(REMOTE, { role: 'player', id: 'r2', name: 'Faraway', pin: fresh.key });
  ok(await until(() => got(again)), 'the new players link works');
  const oldHost = sock(REMOTE, { role: 'host', pin: oldKeys.hostKey });
  ok(await until(() => oldHost.rejected), 'the old host link does not');

  console.log('\n# guessing keys gets nowhere');
  for (let i = 0; i < 70; i++) await fetch(REMOTE + '/api/preflight', { method: 'POST', headers: { 'x-join-pin': 'guess' + i } });
  const late = await fetch(REMOTE + '/api/preflight', { method: 'POST', headers: { 'x-join-pin': fresh.hostKey } });
  ok(late.status === 401, 'after 60 wrong keys in a minute the internet door refuses even the right key for a while');
  const lateSock = sock(REMOTE, { role: 'player', id: 'r9', name: 'Late', pin: fresh.key });
  ok(await until(() => lateSock.rejected), 'sockets too');
  const home = sock(BASE, { role: 'player', id: 'lan2', name: 'Home2' });
  ok(await until(() => got(home)), 'the home door is unaffected');

  for (const s of [host, hubHost, lanPlayer, lanTv, noKey, badKey, noKeyTv, sneaky, rPlayer, rPlayerCaps, rHostWrong, rHost, tvA1, tvA2, tvB, again, oldHost, lateSock, home]) s.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
