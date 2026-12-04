// Telephone (games/telephone.js) against a fresh test server. npm test -- telephone
const BASE = process.env.TEST_URL || 'http://localhost:3999';
const { io } = require('socket.io-client');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 5000) { const e = Date.now() + ms; while (Date.now() < e) { try { if (fn()) return true; } catch (x) {} await sleep(30); } console.log('    (timeout)', fn.toString().slice(0, 100)); return false; }

(async () => {
  const mk = (role, o = {}) => {
    const s = io(BASE, { transports: ['websocket'], forceNew: true });
    s.events = [];
    s.on('arcade', p => { s.last = p; });
    s.onAny((ev, d) => { if (ev !== 'arcade') s.events.push([ev, d]); });
    s.on('connect', () => s.emit('register', { role, id: o.id, name: o.name, view: 'arcade' }));
    return s;
  };
  const last = (s, ev) => { const l = s.events.filter(e => e[0] === ev); return l.length ? l[l.length - 1][1] : null; };
  const count = (s, ev) => s.events.filter(e => e[0] === ev).length;
  const host = mk('host'), tv = mk('tv');
  const names = ['Ali', 'Bita', 'Cyrus', 'Dara'];
  const P = [mk('player', { id: 'q0', name: names[0] }), mk('player', { id: 'q1', name: names[1] })];
  await until(() => host.last && host.last.players.filter(p => p.connected).length === 2);
  host.emit('host:setLanguage', 'en');
  host.emit('host:hub:select', { game: 'telephone' });
  await until(() => tv.last && tv.last.activeGame === 'telephone' && tv.last.game);
  const G = (s) => s.last.game;

  console.log('\n# lobby');
  host.emit('host:telephone:start');
  await sleep(300);
  ok(G(host).status === 'lobby' && count(host, 'hubError') === 1, 'two players: start refused with a message');
  P.push(mk('player', { id: 'q2', name: names[2] }), mk('player', { id: 'q3', name: names[3] }));
  await until(() => host.last.players.filter(p => p.connected).length === 4);
  host.emit('host:telephone:settings', { drawSeconds: 5, writeSeconds: 999, steps: 99, autoplay: -1, startWith: 'sideways' });
  await until(() => G(host).settings.drawSeconds === 30);
  ok(G(host).settings.drawSeconds === 30 && G(host).settings.writeSeconds === 120 && G(host).settings.steps === 16 && G(host).settings.autoplay === 0 && G(host).settings.startWith === 'write', 'settings are clamped');
  host.emit('host:telephone:settings', { steps: 0, writeSeconds: 40, drawSeconds: 60 });
  await until(() => G(host).settings.steps === 0);
  const byId = Object.fromEntries(P.map((s, i) => ['q' + i, s]));

  console.log('\n# step 1: everyone writes a line');
  host.emit('host:telephone:start');
  await until(() => G(host).status === 'playing');
  ok(G(host).steps === 4 && G(host).kind === 'text' && G(host).step === 0, '4 players: 4 steps, starting with a line');
  ok(P.every(s => G(s).task && G(s).task.kind === 'text' && G(s).task.prevKind === null), 'every phone gets a "write the first line" task');
  ok(!G(tv).task && !G(host).task, 'the TV and host get no task');
  const line = (id) => `${byId[id].last.me.name} likes purple cats`;
  for (const s of P.slice(0, 3)) s.emit('player:telephone:submit', { step: 0, text: line(s.last.me.id) });
  P[3].emit('player:telephone:submit', { step: 5, text: 'wrong step' });
  await until(() => G(host).doneCount === 3);
  ok(G(host).doneCount === 3 && G(host).status === 'playing' && G(host).step === 0, 'three handed in (a submit for the wrong step is ignored); still waiting');
  ok(G(tv).players.filter(p => p.done).length === 3, 'the TV shows who is done');
  P[0].emit('player:telephone:unsubmit', { step: 0 });
  await until(() => G(host).doneCount === 2);
  ok(!G(P[0]).task.done, 'a player can take theirs back to change it');
  P[0].emit('player:telephone:submit', { step: 0, text: line('q0') });
  P[3].emit('player:telephone:submit', { step: 0, text: 'x'.repeat(300) });
  await until(() => G(host).step === 1, 4000);
  ok(G(host).step === 1 && G(host).kind === 'draw', 'everyone in: on to step 2 (drawing)');
  ok(!/purple cats/.test(JSON.stringify(G(tv)) + JSON.stringify(G(host))), 'the TV and host never see the lines during the game');
  const order = G(host).players.map(p => p.id);
  // At step s, player j works on the chain started by player j - s.
  const owner = (pid, s) => order[(order.indexOf(pid) - s + order.length * 4) % order.length];
  const own = P.every(s => {
    const id = s.last.me.id;
    const want = owner(id, 1) === 'q3' ? 'x'.repeat(100) : line(owner(id, 1));
    return G(s).task.prevText === want && owner(id, 1) !== id;
  });
  ok(own, 'each phone has to draw the line of the player before it (never its own); long lines cut to 100');

  console.log('\n# step 2: drawings');
  const stroke = (id) => [{ c: 3, w: 1, p: [10, 10, 500, 400, 5000, -20] }, { c: 99, w: -1, p: [1, 2, 'x', 4, 30, 40] }];
  const drawers = P.filter(s => s.last.me.id !== 'q2');
  for (const s of drawers) s.emit('player:telephone:submit', { step: 1, strokes: stroke() });
  const s2 = P.find(s => s.last.me.id === 'q2');
  s2.emit('player:telephone:submit', { step: 1, text: 'not a drawing' });
  await until(() => G(host).doneCount === 3);
  await sleep(200);
  ok(G(host).doneCount === 3, 'a text sent for a drawing step is ignored');
  host.emit('host:telephone:closeStep');
  await until(() => G(host).step === 2);
  ok(G(host).step === 2 && G(host).kind === 'text', 'host closes the step early: on to describing');
  const blanks = P.filter(s => G(s).task.prevBlank);
  ok(blanks.length === 1 && owner(blanks[0].last.me.id, 2) === owner('q2', 1), 'whoever follows the missing drawing is told it\'s blank');
  const withDrawing = P.filter(s => !G(s).task.prevBlank);
  await until(() => withDrawing.every(s => last(s, 'tel:prev')));
  const pv = last(withDrawing[0], 'tel:prev');
  ok(pv && pv.step === 2 && pv.strokes.length === 2, 'the others get the drawing they have to describe (\'tel:prev\')');
  ok(JSON.stringify(pv.strokes[0].p) === '[10,10,500,400,1000,0]' && pv.strokes[1].c === 9 && pv.strokes[1].w === 0 && pv.strokes[1].p.length === 4, 'stroke points are clamped to the paper, bad points dropped, colours/sizes clamped');
  ok(!last(tv, 'tel:prev'), 'the TV never gets anyone\'s drawing mid-game');
  const before = count(withDrawing[0], 'tel:prev');
  withDrawing[0].emit('hub:sync');
  await until(() => count(withDrawing[0], 'tel:prev') > before);
  ok(count(withDrawing[0], 'tel:prev') > before, 'a phone that reloads gets its drawing again (hub:sync)');

  console.log('\n# steps 3-4, a player removed mid-step');
  for (const s of P) s.emit('player:telephone:submit', { step: 2, text: `guess by ${s.last.me.name}` });
  await until(() => G(host).step === 3);
  ok(G(host).kind === 'draw', 'step 4: drawing again');
  const leaving = P[3];
  for (const s of P.slice(0, 3)) s.emit('player:telephone:submit', { step: 3, strokes: [{ c: 1, w: 2, p: [100, 100, 200, 200] }] });
  await sleep(300);
  ok(G(host).status === 'playing', 'still waiting for the fourth');
  host.emit('host:removePlayer', { id: leaving.last.me.id });
  await until(() => G(host).status === 'album', 4000);
  ok(G(host).status === 'album', 'they\'re removed: the room doesn\'t wait for them, on to the album');

  console.log('\n# the album');
  await until(() => last(tv, 'tel:album'));
  const al = last(tv, 'tel:album');
  ok(al.chain === 0 && al.entries.length === 4 && al.entries[0].kind === 'text' && al.entries[1].kind === 'draw', 'the TV gets the whole first chain (\'tel:album\')');
  ok(G(tv).album.shown === 1 && G(tv).album.entries.length === 1, 'only the first line is revealed');
  // The removed player's socket is still connected but has no name any more.
  const live = P.filter(s => s !== leaving);
  const pid = (s) => s.last.me.id;
  const ownerId = G(host).album.owner.id;
  // If the chain's owner was the one removed, the host taps through for them.
  const ownerS = live.find(s => pid(s) === ownerId) || { emit: () => host.emit('host:telephone:albumNext') };
  const other = live.find(s => pid(s) !== ownerId);
  other.emit('player:telephone:albumNext');
  await sleep(250);
  ok(G(host).album.shown === 1, 'only the chain\'s owner (or the host) taps through');
  other.emit('player:telephone:like', { chain: 0, step: 1 });
  await sleep(200);
  ok(!G(host).album.entries[1], 'can\'t ❤️ what hasn\'t been revealed');
  ownerS.emit('player:telephone:albumNext');
  await until(() => G(host).album.shown === 2);
  ok(G(host).album.shown === 2, 'the chain\'s owner taps to the next step');
  // ❤️ something that can be liked: not the blank (timed-out) drawing, and made
  // by someone still in the game (a removed player's hearts don't score).
  const liveIds = live.map(pid);
  const likeable = (e) => e && !e.blank && liveIds.includes(e.byId);
  while (!likeable(G(host).album.entries[G(host).album.shown - 1]) && !G(host).album.atEnd) {
    const n = G(host).album.shown;
    host.emit('host:telephone:albumNext');
    await until(() => G(host).album.shown === n + 1);
  }
  const k = G(host).album.shown - 1;
  const e1 = G(host).album.entries[k];
  ok(likeable(e1), `found an entry to ❤️ (step ${k + 1})`);
  const liker = live.find(s => pid(s) !== e1.byId);
  const author = live.find(s => pid(s) === e1.byId);
  const blank = G(host).album.entries.findIndex(e => e.blank);
  if (blank >= 0) {
    liker.emit('player:telephone:like', { chain: 0, step: blank });
    await sleep(200);
    ok(G(host).album.entries[blank].likes === 0, 'a blank entry can\'t be ❤️d');
  }
  author.emit('player:telephone:like', { chain: 0, step: k });
  liker.emit('player:telephone:like', { chain: 0, step: k });
  await until(() => G(host).album.entries[k].likes === 1);
  await sleep(200);
  ok(G(host).album.entries[k].likes === 1 && G(liker).album.entries[k].liked, '❤️ counts (you can\'t ❤️ your own)');
  liker.emit('player:telephone:like', { chain: 0, step: k });
  await until(() => G(host).album.entries[k].likes === 0);
  liker.emit('player:telephone:like', { chain: 0, step: k });
  await until(() => G(host).album.entries[k].likes === 1);
  ok(G(host).album.entries[k].likes === 1, '❤️ toggles off and on');
  host.emit('host:telephone:albumPrev');
  await until(() => G(host).album.shown === k);
  host.emit('host:telephone:albumNext');
  await until(() => G(host).album.shown === k + 1);
  ok(G(host).album.shown === k + 1, 'the host can go back and forth');
  // Through the rest of the album.
  let guard = 0;
  while (G(host).status === 'album' && guard++ < 30) { host.emit('host:telephone:albumNext'); await sleep(120); }
  await until(() => G(host).status === 'final');
  ok(G(host).status === 'final', 'past the last chain: results');
  ok(count(tv, 'tel:album') >= 4, 'each chain was sent to the TV as the album reached it');
  const st = G(tv).standings;
  ok(st.find(r => r.id === e1.byId).points === 1, 'the ❤️ is a point for whoever made the entry');
  ok(G(tv).awards && (G(tv).awards.drawing || G(tv).awards.line), 'awards: best drawing / best line');
  ok(G(tv).summary && G(tv).summary.chains.length === 4, 'the summary covers every chain');
  await until(() => last(tv, 'tel:gallery'));
  ok(last(tv, 'tel:gallery').items.length > 0, 'the drawings of the night go to the TV');
  ok(tv.last.hub.trophies.some(t => t.game === 'telephone'), 'the most loved player goes on the trophy shelf');

  console.log('\n# draw-first mode, fewer steps, ending early');
  host.emit('host:telephone:settings', { startWith: 'draw', steps: 2 });
  await until(() => G(host).settings.startWith === 'draw');
  host.emit('host:telephone:start');
  await until(() => G(host).status === 'playing' && G(host).step === 0);
  ok(G(host).kind === 'draw' && G(host).steps === 2 && G(P[0]).task.prevKind === null, 'chains can start with a free drawing; steps capped by the setting');
  for (const s of P.slice(0, 3)) s.emit('player:telephone:submit', { step: 0, strokes: [{ c: 0, w: 1, p: [1, 1, 2, 2] }] });
  await until(() => G(host).step === 1);
  host.emit('host:telephone:end');
  await until(() => G(host).status === 'album');
  ok(G(host).status === 'album' && G(host).album.length >= 1, 'host can end early: straight to the album with what was made');
  for (const [ev, data] of [['player:telephone:submit', null], ['player:telephone:like', { chain: 'x', step: {} }], ['host:telephone:settings', { steps: '9; drop' }], ['player:telephone:unsubmit', 5]]) { host.emit(ev, data); P[1].emit(ev, data); }
  await sleep(300);
  ok(G(host).status === 'album', 'junk events don\'t crash anything');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
