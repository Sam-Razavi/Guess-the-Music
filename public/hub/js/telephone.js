// Telephone (تلفن شکسته) — TV, phone and host views. Server: games/telephone.js.
// Drawings travel outside the regular payload: 'tel:prev' (the drawing this
// phone has to describe), 'tel:album' (the chain the album is on),
// 'tel:gallery' (the end-of-game gallery). A page missing one asks with 'hub:sync'.
(function () {
  const { t, num, esc, avatar } = Hub;
  const W = 1000, H = 750;
  const COLORS = ['#1f2937', '#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#92400e', '#ffffff'];
  const SIZES = [5, 13, 32];
  const KIND_ICON = { text: '✍️', draw: '🎨' };
  // «Persian quotes» on the Farsi screens, “these” in English.
  const quote = (s) => (Hub.lang === 'fa' ? `«<bdi>${esc(s)}</bdi>»` : `“<bdi>${esc(s)}</bdi>”`);

  // What this page knows that isn't in the payload.
  const cache = { prev: null, album: null, gallery: null, asked: '' };
  function askOnce(key) {
    if (cache.asked === key) return;
    cache.asked = key;
    Hub.socket.emit('hub:sync');
  }

  // ---------- paper: strokes on a canvas at any size ----------
  function drawStroke(c2d, s, k, from = 0, to = s.p.length) {
    const p = s.p;
    if (!p.length || to <= from) return;
    c2d.strokeStyle = COLORS[s.c] || COLORS[0];
    c2d.lineWidth = Math.max(1, (SIZES[s.w] || SIZES[1]) * k);
    c2d.lineCap = 'round';
    c2d.lineJoin = 'round';
    const start = Math.max(0, from - 2);
    c2d.beginPath();
    c2d.moveTo(p[start] * k, p[start + 1] * k);
    if (to - start === 2) c2d.lineTo(p[start] * k + 0.01, p[start + 1] * k);
    for (let i = start + 2; i < to; i += 2) c2d.lineTo(p[i] * k, p[i + 1] * k);
    c2d.stroke();
  }
  // A canvas that keeps itself sized to its box and redraws `get()` strokes.
  const papers = new Set();
  function paper(canvas, get) {
    const c2d = canvas.getContext('2d');
    let k = 1, raf = 0;
    const pp = {
      canvas,
      fit() {
        const r = canvas.getBoundingClientRect();
        if (!r.width) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.round(r.width * dpr);
        const h = Math.round((w * H) / W);
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        k = canvas.width / W;
        if (!raf) pp.redraw();
      },
      blank() { c2d.fillStyle = '#fff'; c2d.fillRect(0, 0, canvas.width, canvas.height); },
      redraw() { pp.blank(); for (const s of get()) drawStroke(c2d, s, k); },
      seg(s, from) { drawStroke(c2d, s, k, from); },
      replay(ms = 2400) {
        cancelAnimationFrame(raf);
        const strokes = get().slice();
        const total = strokes.reduce((a, s) => a + s.p.length / 2, 0);
        if (!total || Hub.reduceMotion) { raf = 0; pp.redraw(); return; }
        pp.blank();
        let si = 0, pi = 0, done = 0;
        const t0 = performance.now();
        const step = (now) => {
          if (!canvas.isConnected) { raf = 0; return; }
          const target = Math.min(total, Math.ceil((total * (now - t0)) / ms));
          while (done < target && si < strokes.length) {
            const s = strokes[si];
            const take = Math.min((s.p.length - pi) / 2, target - done);
            drawStroke(c2d, s, k, pi, pi + take * 2);
            pi += take * 2;
            done += take;
            if (pi >= s.p.length) { si += 1; pi = 0; }
          }
          raf = done < total ? requestAnimationFrame(step) : 0;
        };
        raf = requestAnimationFrame(step);
      },
      stop() { cancelAnimationFrame(raf); raf = 0; ro.disconnect(); papers.delete(pp); },
    };
    const ro = new ResizeObserver(() => pp.fit());
    ro.observe(canvas);
    papers.add(pp);
    pp.fit();
    return pp;
  }
  // Canvases are thrown away with the screen they're on.
  function dropPapers() { for (const p of [...papers]) if (!p.canvas.isConnected) p.stop(); }
  function stillPicture(canvas, strokes) {
    const p = paper(canvas, () => strokes || []);
    return p;
  }

  // =============== TV ===============
  function seats(g) {
    const list = g.players;
    const n = list.length || 1;
    return `<div class="tl-seats">
      <svg class="tl-wire" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><ellipse cx="50" cy="50" rx="43" ry="36"></ellipse></svg>
      ${list.map((p, i) => `<div class="tl-seat ${p.done ? 'done' : ''} ${p.connected ? '' : 'off'}" style="--a:${(360 / n) * i - 90 + 180 / n}deg;--i:${i}" data-seat="${esc(p.id)}">
        ${avatar(p.name, 'tl-seat-av')}<span class="tl-seat-name"><bdi>${esc(p.name)}</bdi></span><span class="tl-seat-badge">${p.done ? '✓' : g.kind === 'draw' ? '✏️' : '💬'}</span></div>`).join('')}
    </div>`;
  }
  function entryCard(e, strokesKey, big) {
    if (!e) return '';
    const verb = e.kind === 'draw' ? t('tl.drew', { name: e.by }) : t('tl.wrote', { name: e.by });
    const body = e.blank
      ? `<div class="tl-blank">🙈 ${esc(t(e.kind === 'draw' ? 'tl.blankDraw' : 'tl.blankText'))}</div>`
      : e.kind === 'draw'
        ? `<div class="tl-pic"><canvas data-strokes="${strokesKey}"></canvas></div>`
        : `<div class="tl-bubble" dir="auto">${esc(e.text)}</div>`;
    return `<figure class="tl-entry ${e.kind} ${big ? 'big' : ''}">
      <figcaption>${avatar(e.by)}<span>${esc(verb)}</span>${e.likes ? `<span class="tl-hearts">❤️ ${num(e.likes)}</span>` : ''}</figcaption>
      ${body}</figure>`;
  }
  // Fills every canvas[data-strokes="i"] inside `el` from the album cache.
  function paintAlbum(el, replayIndex) {
    const data = cache.album;
    el.querySelectorAll('canvas[data-strokes]').forEach(c => {
      if (c.__painted) return;
      c.__painted = true;
      const i = Number(c.dataset.strokes);
      const e = data && data.entries[i];
      const p = stillPicture(c, e ? e.strokes : []);
      if (i === replayIndex) p.replay();
    });
  }
  const albumReady = (g) => cache.album && cache.album.gameId === g.gameId && cache.album.chain === g.album.chain;

  const tv = {
    mount(root) { root.innerHTML = '<div class="tl-tv" id="tl-tv"></div>'; },
    unmount() { for (const p of [...papers]) p.stop(); },
    update(s) {
      const g = s.game;
      const el = document.getElementById('tl-tv');
      const st = g.status;
      dropPapers();
      if (st === 'lobby') {
        Hub.screen(el, 'lobby' + Hub.lang + JSON.stringify(g.settings), () => UI.tvLobby('telephone', `
          <div class="tl-flow">${Array.from({ length: 5 }, (_, i) => {
            const k = (i % 2 === 0) === (g.settings.startWith === 'write') ? 'text' : 'draw';
            return `<span class="tl-flow-step ${k}" style="--i:${i}">${KIND_ICON[k]}</span>`;
          }).join('<i>➜</i>')}<i>➜</i><span class="tl-flow-step end">😂</span></div>
          <p class="lobby-meta">🎨 ${num(g.settings.drawSeconds)}″ ${Hub.SEP} ✍️ ${num(g.settings.writeSeconds)}″ ${Hub.SEP} ❤️ ${esc(t('tl.likesScore'))}</p>`));
        UI.renderWho(el.querySelector('[data-who]'), s.players);
        return;
      }
      if (st === 'playing') {
        const fresh = Hub.screen(el, 'play' + g.gameId + '|' + g.step + Hub.lang + g.players.length, `<div class="tl-play">
          <section class="tl-play-ring">
            ${seats(g)}
            <div class="tl-center">
              <p class="eyebrow">${esc(t('tl.stepN', { n: num(g.step + 1), of: num(g.steps) }))}</p>
              <div class="tl-kind ${g.kind}">${KIND_ICON[g.kind]}</div>
              <h1>${esc(t(g.step === 0 ? (g.kind === 'draw' ? 'tl.firstDraw' : 'tl.firstWrite') : g.kind === 'draw' ? 'tl.drawTime' : 'tl.writeTime'))}</h1>
              ${Hub.ring(g.endsAt, g.kind === 'draw' ? g.settings.drawSeconds : g.settings.writeSeconds, 'tl-ring')}
              <p class="tl-done" id="tl-done"></p>
            </div>
          </section></div>`);
        if (fresh) Hub.sfx.whoosh();
        el.querySelector('.tl-ring').dataset.ends = g.endsAt;
        // Seats light up as people hand in.
        g.players.forEach(p => {
          const seat = el.querySelector(`[data-seat="${CSS.escape(p.id)}"]`);
          if (!seat) return;
          if (p.done && !seat.classList.contains('done')) { seat.classList.add('done'); Hub.sfx.pop(); }
          if (!p.done) seat.classList.remove('done');
          seat.classList.toggle('off', !p.connected);
          seat.querySelector('.tl-seat-badge').textContent = p.done ? '✓' : g.kind === 'draw' ? '✏️' : '💬';
        });
        document.getElementById('tl-done').textContent = t('tl.doneN', { n: num(g.doneCount), of: num(g.activeCount) });
        return;
      }
      if (st === 'album') {
        const a = g.album;
        if (!albumReady(g)) { askOnce('album' + g.gameId + '|' + a.chain); Hub.screen(el, 'wait', `<div class="tl-wait"><span class="dots"><i></i><i></i><i></i></span></div>`); return; }
        const cur = a.entries[a.shown - 1];
        const prev = a.shown > 1 ? a.entries[a.shown - 2] : null;
        const first = a.entries[0];
        const lastText = a.atEnd ? [...a.entries].reverse().find(e => e.kind === 'text' && !e.blank && e !== first) : null;
        const fresh = Hub.screen(el, 'album' + g.gameId + '|' + a.chain + '|' + a.shown + Hub.lang, `<div class="tl-album">
          <header class="tl-album-head">
            <div><p class="eyebrow">${esc(t('tl.chainN', { n: num(a.chain + 1), of: num(a.chains) }))}</p>
            <h2>${avatar(a.owner.name)} ${esc(t('tl.chainOf', { name: a.owner.name }))}</h2></div>
            <div class="tl-dots">${Array.from({ length: a.length }, (_, i) => `<i class="${i < a.shown ? 'on' : ''} ${i === a.shown - 1 ? 'cur' : ''}"></i>`).join('')}</div>
          </header>
          <div class="tl-stage ${prev ? '' : 'solo'}">
            ${prev ? `<div class="tl-prev"><p class="tl-saw">${esc(t(cur.kind === 'draw' ? 'tl.readThis' : 'tl.sawThis', { name: cur.by }))}</p>${entryCard(prev, String(a.shown - 2))}</div><div class="tl-arrow">➜</div>` : `<p class="tl-started">${esc(t('tl.started'))}</p>`}
            <div class="tl-cur">${entryCard(cur, String(a.shown - 1), true)}</div>
          </div>
          ${a.atEnd && lastText ? `<div class="tl-verdict"><span>${quote(first.text || '')}</span><b>➜</b><span>${quote(lastText.text)}</span></div>` : ''}
          <p class="tl-hint">${esc(t(a.atEnd ? (a.last ? 'tl.lastChain' : 'tl.chainOver') : 'tl.ownerDrives', { name: a.owner.name }))}</p>
        </div>`);
        paintAlbum(el, fresh ? a.shown - 1 : -1);
        if (fresh) {
          if (cur.kind === 'draw') Hub.sfx.whoosh(); else Hub.sfx.pop();
          if (a.atEnd) { Hub.sfx.fanfare(); Hub.confetti(50); }
        } else {
          // Hearts update in place.
          const fig = el.querySelector('.tl-cur figcaption');
          if (fig) {
            let h = fig.querySelector('.tl-hearts');
            if (cur.likes && !h) { h = document.createElement('span'); h.className = 'tl-hearts'; fig.appendChild(h); }
            if (h) { const txt = cur.likes ? `❤️ ${num(cur.likes)}` : ''; if (h.textContent !== txt) { h.textContent = txt; h.classList.remove('bump'); void h.offsetWidth; h.classList.add('bump'); } }
          }
        }
        return;
      }
      if (st === 'final') {
        if (!cache.gallery || cache.gallery.gameId !== g.gameId) askOnce('gallery' + g.gameId);
        const sum = g.summary || { chains: [], survivors: 0 };
        if (Hub.screen(el, 'final' + g.gameId + Hub.lang + (cache.gallery ? 'g' : ''), () => `<div class="final-screen tl-final">
            <section class="tl-final-left">
              <p class="eyebrow">${esc(t('core.gameOver'))} ${Hub.SEP} ❤️ ${esc(t('tl.mostLoved'))}</p>
              ${UI.podium(g.standings, r => r.points, r => r.name)}
              <div class="dr-awards">${awardsHtml(g)}</div>
              <p class="tl-survived">📞 ${esc(t(sum.survivors ? 'tl.survived' : 'tl.noneSurvived', { n: num(sum.survivors), of: num(sum.chains.length) }))}</p>
            </section>
            <section class="tl-final-right">
              <h2>🖼️ ${esc(t('tl.gallery'))}</h2>
              <div class="dr-gallery" id="tl-gallery">${(cache.gallery ? cache.gallery.items : []).map((x, i) => `<figure class="dr-thumb" style="--i:${i};--r:${(i % 2 ? 1 : -1) * (1 + (i % 3))}deg">
                <canvas data-g="${i}"></canvas><figcaption><b dir="auto">${esc(x.prompt || '🙈')}</b><small>${esc(t('dr.byArtist', { name: x.by }))}${x.likes ? ` ${Hub.SEP} ❤️ ${num(x.likes)}` : ''}</small></figcaption></figure>`).join('')}</div>
            </section>
          </div>`)) {
          // Redrawn once more when the gallery arrives; celebrate only the first time.
          if (tv._cheered !== g.gameId) { tv._cheered = g.gameId; Hub.confetti(150); Hub.sfx.fanfare(); }
          el.querySelectorAll('canvas[data-g]').forEach(c => stillPicture(c, cache.gallery.items[Number(c.dataset.g)].strokes));
        }
      }
    },
    tick(s) {
      const g = s.game;
      if (g.status !== 'playing' || !g.endsAt) return;
      const left = Hub.secondsLeft(g.endsAt);
      if (left <= 5 && left > 0 && tv._lastTick !== left) { tv._lastTick = left; Hub.sfx.tick(); }
    },
    events: {
      'tel:album': (d) => { cache.album = d; if (Hub.state) tv.update(Hub.state); },
      'tel:gallery': (d) => { cache.gallery = d; if (Hub.state && Hub.state.game.status === 'final') tv.update(Hub.state); },
      'tel:pass': () => { Hub.sfx.whoosh(); },
    },
  };

  function awardsHtml(g) {
    const a = g.awards || {};
    return [
      a.drawing ? `<span class="dr-award">🎨 <b>${esc(t('tl.bestDrawing'))}</b> ${esc(a.drawing.by)} <small>❤️ ${num(a.drawing.likes)}</small></span>` : '',
      a.line ? `<span class="dr-award">💬 <b>${esc(t('tl.bestLine'))}</b> ${esc(a.line.by)} <small>${quote(a.line.text)} ❤️ ${num(a.line.likes)}</small></span>` : '',
    ].join('');
  }

  // =============== phone ===============
  const prefs = (() => { try { return JSON.parse(localStorage.getItem('gtm_draw_tools') || '{}'); } catch (e) { return {}; } })();
  const tool = { c: Number.isInteger(prefs.c) ? prefs.c : 0, w: Number.isInteger(prefs.w) ? prefs.w : 1 };
  const saveTool = () => { try { localStorage.setItem('gtm_draw_tools', JSON.stringify(tool)); } catch (e) {} };
  // This step's work, kept across re-renders (and a reload, via sessionStorage).
  let local = { key: '', strokes: [], text: '', sentKey: '' };
  let canvasPaper = null;
  const draftKey = (g) => `tel:${g.gameId}:${g.step}`;
  function loadDraft(key) {
    if (local.key === key) return;
    let d = null;
    try { d = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch (e) {}
    local = { key, strokes: (d && d.strokes) || [], text: (d && d.text) || '', sentKey: '' };
  }
  function saveDraft() {
    try { sessionStorage.setItem(local.key, JSON.stringify({ strokes: local.strokes, text: local.text })); } catch (e) {}
  }
  function submitNow(g) {
    if (!g.task) return;
    const step = g.task.step;
    if (g.task.kind === 'text') {
      const input = document.getElementById('tl-text');
      if (input) local.text = input.value;
      Hub.emit('player:telephone:submit', { step, text: local.text });
    } else {
      Hub.emit('player:telephone:submit', { step, strokes: local.strokes });
    }
    local.sentKey = local.key;
    saveDraft();
  }
  function toPoint(e, canvas) {
    const r = canvas.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * W), Math.round(((e.clientY - r.top) / r.height) * H)];
  }
  function bindDrawing(canvas) {
    let cur = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || !canvasPaper) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = toPoint(e, canvas);
      cur = { c: tool.c, w: tool.w, p: [x, y] };
      local.strokes.push(cur);
      canvasPaper.seg(cur, 0);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!cur || !e.isPrimary) return;
      e.preventDefault();
      const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      const from = cur.p.length;
      for (const ev of (list.length ? list : [e])) {
        const [x, y] = toPoint(ev, canvas);
        const lx = cur.p[cur.p.length - 2], ly = cur.p[cur.p.length - 1];
        if (Math.abs(x - lx) + Math.abs(y - ly) < 3) continue;
        cur.p.push(x, y);
      }
      if (cur.p.length > from) canvasPaper.seg(cur, from);
    });
    const end = () => { if (cur) { cur = null; saveDraft(); } };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }
  function markTools() {
    document.querySelectorAll('.tl-ph .dr-swatch').forEach(b => b.classList.toggle('on', Number(b.dataset.color) === tool.c));
    document.querySelectorAll('.tl-ph .dr-size').forEach(b => b.classList.toggle('on', Number(b.dataset.size) === tool.w));
    document.querySelectorAll('.tl-ph .dr-size i').forEach(i => { i.style.background = COLORS[tool.c] === '#ffffff' ? '#cbd5e1' : COLORS[tool.c]; });
  }
  const prevReady = (g) => cache.prev && cache.prev.gameId === g.gameId && cache.prev.step === g.step;

  const player = {
    mount(root) {
      root.innerHTML = '<div class="tl-ph" id="tl-ph"></div>';
      root.addEventListener('input', (e) => {
        if (e.target.id === 'tl-text') { local.text = e.target.value; saveDraft(); }
      });
      root.addEventListener('submit', (e) => { e.preventDefault(); });
      root.addEventListener('click', (e) => {
        const s = Hub.state;
        if (!s) return;
        const g = s.game;
        if (e.target.closest('[data-tlsend]')) {
          if (g.task && g.task.kind === 'text' && !(document.getElementById('tl-text').value.trim())) { document.getElementById('tl-text').focus(); return; }
          submitNow(g); Hub.vibrate([30, 40, 60]); return;
        }
        if (e.target.closest('[data-tledit]')) { Hub.emit('player:telephone:unsubmit', { step: g.step }); local.sentKey = ''; Hub.vibrate(15); return; }
        if (e.target.closest('[data-tlidea]')) { Hub.emit('player:telephone:idea'); return; }
        if (e.target.closest('[data-tlnext]')) { Hub.emit('player:telephone:albumNext'); Hub.vibrate(20); return; }
        const like = e.target.closest('[data-like]');
        if (like) { const [chain, step] = like.dataset.like.split('|').map(Number); Hub.emit('player:telephone:like', { chain, step }); like.classList.toggle('on'); Hub.vibrate(15); Hub.sfx.pop(); return; }
        const col = e.target.closest('[data-color]');
        if (col) { tool.c = Number(col.dataset.color); if (tool.c === 9 && tool.w === 0) tool.w = 2; saveTool(); markTools(); Hub.vibrate(8); return; }
        const sz = e.target.closest('[data-size]');
        if (sz) { tool.w = Number(sz.dataset.size); saveTool(); markTools(); Hub.vibrate(8); return; }
        if (e.target.closest('[data-undo]')) { local.strokes.pop(); if (canvasPaper) canvasPaper.redraw(); saveDraft(); Hub.vibrate(10); return; }
        const clr = e.target.closest('[data-clear]');
        if (clr) {
          if (!clr.classList.contains('armed')) {
            clr.classList.add('armed');
            const label = clr.textContent;
            clr.textContent = t('dr.clearSure');
            setTimeout(() => { clr.classList.remove('armed'); clr.textContent = label; }, 2200);
            return;
          }
          local.strokes = [];
          if (canvasPaper) canvasPaper.redraw();
          saveDraft();
          Hub.vibrate([10, 40, 10]);
        }
      });
    },
    unmount() { for (const p of [...papers]) p.stop(); canvasPaper = null; },
    update(s) {
      const g = s.game;
      const el = document.getElementById('tl-ph');
      const st = g.status;
      dropPapers();
      if (st === 'lobby') {
        Hub.screen(el, 'lobby' + Hub.lang, UI.phoneLobby('telephone', `<p class="muted small tl-lobby-note">❤️ ${esc(t('tl.likesScore'))}</p>`));
        return;
      }
      if (st === 'playing') {
        if (g.spectator || !g.task) {
          Hub.screen(el, 'spec' + g.gameId, `<div class="ph-result"><div class="big-rank">📞</div><h2>${esc(t('tl.nextGame'))}</h2><p class="muted">${esc(t('tl.watchTv'))}</p></div>`);
          return;
        }
        const task = g.task;
        loadDraft(draftKey(g));
        const head = `<div class="dr-ph-top"><span class="eyebrow">${esc(t('tl.stepN', { n: num(g.step + 1), of: num(g.steps) }))}</span><span class="pill" data-ends="${g.endsAt}" data-format="clock"></span></div>`;
        if (task.done) {
          Hub.screen(el, 'done' + local.key, `<div class="ph-result tl-sent">${head}<div class="big-rank">📨</div>
            <h1>${esc(t('tl.sent'))}</h1><p class="muted" id="tl-wait"></p>
            <button class="tl-edit" data-tledit>✎ ${esc(t('tl.change'))}</button></div>`);
          document.getElementById('tl-wait').textContent = t('tl.waitingN', { n: num(Math.max(0, g.activeCount - g.doneCount)) });
          return;
        }
        // What came before (nothing on the first step).
        let prevHtml = '';
        if (task.prevKind === 'text') {
          prevHtml = `<div class="tl-task-prev text"><span class="eyebrow">${esc(t('tl.drawThis'))}</span><b dir="auto">${esc(task.prevBlank ? '🙈 ' + t('tl.prevBlankText') : task.prevText)}</b></div>`;
        } else if (task.prevKind === 'draw') {
          if (!prevReady(g)) askOnce('prev' + g.gameId + '|' + g.step);
          prevHtml = `<div class="tl-task-prev draw"><span class="eyebrow">${esc(t('tl.describeThis'))}</span>${task.prevBlank ? `<div class="tl-blank">🙈 ${esc(t('tl.prevBlankDraw'))}</div>` : '<div class="dr-frame ph"><canvas class="dr-canvas" id="tl-prev"></canvas></div>'}</div>`;
        }
        if (task.kind === 'draw') {
          if (Hub.screen(el, 'draw' + local.key, `<div class="tl-task draw">${head}${prevHtml}
              ${task.prevKind ? '' : `<h2 class="tl-free">${esc(t('tl.drawAnything'))}</h2>`}
              <div class="dr-frame ph"><canvas class="dr-canvas" id="tl-canvas"></canvas></div>
              <div class="dr-tools">
                <div class="dr-colors">${COLORS.map((c, i) => `<button class="dr-swatch ${i === 9 ? 'eraser' : ''}" data-color="${i}" style="--c:${c}" aria-label="${i === 9 ? 'Eraser' : 'Color'}">${i === 9 ? '🧽' : ''}</button>`).join('')}</div>
                <div class="dr-row2">
                  <div class="dr-sizes">${SIZES.map((sz, i) => `<button class="dr-size" data-size="${i}" aria-label="Size ${i + 1}"><i style="--s:${6 + i * 7}px"></i></button>`).join('')}</div>
                  <button class="dr-act" data-undo>↶ ${esc(t('dr.undo'))}</button>
                  <button class="dr-act" data-clear>🗑 ${esc(t('dr.clear'))}</button>
                </div>
              </div>
              <button class="primary tl-send" data-tlsend>✓ ${esc(t('tl.done'))}</button>
            </div>`)) {
            const c = document.getElementById('tl-canvas');
            canvasPaper = paper(c, () => local.strokes);
            bindDrawing(c);
            markTools();
            if (task.prevKind === 'text') Hub.vibrate([30, 40, 30]);
          }
          if (task.prevKind === 'draw' && prevReady(g)) paintPrev();
          return;
        }
        // Writing: the first line, or describing a drawing.
        if (Hub.screen(el, 'text' + local.key, `<div class="tl-task text">${head}${prevHtml}
            <h2>${esc(t(task.prevKind ? 'tl.whatIsIt' : 'tl.writeFirst'))}</h2>
            <textarea id="tl-text" class="tl-text" maxlength="100" rows="2" dir="auto" autocomplete="off" placeholder="${esc(t(task.prevKind ? 'tl.guessPh' : 'tl.firstPh'))}"></textarea>
            ${task.prevKind ? '' : `<button class="sb-idea" data-tlidea>💡 ${esc(t('tl.idea'))}</button>`}
            <button class="primary tl-send" data-tlsend>✓ ${esc(t('tl.done'))}</button>
          </div>`)) {
          const ta = document.getElementById('tl-text');
          ta.value = local.text;
          if (task.prevKind === 'draw' && prevReady(g)) paintPrev();
        }
        const prevCanvas = document.getElementById('tl-prev');
        if (prevCanvas && !prevCanvas.__painted && prevReady(g)) paintPrev();
        return;
      }
      if (st === 'album') {
        const a = g.album;
        if (!albumReady(g)) askOnce('album' + g.gameId + '|' + a.chain);
        const mineChain = a.owner.id === Hub.myId;
        const key = 'album' + g.gameId + '|' + a.chain + '|' + a.shown + '|' + (albumReady(g) ? 1 : 0) + Hub.lang;
        if (Hub.screen(el, key, `<div class="tl-ph-album">
            <p class="eyebrow">${esc(t('tl.chainN', { n: num(a.chain + 1), of: num(a.chains) }))}</p>
            <h2>${esc(mineChain ? t('tl.yourChain') : t('tl.chainOf', { name: a.owner.name }))}</h2>
            <div class="tl-feed">${a.entries.map((e, i) => `<div class="tl-feed-item ${i === a.shown - 1 ? 'cur' : ''}" style="--i:${i}">
                <div class="tl-feed-who">${avatar(e.by)}<b>${esc(e.by)}</b><small>${KIND_ICON[e.kind]}</small>
                  ${e.byId !== Hub.myId && !e.blank ? `<button class="tl-like ${e.liked ? 'on' : ''}" data-like="${a.chain}|${i}" aria-label="Like">❤</button>` : e.byId === Hub.myId ? `<span class="tl-yours">${esc(t('tl.you'))}</span>` : ''}</div>
                ${e.blank ? `<div class="tl-blank small">🙈</div>` : e.kind === 'draw' ? `<div class="tl-pic"><canvas data-strokes="${i}"></canvas></div>` : `<p class="tl-bubble small" dir="auto">${esc(e.text)}</p>`}
              </div>`).join('')}</div>
            ${a.canDrive ? `<button class="primary tl-next" data-tlnext>${esc(t(a.last ? 'tl.toResults' : a.atEnd ? 'tl.nextChain' : 'tl.reveal'))} ▶</button>` : `<p class="muted small tl-tvhint">📺 ${esc(t('tl.likeHint'))}</p>`}
          </div>`)) {
          if (albumReady(g)) paintAlbum(el, a.shown - 1);
          const curItem = el.querySelector('.tl-feed-item.cur');
          if (curItem) curItem.scrollIntoView({ block: 'nearest', behavior: Hub.reduceMotion ? 'auto' : 'smooth' });
        } else {
          // Likes change without a rebuild.
          el.querySelectorAll('[data-like]').forEach(b => {
            const i = Number(b.dataset.like.split('|')[1]);
            const e = a.entries[i];
            if (e) b.classList.toggle('on', !!e.liked);
          });
        }
        return;
      }
      if (st === 'final') {
        const rows = g.standings;
        const i = rows.findIndex(r => r.id === Hub.myId);
        const mine = rows[i];
        Hub.screen(el, 'final' + g.gameId + Hub.lang, `<div class="ph-result">
            <p class="eyebrow">${esc(t('core.gameOver'))}</p>
            <div class="big-rank">${i === 0 && mine && mine.points > 0 ? '🏆' : '📞'}</div>
            <p class="big-score">${num(mine ? mine.points : 0)} <small>❤️</small></p>
            <p class="muted">${esc(t('tl.heartsGot'))}</p>
            <p class="lobby-wait"><span class="dots"><i></i><i></i><i></i></span> ${esc(t('core.waitHost'))}</p></div>`);
      }
    },
    tick(s) {
      // Pens down: hand in whatever is on the phone right when the clock hits 0.
      const g = s.game;
      if (g.status !== 'playing' || !g.task || g.task.done || !g.endsAt) return;
      loadDraft(draftKey(g));
      if (local.sentKey === local.key) return;
      if (Hub.now() >= g.endsAt - 250) { submitNow(g); Hub.vibrate([200, 80, 200]); }
    },
    events: {
      'tel:prev': (d) => { cache.prev = d; if (Hub.state) { const c = document.getElementById('tl-prev'); if (c) paintPrev(); } },
      'tel:album': (d) => { cache.album = d; if (Hub.state) { const el = document.getElementById('tl-ph'); if (el) el.dataset.k = ''; player.update(Hub.state); } },
      'tel:idea': (d) => {
        const ta = document.getElementById('tl-text');
        if (ta && d && d.text) { ta.value = d.text; local.text = d.text; saveDraft(); }
      },
      'tel:pass': () => Hub.vibrate([60, 40, 60]),
    },
  };
  function paintPrev() {
    const c = document.getElementById('tl-prev');
    if (!c || c.__painted || !cache.prev) return;
    c.__painted = true;
    stillPicture(c, cache.prev.strokes).replay(1500);
  }

  // =============== host ===============
  const host = {
    mount(root) {
      root.innerHTML = '<div class="host-grid" id="tl-host"></div>';
      UI.bindEmits(root);
      UI.bindSettings(root, 'host:telephone:settings');
    },
    events: {
      'tel:album': (d) => { cache.album = d; },
    },
    update(s) {
      const g = s.game;
      const el = document.getElementById('tl-host');
      const st = g.status;
      if (st === 'lobby' || st === 'final') {
        const online = s.players.filter(p => p.connected).length;
        Hub.screen(el, st + JSON.stringify(g.settings) + s.players.map(p => p.id + p.connected).join(), `<section class="h-card span2 h-hero">
            <h2>${st === 'final' ? '🏆 Game over' : '📞 Telephone'}</h2>
            <p class="muted small">Everyone writes a line on their phone, then every chain goes around the room: the next player <b>draws</b> the line, the next <b>describes</b> the drawing, the next draws that... each only ever sees the step right before theirs. Then the TV plays every chain back, one step at a time — the chain's owner taps through it on their phone (you can too). Players ❤️ their favourite drawings and lines; each heart is a point.</p>
            <button class="primary big-btn" data-emit="host:telephone:start" ${online >= 3 ? '' : 'disabled'}>${st === 'final' ? 'Play again ▶' : 'Start ▶'}</button>
            ${online < 3 ? '<p class="muted small">Needs at least 3 players (5–10 is the sweet spot).</p>' : `<p class="muted small">${online} players → ${g.settings.steps ? Math.max(2, Math.min(g.settings.steps, online)) : online} steps per chain, about ${Math.round(estimate(g, online) / 60)} minutes plus the album.</p>`}
            <div class="roster">${UI.hostRoster(s.players)}</div>
          </section>
          <section class="h-card"><h2>Settings</h2><div class="h-fields">
            ${UI.hostField('Seconds to draw', UI.numberInput('drawSeconds', g.settings.drawSeconds, 30, 240, 10))}
            ${UI.hostField('Seconds to write', UI.numberInput('writeSeconds', g.settings.writeSeconds, 15, 120, 5))}
            ${UI.hostField('Steps per chain (0 = everyone)', UI.numberInput('steps', g.settings.steps, 0, 16), 'Fewer steps = a shorter game')}
            ${UI.hostField('Album autoplay (sec, 0 = tap through)', UI.numberInput('autoplay', g.settings.autoplay, 0, 20))}
            ${UI.hostField('Chains start with', `<select data-setting="startWith"><option value="write">✍️ A line of text</option><option value="draw">🎨 A free drawing</option></select>`)}
          </div></section>`);
        UI.syncSettings(el, g.settings);
        return;
      }
      if (st === 'playing') {
        el.innerHTML = `<section class="h-card span2 h-hero">
            <p class="eyebrow">Step ${g.step + 1} of ${g.steps}</p>
            <h2>${g.kind === 'draw' ? '🎨 Drawing' : '✍️ Writing'} <span class="h-timer" data-ends="${g.endsAt}"></span></h2>
            <p class="h-status">${g.doneCount} of ${g.activeCount} handed in${g.nextKind ? ` · next: ${g.nextKind === 'draw' ? 'drawing' : 'writing'}` : ' · last step, then the album'}</p>
            <div class="roster">${g.players.map(p => `<span class="roster-chip ${p.connected ? '' : 'off'}">${avatar(p.name)} ${esc(p.name)} ${p.done ? '✅' : '⏳'}</span>`).join('')}</div>
            <div class="h-btns">
              <button data-emit="host:telephone:addTime">+20 s</button>
              <button data-emit="host:telephone:closeStep" data-confirm="Tap again — blanks for anyone not done">⏭ Close this step now</button>
              <button class="danger" data-emit="host:telephone:end" data-confirm="Tap again — straight to the album">End &amp; show the album</button>
            </div></section>`;
        return;
      }
      if (st === 'album') {
        const a = g.album;
        const cur = a.entries[a.shown - 1];
        el.innerHTML = `<section class="h-card span2 h-hero">
            <p class="eyebrow">Chain ${a.chain + 1} of ${a.chains} · ${esc(a.owner.name)}'s chain · step ${a.shown} of ${a.length}</p>
            <h2>📖 The album</h2>
            <p class="h-status">${cur ? `${KIND_ICON[cur.kind]} ${esc(cur.by)} ${cur.kind === 'draw' ? 'drew' : 'wrote'}${cur.kind === 'text' && !cur.blank ? `: <b dir="auto">“${esc(cur.text)}”</b>` : ''}${cur.blank ? ' (nothing — ran out of time)' : ''}` : ''}</p>
            <p class="muted small">${esc(a.owner.name)} can tap through on their phone too.</p>
            <div class="h-btns">
              <button data-emit="host:telephone:albumPrev">◀ Back</button>
              <button class="primary" data-emit="host:telephone:albumNext">${a.last ? 'Show results 🏆' : a.atEnd ? 'Next chain ▶' : 'Reveal next ▶'}</button>
              <button data-emit="host:telephone:skipToEnd" data-confirm="Tap again — skip the rest">Skip to results</button>
            </div></section>
          <section class="h-card"><h2>❤️ Hearts so far</h2>${g.standings.map(r => `<div class="trophy-row">${avatar(r.name)} <b>${esc(r.name)}</b> ${r.points} ❤️</div>`).join('')}</section>`;
      }
    },
  };
  function estimate(g, n) {
    const steps = g.settings.steps ? Math.max(2, Math.min(g.settings.steps, n)) : n;
    let sec = 0;
    for (let i = 0; i < steps; i++) sec += ((i % 2 === 0) === (g.settings.startWith === 'write') ? g.settings.writeSeconds : g.settings.drawSeconds) * 0.8;
    return sec;
  }

  Hub.register('telephone', { tv, player, host });
})();
