// Play from anywhere: a second door into the game for people outside the home WiFi.
//
// The LAN door (PORT, e.g. 4000) works exactly as before. With REMOTE_PORT set,
// the game also listens on 127.0.0.1:REMOTE_PORT, and a tunnel (Tailscale Funnel
// — see README) publishes that port on the internet as an https address.
//
// Everything that comes in through the remote door needs a key, and only the
// invite links carry one (?pin=<key>, the same parameter the join PIN uses, so the
// pages need no new code to pass it along):
//   key      players and TV screens
//   hostKey  the host page (also works wherever `key` does)
// Which door a request used is decided by which listener accepted the TCP
// connection — the remote one is bound to 127.0.0.1, so nobody on the LAN can
// reach it directly, and there is no header a visitor could fake to look local.
//
// The remote listener hands its connections to the main http server
// (server.emit('connection')), so there is one Express app, one Socket.IO server
// and one set of rooms; the connection is just tagged on the way in.

const fs = require('fs');
const net = require('net');
const crypto = require('crypto');

// No 0/o, 1/l/i: a key read off a screen and typed on a phone should survive.
const KEY_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
const FAIL_WINDOW_MS = 60 * 1000;
const FAIL_BUDGET = 60; // wrong keys per minute through the remote door, all visitors together

function newKey(len) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (const b of bytes) out += KEY_CHARS[b % KEY_CHARS.length];
  return out;
}

module.exports = function createRemote({ port, url, file, server }) {
  const enabled = Number.isInteger(port) && port > 0;
  let keys = null;
  let fails = [];

  function load() {
    try {
      const k = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (k && typeof k.key === 'string' && typeof k.hostKey === 'string' && k.key.length >= 6 && k.hostKey.length >= 6 && k.key !== k.hostKey) {
        return { key: k.key, hostKey: k.hostKey };
      }
    } catch { /* first run, or a broken file — make new keys */ }
    return null;
  }

  function rotate() {
    keys = { key: newKey(8), hostKey: newKey(10) };
    try { fs.writeFileSync(file, JSON.stringify(keys, null, 2)); } catch (e) { console.error('[remote] could not save the invite keys:', e.message); }
    return keys;
  }

  if (enabled) keys = load() || rotate();

  // A request (or a Socket.IO handshake request) that came through the remote door.
  function isRemote(req) {
    return !!(req && (req.gtmRemote || (req.socket && req.socket.gtmRemote)));
  }

  // Keys are lower case; a phone that capitalised the first letter still counts.
  function keyOk(pin, role) {
    if (!keys || typeof pin !== 'string' || !pin) return false;
    pin = pin.trim().toLowerCase();
    if (pin === keys.hostKey) return true;
    return role !== 'host' && pin === keys.key;
  }

  // Everything through the tunnel arrives from 127.0.0.1, so wrong guesses are
  // counted for all remote visitors together. Over budget, the remote door turns
  // every key away for a minute (a guessing attack gets nowhere; at worst friends
  // wait a minute).
  function allowAttempt() {
    const now = Date.now();
    fails = fails.filter(t => now - t < FAIL_WINDOW_MS);
    return fails.length < FAIL_BUDGET;
  }
  function noteFail() { fails.push(Date.now()); }

  // Checks a key from the remote door, counting failures. True = let it in.
  function check(pin, role) {
    if (!allowAttempt()) return false;
    if (keyOk(pin, role)) return true;
    noteFail();
    return false;
  }

  // Where a remote visitor is, for "one TV plays sound per place": the tunnel
  // passes the visitor's own address in X-Forwarded-For.
  function placeOf(req) {
    if (!isRemote(req)) return 'home';
    const fwd = req && req.headers && req.headers['x-forwarded-for'];
    const ip = typeof fwd === 'string' ? fwd.split(',')[0].trim() : '';
    return ip ? `remote:${ip.slice(0, 64)}` : 'remote';
  }

  // The internet address as a remote visitor sees it: REMOTE_URL, or else what
  // the tunnel says the visitor asked for (only ever shown back to that visitor).
  function urlFor(req) {
    if (url) return url;
    const h = (req && req.headers) || {};
    const host = String(h['x-forwarded-host'] || h.host || '').split(',')[0].trim();
    if (!/^[A-Za-z0-9.:-]{1,200}$/.test(host)) return '';
    const proto = String(h['x-forwarded-proto'] || 'https').split(',')[0].trim() === 'http' ? 'http' : 'https';
    return `${proto}://${host}`;
  }

  // For the host pages only (they show the invite links). url is '' until
  // REMOTE_URL is set; the host page then says so instead of showing links.
  function info() {
    if (!enabled || !keys) return null;
    return { url, key: keys.key, hostKey: keys.hostKey };
  }

  let door = null;
  function listen(onReady) {
    if (!enabled) return;
    // Tag requests too (not only the connection): engine.io keeps the handshake
    // request around for the socket's whole life.
    const tag = (req) => { if (req.socket && req.socket.gtmRemote) req.gtmRemote = true; };
    server.prependListener('request', tag);
    server.prependListener('upgrade', tag);
    door = net.createServer((conn) => {
      conn.gtmRemote = true;
      server.emit('connection', conn);
    });
    door.on('error', (e) => console.error(`[remote] could not open the remote door on 127.0.0.1:${port}:`, e.message));
    door.listen(port, '127.0.0.1', () => { if (onReady) onReady(); });
  }

  return { enabled, url, urlFor, isRemote, keyOk, check, placeOf, info, rotate, listen };
};
