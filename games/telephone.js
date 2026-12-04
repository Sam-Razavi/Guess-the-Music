// Telephone (تلفن شکسته): the drawing version of the whisper game.
//
// Everyone starts a chain by writing something on their phone. Then every
// chain goes around the room, one player per step, each seeing ONLY the
// step before theirs:
//   write → draw what you read → describe the drawing you see → draw that → ...
// Nobody ever handles their own chain (step s of chain i goes to player i+s),
// so with N players each chain visits everyone once.
//
// Then the album: the TV plays every chain back one entry at a time — "Ali
// wrote: a cat DJing at a wedding" → "Bita drew: ..." → "Cyrus saw: a horse
// on fire". The chain's owner (or the host) taps through it. Everyone can ❤️
// the entries they love; each ❤️ is a point for whoever made it, and the
// most loved player wins the night's trophy.
//
// Drawings travel outside the regular payload (they're big): a step's
// drawing goes to the one phone that has to describe it ('tel:prev'), a
// chain's entries go out once when the album reaches it ('tel:album'), and a
// page that (re)loads asks with 'hub:sync'.
//
//   lobby → playing (step 0 .. steps-1) → album → final

const { clampInt, cleanText, answerKey, makeTimers, rankGroups, pick, shuffle } = require('./common');
const PROMPTS = require('./data/telephone-prompts');

const W = 1000, H = 750;               // same drawing space as Draw It!
const COLORS = 10, SIZES = 3;
const MAX_STROKES = 600, MAX_POINTS = 30000;
const TEXT_MAX = 100;
const GRACE_MS = 2500;                 // phones hand in automatically at 0; this covers the trip
const ALL_IN_MS = 900;
const GALLERY_MAX = 6;

// A thinner copy for the end-of-game gallery.
function thin(strokes) {
  return strokes.map(s => {
    if (s.p.length <= 60) return s;
    const p = [];
    for (let i = 0; i < s.p.length; i += 4) p.push(s.p[i], s.p[i + 1]);
    p.push(s.p[s.p.length - 2], s.p[s.p.length - 1]);
    return { c: s.c, w: s.w, p };
  });
}

function cleanStrokes(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  let total = 0;
  for (const s of list.slice(0, MAX_STROKES)) {
    if (!s || !Array.isArray(s.p)) continue;
    const p = [];
    for (let i = 0; i + 1 < s.p.length && total < MAX_POINTS; i += 2) {
      const x = Number(s.p[i]), y = Number(s.p[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      p.push(Math.min(W, Math.max(0, Math.round(x))), Math.min(H, Math.max(0, Math.round(y))));
      total += 1;
    }
    if (p.length) out.push({ c: clampInt(s.c, 0, COLORS - 1, 0), w: clampInt(s.w, 0, SIZES - 1, 1), p });
  }
  return out;
}

// Did the message survive? Share of the first line's words still in the last line.
function survived(first, last) {
  const words = (s) => String(s || '').split(/\s+/).map(answerKey).filter(w => w.length > 2);
  const a = words(first), b = new Set(words(last));
  if (!a.length || !b.size) return false;
  return a.filter(w => b.has(w)).length / a.length >= 0.5;
}

module.exports = function telephone(ctx) {
  const timers = makeTimers();
  let g;

  function reset() {
    timers.clearAll();
    g = {
      status: 'lobby',     // lobby | playing | album | final
      settings: g ? g.settings : { drawSeconds: 80, writeSeconds: 40, steps: 0, startWith: 'write', autoplay: 0 },
      gameId: (g ? g.gameId : 0) + 1, // drafts on the phones are keyed by it
      order: [],           // the players taking part, in seat order
      names: {},           // their names when the game started (the album outlives a removal)
      chains: [],          // [{owner, entries: [{kind, by, text?, strokes?, blank?}]}]
      steps: 0,
      step: 0,
      endsAt: null,
      subs: {},            // pid -> true: handed in this step
      album: { chain: 0, shown: 1 },
      likes: {},           // `${chain}|${step}` -> [pid]
      finalGallery: null,
    };
  }
  reset();

  const n = () => g.order.length;
  const kindAt = (s) => ((s % 2 === 0) === (g.settings.startWith === 'write') ? 'text' : 'draw');
  const chainFor = (pid, s = g.step) => {
    const j = g.order.indexOf(pid);
    return j < 0 ? -1 : (j - s + n() * 2) % n();
  };
  const nameOf = (pid) => (ctx.exists(pid) ? ctx.name(pid) : (g.names[pid] || '?'));
  const secondsFor = (s) => (kindAt(s) === 'draw' ? g.settings.drawSeconds : g.settings.writeSeconds);
  const active = () => g.order.filter(ctx.isConnected);

  // ---------- steps ----------
  function startStep() {
    timers.clearAll();
    g.subs = {};
    const ms = secondsFor(g.step) * 1000;
    g.endsAt = ctx.now() + ms;
    timers.set('step', ms + GRACE_MS, closeStep);
    sendPrevAll();
    ctx.broadcast();
  }

  function entryOf(i, s) { return g.chains[i] && g.chains[i].entries[s]; }

  // Each player who has to describe a drawing gets that drawing.
  function sendPrevAll() {
    if (g.step === 0 || kindAt(g.step - 1) !== 'draw') return;
    for (const pid of g.order) sendPrev(pid, (ev, d) => ctx.emitTo(pid, ev, d));
  }
  function sendPrev(pid, send) {
    if (g.status !== 'playing' || g.step === 0 || kindAt(g.step - 1) !== 'draw') return;
    const i = chainFor(pid);
    const prev = i >= 0 ? entryOf(i, g.step - 1) : null;
    if (prev) send('tel:prev', { gameId: g.gameId, step: g.step, strokes: prev.strokes || [] });
  }

  function submit(pid, data) {
    if (g.status !== 'playing' || !g.order.includes(pid)) return;
    if (Number(data.step) !== g.step) return;
    if (ctx.now() > g.endsAt + GRACE_MS) return;
    const kind = kindAt(g.step);
    const i = chainFor(pid);
    let entry;
    if (kind === 'text') {
      const text = cleanText(data.text, TEXT_MAX);
      entry = text ? { kind, by: pid, text } : { kind, by: pid, text: '', blank: true };
    } else {
      const strokes = cleanStrokes(data.strokes);
      if (!strokes) return;
      entry = strokes.length ? { kind, by: pid, strokes } : { kind, by: pid, strokes: [], blank: true };
    }
    g.chains[i].entries[g.step] = entry;
    g.subs[pid] = true;
    if (active().every(id => g.subs[id])) timers.set('allIn', ALL_IN_MS, closeStep);
    ctx.broadcastSoon();
  }

  // Hand-in time: anyone who didn't make it gets a blank, and the chains move on.
  function closeStep() {
    if (g.status !== 'playing') return;
    timers.clearAll();
    for (let i = 0; i < n(); i++) {
      if (!entryOf(i, g.step)) {
        const by = g.order[(i + g.step) % n()];
        const kind = kindAt(g.step);
        g.chains[i].entries[g.step] = kind === 'text' ? { kind, by, text: '', blank: true } : { kind, by, strokes: [], blank: true };
      }
    }
    if (g.step + 1 >= g.steps) { startAlbum(); return; }
    g.step += 1;
    ctx.emitAll('tel:pass', { step: g.step });
    startStep();
  }

  // ---------- album ----------
  function chainOut(i) {
    const c = g.chains[i];
    return {
      gameId: g.gameId,
      chain: i,
      owner: nameOf(c.owner),
      entries: c.entries.map(e => ({ kind: e.kind, by: nameOf(e.by), byId: e.by, text: e.text || '', strokes: e.strokes || null, blank: !!e.blank })),
    };
  }

  function startAlbum() {
    timers.clearAll();
    g.status = 'album';
    g.endsAt = null;
    // Chains with nothing in them past the first line aren't worth showing.
    g.album = { chain: 0, shown: 1 };
    ctx.emitAll('tel:album', chainOut(0));
    armAuto();
    ctx.broadcast();
  }

  function armAuto() {
    timers.clear('auto');
    const a = g.settings.autoplay;
    if (!a || g.status !== 'album') return;
    const c = g.chains[g.album.chain];
    const atEnd = g.album.shown >= c.entries.length;
    const cur = c.entries[g.album.shown - 1];
    const ms = (a + (cur && cur.kind === 'draw' ? 2 : 0) + (atEnd ? a : 0)) * 1000;
    timers.set('auto', ms, () => albumStep(1));
  }

  function albumStep(dir) {
    if (g.status !== 'album') return;
    const c = g.chains[g.album.chain];
    if (dir > 0) {
      if (g.album.shown < c.entries.length) g.album.shown += 1;
      else if (g.album.chain < g.chains.length - 1) {
        g.album = { chain: g.album.chain + 1, shown: 1 };
        ctx.emitAll('tel:album', chainOut(g.album.chain));
      } else { finish(); return; }
    } else {
      if (g.album.shown > 1) g.album.shown -= 1;
      else if (g.album.chain > 0) {
        const prev = g.album.chain - 1;
        g.album = { chain: prev, shown: g.chains[prev].entries.length };
        ctx.emitAll('tel:album', chainOut(prev));
      } else return;
    }
    armAuto();
    ctx.broadcast();
  }

  // ---------- likes / scores ----------
  function likeCount(pid) {
    let n2 = 0;
    for (const [k, voters] of Object.entries(g.likes)) {
      const [ci, si] = k.split('|').map(Number);
      const e = entryOf(ci, si);
      if (e && e.by === pid) n2 += voters.length;
    }
    return n2;
  }
  function standings() {
    return g.order.filter(ctx.exists).map(id => ({ id, name: ctx.name(id), points: likeCount(id) })).sort((a, b) => b.points - a.points);
  }

  function bestEntry(kind) {
    let best = null;
    for (const [k, voters] of Object.entries(g.likes)) {
      if (!voters.length) continue;
      const [ci, si] = k.split('|').map(Number);
      const e = entryOf(ci, si);
      if (!e || e.kind !== kind || e.blank) continue;
      if (!best || voters.length > best.likes) best = { ci, si, e, likes: voters.length };
    }
    if (!best) return null;
    const before = entryOf(best.ci, best.si - 1);
    return {
      by: nameOf(best.e.by), likes: best.likes, text: best.e.text || null,
      strokes: best.e.strokes ? thin(best.e.strokes) : null,
      // What they were working from (a drawing's caption, or the drawing behind a line).
      from: before && before.kind === 'text' ? before.text : null,
    };
  }

  function summary() {
    const chains = g.chains.map((c, i) => {
      const first = c.entries.find(e => e.kind === 'text' && !e.blank);
      const last = [...c.entries].reverse().find(e => e.kind === 'text' && !e.blank);
      return { owner: nameOf(c.owner), first: first ? first.text : '', last: last && last !== first ? last.text : '', ok: !!(first && last && last !== first && survived(first.text, last.text)), i };
    });
    return { chains, survivors: chains.filter(c => c.ok).length };
  }

  function finish() {
    timers.clearAll();
    g.status = 'final';
    g.endsAt = null;
    const rows = standings();
    if (rows.length && rows[0].points > 0) ctx.finish('telephone', rankGroups(rows, r => r.points));
    // The most-loved drawings of the night, for the TV's gallery.
    const drawn = [];
    g.chains.forEach((c, ci) => c.entries.forEach((e, si) => {
      if (e.kind !== 'draw' || e.blank) return;
      const prev = entryOf(ci, si - 1);
      drawn.push({ by: nameOf(e.by), likes: (g.likes[`${ci}|${si}`] || []).length, prompt: prev && prev.kind === 'text' ? prev.text : '', strokes: thin(e.strokes) });
    }));
    g.finalGallery = shuffle(drawn).sort((a, b) => b.likes - a.likes).slice(0, GALLERY_MAX);
    ctx.broadcast();
    ctx.emitAll('tel:gallery', { gameId: g.gameId, items: g.finalGallery });
  }

  // ---------- payload ----------
  function payload(role, pid) {
    // Someone's phone dropped out and everyone still here has handed in: don't
    // make the room wait for the clock. (Every connect/disconnect broadcasts.)
    if (g.status === 'playing' && !timers.has('allIn') && active().length && active().every(id => g.subs[id])) timers.set('allIn', ALL_IN_MS, closeStep);
    const base = {
      status: g.status,
      settings: g.settings,
      gameId: g.gameId,
      players: g.order.map(id => ({ id, name: nameOf(id), connected: ctx.isConnected(id), done: !!g.subs[id] })),
      step: g.step,
      steps: g.steps,
      kind: g.status === 'playing' ? kindAt(g.step) : null,
      nextKind: g.status === 'playing' && g.step + 1 < g.steps ? kindAt(g.step + 1) : null,
      endsAt: g.endsAt,
      doneCount: Object.keys(g.subs).length,
      activeCount: active().length,
      onlineCount: ctx.connectedIds().length,
      standings: g.status === 'album' || g.status === 'final' ? standings() : [],
    };
    if (g.status === 'playing' && role === 'player' && pid) {
      const i = chainFor(pid);
      if (i >= 0) {
        const prev = g.step > 0 ? entryOf(i, g.step - 1) : null;
        base.task = {
          step: g.step,
          kind: kindAt(g.step),
          prevKind: prev ? prev.kind : null,
          prevText: prev && prev.kind === 'text' ? prev.text : null,
          prevBlank: !!(prev && prev.blank),
          done: !!g.subs[pid],
        };
      } else base.spectator = true;
    }
    if (g.status === 'album') {
      const c = g.chains[g.album.chain];
      const k = (si) => `${g.album.chain}|${si}`;
      base.album = {
        chain: g.album.chain,
        chains: g.chains.length,
        shown: g.album.shown,
        length: c.entries.length,
        owner: { id: c.owner, name: nameOf(c.owner) },
        // Text only for what's been revealed (the drawings come in 'tel:album').
        entries: c.entries.slice(0, g.album.shown).map((e, si) => ({
          kind: e.kind, by: nameOf(e.by), byId: e.by, text: e.kind === 'text' ? e.text : null, blank: !!e.blank,
          likes: (g.likes[k(si)] || []).length,
          liked: !!(pid && (g.likes[k(si)] || []).includes(pid)),
        })),
        atEnd: g.album.shown >= c.entries.length,
        last: g.album.chain >= g.chains.length - 1 && g.album.shown >= c.entries.length,
        canDrive: role === 'host' || (role === 'player' && pid === c.owner),
      };
    }
    if (g.status === 'final') {
      base.awards = { drawing: bestEntry('draw'), line: bestEntry('text') };
      base.summary = summary();
    }
    return base;
  }

  // ---------- events ----------
  const handlers = {
    'host:telephone:settings': ({}, patch) => {
      if (g.status !== 'lobby' && g.status !== 'final') return;
      const s = g.settings;
      if (patch.drawSeconds !== undefined) s.drawSeconds = clampInt(patch.drawSeconds, 30, 240, s.drawSeconds);
      if (patch.writeSeconds !== undefined) s.writeSeconds = clampInt(patch.writeSeconds, 15, 120, s.writeSeconds);
      if (patch.steps !== undefined) s.steps = clampInt(patch.steps, 0, 16, s.steps);
      if (patch.autoplay !== undefined) s.autoplay = clampInt(patch.autoplay, 0, 20, s.autoplay);
      if (patch.startWith === 'write' || patch.startWith === 'draw') s.startWith = patch.startWith;
      ctx.broadcast();
    },
    'host:telephone:start': ({ socket }) => {
      if (g.status !== 'lobby' && g.status !== 'final') return;
      const ids = ctx.connectedIds();
      if (ids.length < 3) {
        if (socket) socket.emit('hubError', { message: 'Telephone needs at least 3 players.' });
        return;
      }
      reset();
      g.order = shuffle(ids);
      g.names = Object.fromEntries(g.order.map(id => [id, ctx.name(id)]));
      g.chains = g.order.map(owner => ({ owner, entries: [] }));
      const want = g.settings.steps;
      // 0 = every chain visits everyone; at least 2 steps (one line, one drawing).
      g.steps = want ? Math.max(2, Math.min(want, n())) : n();
      g.step = 0;
      g.status = 'playing';
      startStep();
    },
    'host:telephone:closeStep': () => closeStep(),          // "time's up" early
    'host:telephone:addTime': () => {
      if (g.status !== 'playing') return;
      g.endsAt += 20000;
      timers.set('step', g.endsAt - ctx.now() + GRACE_MS, closeStep);
      ctx.broadcast();
    },
    'host:telephone:albumNext': () => albumStep(1),
    'host:telephone:albumPrev': () => albumStep(-1),
    'host:telephone:skipToEnd': () => { if (g.status === 'album') finish(); },
    'host:telephone:end': () => {
      if (g.status === 'playing') { // straight to whatever has been made so far
        for (const c of g.chains) c.entries = c.entries.filter(Boolean);
        g.chains = g.chains.filter(c => c.entries.length);
        g.steps = g.step;
        if (g.chains.length) startAlbum(); else { reset(); ctx.broadcast(); }
      } else if (g.status === 'album') finish();
    },
    'host:telephone:newGame': () => { reset(); ctx.broadcast(); },

    'player:telephone:submit': ({ playerId }, data) => submit(playerId, data),
    // Changed my mind before the step closed.
    'player:telephone:unsubmit': ({ playerId }, { step }) => {
      if (g.status !== 'playing' || Number(step) !== g.step || !g.subs[playerId]) return;
      delete g.subs[playerId];
      delete g.chains[chainFor(playerId)].entries[g.step];
      timers.clear('allIn');
      ctx.broadcastSoon();
    },
    'player:telephone:idea': ({ playerId }) => {
      ctx.emitTo(playerId, 'tel:idea', { text: pick(PROMPTS[ctx.lang()] || PROMPTS.en) });
    },
    // The chain's owner narrates their own chain on their phone.
    'player:telephone:albumNext': ({ playerId }) => {
      if (g.status === 'album' && g.chains[g.album.chain].owner === playerId) albumStep(1);
    },
    'player:telephone:like': ({ playerId }, { chain, step }) => {
      if (g.status !== 'album' && g.status !== 'final') return;
      const ci = Number(chain), si = Number(step);
      if (!Number.isInteger(ci) || !Number.isInteger(si)) return;
      // Only what has been revealed: earlier chains, or this chain up to `shown`.
      if (ci > g.album.chain || (ci === g.album.chain && si >= g.album.shown && g.status === 'album')) return;
      const e = entryOf(ci, si);
      if (!e || e.blank || e.by === playerId) return;
      const k = `${ci}|${si}`;
      const list = g.likes[k] || (g.likes[k] = []);
      const at = list.indexOf(playerId);
      if (at >= 0) list.splice(at, 1); else list.push(playerId);
      ctx.broadcastSoon();
    },
  };

  return {
    id: 'telephone',
    reset,
    leave: () => timers.clearAll(),
    payload,
    handlers,
    sync: (socket) => {
      const pid = socket.data.playerId;
      if (g.status === 'playing' && pid) sendPrev(pid, (ev, d) => socket.emit(ev, d));
      if (g.status === 'album') socket.emit('tel:album', chainOut(g.album.chain));
      if (g.status === 'final' && g.finalGallery) socket.emit('tel:gallery', { gameId: g.gameId, items: g.finalGallery });
    },
    // Their seat stays (the chains are built around it); their future steps
    // just come back blank, and the album still shows what they made.
    onPlayerRemoved: (pid) => {
      for (const k of Object.keys(g.likes)) g.likes[k] = g.likes[k].filter(id => id !== pid);
      if (g.status === 'playing' && active().length && active().every(id => g.subs[id])) timers.set('allIn', ALL_IN_MS, closeStep);
    },
    _debug: () => g,
  };
};
