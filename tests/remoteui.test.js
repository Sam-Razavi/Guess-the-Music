// Playing from anywhere, in real pages: a TV screen in another home typing its
// code, a friend's phone opening the invite link, the host's 🌍 Invite panel and
// "Make new links". Same instance settings as remote.test.js. npm test -- remoteui
const BASE = process.env.TEST_URL || 'http://localhost:3999';
const REMOTE = process.env.REMOTE_TEST_URL || 'http://127.0.0.1:3997';
const PUBLIC = 'https://game.example.ts.net';
const { launch } = require('./lib/browser');
const { io } = require('socket.io-client');
const fs = require('fs');
const os = require('os');
const path = require('path');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 8000) { const e = Date.now() + ms; while (Date.now() < e) { try { if (await fn()) return true; } catch (x) {} await sleep(80); } return false; }
const SHOTS = path.join(os.tmpdir(), 'gtm-test-shots');
fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  // A host socket at home, to read the keys and watch who joins.
  const h = io(BASE, { transports: ['websocket'], forceNew: true });
  h.on('arcade', p => { h.ar = p; });
  h.on('connect', () => h.emit('register', { role: 'host', view: 'arcade' }));
  await until(() => h.ar && h.ar.remote);
  const keys = h.ar.remote;

  const browser = await launch();
  const errors = [];
  const watch = (p, label) => p.on('pageerror', e => errors.push(`${label}: ${e.message}`));
  // Real phones on the internet address have the Wake Lock API; headless denies it. Hide it so the
  // pages behave like a real phone (NoSleep fallback) rather than showing the "may lock" hint.
  const noWakeLock = "try { delete Navigator.prototype.wakeLock; } catch (e) {}";

  console.log('\n# a TV screen in another home');
  const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const tv = await tvCtx.newPage();
  watch(tv, 'remote tv');
  await tv.goto(REMOTE + '/tv.html'); // someone typed the address without the key
  ok(await until(() => tv.locator('.tv-key-gate').isVisible()), 'without the key it asks for the code from the invite link');
  ok(await tv.locator('.tv-key-err').isHidden(), 'no error yet (nothing was tried)');
  await tv.screenshot({ path: path.join(SHOTS, 'remote-tv-gate.png') });
  await tv.fill('.tv-key-gate input', 'wrongkey');
  await tv.click('.tv-key-gate button');
  ok(await until(() => tv.locator('.tv-key-err').isVisible()), 'a wrong code: "That code didn\'t work"');
  await tv.fill('.tv-key-gate input', keys.key);
  await tv.click('.tv-key-gate button');
  ok(await until(() => tv.url().includes('/hub/tv.html')), 'the right code: the TV follows the game to the menu page');
  ok(await until(async () => (await tv.locator('.tv-key-gate').count()) === 0 || await tv.locator('.tv-key-gate').isHidden()), 'and the key screen is gone');
  ok(await until(() => tv.evaluate(() => { const i = document.querySelector('img.qr'); return i && i.complete && i.naturalWidth > 0 && i.src.includes('pin='); })), 'its join QR code loads (the internet one, with the players key)');
  ok(await until(async () => ((await tv.textContent('[data-join-url]')) || '').includes('game.example.ts.net')), 'and the join address shown is the internet address');
  await sleep(600);
  await tv.screenshot({ path: path.join(SHOTS, 'remote-tv-menu.png') });

  console.log('\n# a friend opens the players link');
  const phCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phCtx.addInitScript(noWakeLock);
  const ph = await phCtx.newPage();
  watch(ph, 'remote phone');
  await ph.goto(`${REMOTE}/player.html?pin=${keys.key}`);
  ok(await until(() => ph.url().includes('/hub/player.html')), 'the link opens the game page');
  ok(await until(() => ph.locator('#join-name').isVisible()), 'they type a name...');
  await ph.fill('#join-name', 'Far Friend');
  await ph.click('#join-submit');
  ok(await until(() => h.ar.players.some(p => p.name === 'Far Friend' && p.connected)), '...and are in the game without typing any code');
  await ph.reload();
  ok(await until(() => ph.locator('#game-root .ph-hub').isVisible()), 'after a reload they are still in (the key is remembered)');

  console.log('\n# a host page from outside');
  const hostCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await hostCtx.addInitScript(noWakeLock);
  const hp = await hostCtx.newPage();
  watch(hp, 'remote host');
  await hp.goto(`${REMOTE}/hub/host.html?pin=${keys.key}`); // the PLAYERS key
  ok(await until(() => hp.locator('#pin-gate').isVisible()), 'the players key does not open the host page');
  await hp.goto(`${REMOTE}/hub/host.html?pin=${keys.hostKey}`);
  ok(await until(() => hp.locator('[data-launch]').first().isVisible()), 'the host link does');
  ok(await until(() => hp.locator('.rl-btn').isVisible()), 'the header has a 🌍 Invite button');
  await hp.click('.rl-btn');
  ok(await until(() => hp.locator('.rl-panel').isVisible()), 'which opens the invite links');
  const links = await hp.$$eval('.rl-link', els => els.map(e => e.value));
  ok(links.length === 3 && links[0] === `${PUBLIC}/player.html?pin=${keys.key}` && links[1] === `${PUBLIC}/tv.html?pin=${keys.key}` && links[2] === `${PUBLIC}/host.html?pin=${keys.hostKey}`, 'players, TV and host links with the right keys');
  await hp.screenshot({ path: path.join(SHOTS, 'remote-invite-phone.png') });
  await hp.click('[data-copy="player"]');
  ok(await until(async () => /Copied|Select it/.test(await hp.textContent('[data-copy="player"]'))), 'Copy says what happened');

  console.log('\n# the host at home');
  const lanCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const lp = await lanCtx.newPage();
  watch(lp, 'home host');
  await lp.goto(BASE + '/host.html'); // the music host page hands over to the hub one
  ok(await until(() => lp.url().includes('/hub/host.html') && lp.locator('.rl-btn').isVisible()), 'the home host page has the 🌍 Invite button too');
  await lp.click('.rl-btn');
  await until(() => lp.locator('.rl-panel').isVisible());
  await sleep(300);
  await lp.screenshot({ path: path.join(SHOTS, 'remote-invite-desktop.png') });

  console.log('\n# "Make new links" from the home host page');
  await lp.click('[data-new]');
  ok(await until(async () => /Tap again/.test(await lp.textContent('[data-new]'))), 'first tap only arms it');
  await lp.click('[data-new]');
  ok(await until(() => h.ar.remote.key !== keys.key), 'second tap makes new keys');
  ok(await until(async () => (await lp.$$eval('.rl-link', els => els.map(e => e.value)))[0].includes(h.ar.remote.key)), 'the open panel shows the new links');
  ok(await until(() => tv.locator('.tv-key-gate').isVisible()), 'the TV in the other home is asked for the new code');
  ok(await until(() => h.ar.players.some(p => p.name === 'Far Friend' && !p.connected)), 'the friend with the old link is out');
  ok(await until(() => hp.locator('#pin-gate').isVisible()), 'the host page from outside (old host key) is sent to the PIN screen');
  await tv.fill('.tv-key-gate input', h.ar.remote.key);
  await tv.click('.tv-key-gate button');
  ok(await until(() => tv.locator('.tv-key-gate').isHidden()), 'typing the new code brings the TV back');

  ok(!errors.length, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  h.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
