// Salad Bowl (سالاد کلمات) — TV, phone and host views. Server: games/salad.js.
(function () {
  const { t, num, esc, avatar } = Hub;
  const ROUND_EMOJI = { describe: '🗣️', oneword: '☝️', act: '🎭', sound: '🔊', statue: '🗿' };
  const roundName = (r) => t(`sb.round.${r}`);
  const roundRule = (r) => t(`sb.rule.${r}`);
  const RESULT_ICON = { correct: '✅', pass: '⏭', foul: '🚩' };

  // The rounds as a row of chips; the current one lit, played ones ticked.
  function roundTrack(g) {
    return `<div class="sb-track">${g.settings.rounds.map((r, i) => `<span class="sb-step ${i === g.roundIdx && g.status !== 'lobby' && g.status !== 'final' ? 'on' : ''} ${i < g.roundIdx || g.status === 'final' ? 'done' : ''}" style="--i:${i}">
      <b>${ROUND_EMOJI[r]}</b><span>${esc(roundName(r))}</span></span>`).join('<i class="sb-track-line"></i>')}</div>`;
  }
  // The bowl, with a paper slip for every word still in it (up to 24 drawn).
  function bowl(left, total, cls) {
    const slips = Math.min(left, 24);
    return `<div class="sb-bowl ${cls || ''}">
      <div class="sb-slips">${Array.from({ length: slips }, (_, i) => `<i style="--x:${(i * 37) % 100};--r:${((i * 53) % 60) - 30}deg;--y:${(i * 17) % 40};--i:${i}"></i>`).join('')}</div>
      <div class="sb-bowl-body"><span class="sb-bowl-n">${num(left)}</span><small>${esc(t('sb.bowlOf', { of: num(total) }))}</small></div>
    </div>`;
  }
  function teamScores(g, vertical) {
    const best = Math.max(...g.teams.map(x => g.scores[x.id]));
    return `<div class="pm-scores ${vertical ? 'vertical' : ''}">${g.teams.map(tm => `<div class="pm-score team-${tm.id} ${g.team === tm.id && g.status !== 'final' ? 'acting' : ''} ${best > 0 && g.scores[tm.id] === best ? 'lead' : ''}">
      ${UI.teamBadge(tm.id)}<b>${num(g.scores[tm.id])}</b></div>`).join('')}</div>`;
  }
  function ruleBanner(g, big) {
    return `<div class="sb-rule ${big ? 'big' : ''} r-${g.round}">
      <span class="sb-rule-emoji">${ROUND_EMOJI[g.round] || ''}</span>
      <div><p class="eyebrow">${esc(t('sb.roundN', { n: num(g.roundIdx + 1), of: num(g.settings.rounds.length) }))}</p>
      <h2>${esc(roundName(g.round))}</h2><p class="sb-rule-text">${esc(roundRule(g.round))}</p></div></div>`;
  }
  function turnList(g) {
    const got = g.turnLog.filter(e => e.result === 'correct');
    const other = g.turnLog.filter(e => e.result !== 'correct');
    return `<div class="pm-turnlist">${got.map((e, i) => `<div class="pm-tw correct" style="--i:${i}"><span>✅</span><b dir="auto">${esc(e.text || '')}</b></div>`).join('')
      || `<p class="muted">${esc(t('sb.noneThisTurn'))}</p>`}${other.length ? `<p class="muted small sb-passes">${other.map(e => RESULT_ICON[e.result]).join(' ')}</p>` : ''}</div>`;
  }
  function roundTable(g) {
    return `<table class="sb-table"><thead><tr><th></th>${g.settings.rounds.map((r, i) => `<th class="${i === g.roundIdx ? 'cur' : ''}">${ROUND_EMOJI[r]}</th>`).join('')}<th>Σ</th></tr></thead>
      <tbody>${g.teams.map(tm => `<tr><td>${UI.teamBadge(tm.id)}</td>${g.settings.rounds.map((r, i) => `<td class="${i === g.roundIdx ? 'cur' : ''}">${i <= g.roundIdx || g.status === 'final' ? num((g.roundScores[i] || {})[tm.id] || 0) : '–'}</td>`).join('')}<td><b>${num(g.scores[tm.id])}</b></td></tr>`).join('')}</tbody></table>`;
  }
  function awardsHtml(g) {
    const a = g.awards || {};
    const list = Hub.lang === 'fa' ? '، ' : ', ';
    return [
      a.mvp ? `<span class="dr-award">🌟 <b>${esc(t('sb.mvp'))}</b> ${esc(a.mvp.names.join(list))} <small>${esc(t('sb.wordsN', { n: num(a.mvp.n) }))}</small></span>` : '',
      a.fastest ? `<span class="dr-award">⚡ <b>${esc(t('sb.fastest'))}</b> ${esc(a.fastest.name)} <small><bdi dir="auto">${esc(a.fastest.text)}</bdi> ${esc(t('sb.inSec', { n: num(a.fastest.s) }))}</small></span>` : '',
      a.toughest ? `<span class="dr-award">🥵 <b>${esc(t('sb.toughest'))}</b> <bdi dir="auto">${esc(a.toughest.text)}</bdi> <small>${esc(t('sb.secTotal', { n: num(a.toughest.s) }))}${a.toughest.by ? ` ${Hub.SEP} ✍️ ${esc(a.toughest.by)}` : ''}</small></span>` : '',
    ].join('');
  }

  // =============== TV ===============
  let lastGot = -1;
  const tv = {
    mount(root) { root.innerHTML = '<div class="sb-tv" id="sb-tv"></div>'; },
    update(s) {
      const g = s.game;
      const el = document.getElementById('sb-tv');
      const st = g.status;
      if (st === 'lobby') {
        Hub.screen(el, 'lobby' + Hub.lang + JSON.stringify([g.teams, g.settings]), () => UI.tvLobby('salad', `
          <div class="gp-lobby-teams">${g.teams.map(tm => `<div class="gp-lt team-${tm.id}">${UI.teamBadge(tm.id)}<div>${tm.members.map(m => `<span class="who-chip">${avatar(m.name)}<span>${esc(m.name)}</span></span>`).join('') || '<span class="muted">—</span>'}</div></div>`).join('')}</div>
          ${roundTrack(g)}
          <p class="lobby-meta">⏱ ${num(g.settings.seconds)}″ ${Hub.SEP} ⏭ ${esc(t('sb.passesN', { n: num(g.settings.passes) }))} ${Hub.SEP} ✍️ ${esc(t('sb.wordsEach', { n: num(g.settings.wordsEach) }))}</p>`,
          `<div class="sb-lobby-bowl" id="sb-lobby-bowl"></div>`));
        const lb = document.getElementById('sb-lobby-bowl');
        const k = JSON.stringify([g.writers, g.bowlTotal]) + Hub.lang;
        if (lb && lb.dataset.k !== k) {
          lb.dataset.k = k;
          lb.innerHTML = `${bowl(g.bowlTotal, g.bowlTotal, 'small')}
            <div class="sb-writers">${g.writers.map(w => `<span class="sb-writer ${w.n >= g.settings.wordsEach ? 'full' : ''}">${avatar(w.name)}<bdi>${esc(w.name)}</bdi><em dir="ltr">${w.n >= g.settings.wordsEach ? '✓' : `${num(w.n)}/${num(g.settings.wordsEach)}`}</em></span>`).join('')}</div>`;
          if (Number(lb.dataset.n || 0) < g.bowlTotal) Hub.sfx.pop();
          lb.dataset.n = g.bowlTotal;
        }
        UI.renderWho(el.querySelector('[data-who]'), s.players);
        return;
      }
      if (st === 'ready') {
        Hub.screen(el, 'ready' + g.turnSeq + (g.giver ? g.giver.id : '') + Hub.lang, `<div class="sb-ready team-${g.team}">
          ${roundTrack(g)}
          <div class="sb-ready-main">
            <div class="pm-spot">
              <div class="pm-spot-light"></div>
              ${avatar(g.giver ? g.giver.name : '?', 'pm-actor-av')}
              <p class="eyebrow">${UI.teamBadge(g.team)}</p>
              <h1>${esc(t('sb.isUp', { name: g.giver ? g.giver.name : '?' }))}</h1>
              ${g.carried ? `<p class="sb-carry">⏩ ${esc(t('sb.carried', { n: num(g.turnSeconds) }))}</p>` : `<p>${esc(t('sb.pressStart'))}</p>`}
            </div>
            ${ruleBanner(g, true)}
          </div>
          ${teamScores(g)}
        </div>`);
        return;
      }
      if (st === 'playing') {
        const fresh = Hub.screen(el, 'play' + g.turnSeq + Hub.lang, `<div class="sb-play team-${g.team}">
          <section class="sb-play-main">
            ${ruleBanner(g)}
            <div class="sb-play-center">
              <div class="sb-bowl-wrap" id="sb-bowl"></div>
              <div class="sb-giver">${avatar(g.giver ? g.giver.name : '', 'sb-giver-av')}<b>${esc(g.giver ? g.giver.name : '')}</b>${UI.teamBadge(g.team)}</div>
            </div>
            <div class="sb-flags" id="sb-flags"></div>
          </section>
          <aside class="pm-act-side">
            ${Hub.ring(g.endsAt, g.turnSeconds, 'pm-ring sb-ring')}
            <div class="pm-count"><span id="sb-count">0</span><small>${esc(t('sb.gotThisTurn'))}</small></div>
            <div class="pm-dots" id="sb-dots"></div>
            <div id="sb-scores"></div>
          </aside></div>`);
        if (fresh) lastGot = -1;
        el.querySelector('.sb-ring').dataset.ends = g.endsAt;
        const b = document.getElementById('sb-bowl');
        if (b.dataset.k !== String(g.left)) { b.dataset.k = String(g.left); b.innerHTML = bowl(g.left, g.bowlSize); }
        const count = document.getElementById('sb-count');
        count.textContent = num(g.gotThisTurn);
        if (g.gotThisTurn !== lastGot) {
          if (lastGot >= 0 && g.gotThisTurn > lastGot) { count.classList.remove('bump'); void count.offsetWidth; count.classList.add('bump'); }
          lastGot = g.gotThisTurn;
        }
        document.getElementById('sb-dots').innerHTML = g.turnLog.map(e => `<i class="${e.result === 'correct' ? 'correct' : 'skip'}">${RESULT_ICON[e.result]}</i>`).join('');
        Hub.screen(document.getElementById('sb-scores'), JSON.stringify(g.scores), teamScores(g, true));
        Hub.screen(document.getElementById('sb-flags'), g.flags.join('|'), g.flags.map(n => `<span class="sb-flag">🚩 ${esc(t('sb.flagBy', { name: n }))}</span>`).join(''));
        return;
      }
      if (st === 'turnEnd') {
        if (Hub.screen(el, 'end' + g.turnSeq + Hub.lang, `<div class="pm-end team-${g.team}">
          <h1>⌛ ${esc(t('sb.timeUp'))}</h1>
          <p class="pm-end-sum">${UI.teamBadge(g.team)} <b>${Hub.signed(g.gotThisTurn)}</b></p>
          ${turnList(g)}
          <div class="sb-end-row">${bowl(g.left, g.bowlSize, 'small')}${teamScores(g)}</div>
        </div>`)) Hub.sfx.fanfare();
        return;
      }
      if (st === 'roundEnd') {
        const last = g.roundIdx >= g.settings.rounds.length - 1;
        const next = g.settings.rounds[g.roundIdx + 1];
        if (Hub.screen(el, 'rend' + g.roundIdx + Hub.lang, `<div class="sb-rend">
          <div class="sb-empty-bowl">🥣</div>
          <h1>${esc(t('sb.bowlEmpty'))}</h1>
          <p class="sb-rend-sub">${esc(t(last ? 'sb.allRoundsDone' : 'sb.roundDone', { n: num(g.roundIdx + 1) }))}</p>
          ${roundTable(g)}
          ${!last && next ? `<div class="sb-next-rule"><span>${esc(t('sb.nextUp'))}</span>
            <div class="sb-rule big r-${next}"><span class="sb-rule-emoji">${ROUND_EMOJI[next]}</span><div><h2>${esc(roundName(next))}</h2><p class="sb-rule-text">${esc(roundRule(next))}</p></div></div></div>` : ''}
          ${g.carry ? `<p class="sb-carry">⏩ ${esc(t('sb.carryNext', { name: g.carry.name, n: num(g.carry.seconds) }))}</p>` : ''}
        </div>`)) { Hub.sfx.fanfare(); Hub.confetti(60); }
        return;
      }
      if (st === 'final') {
        if (Hub.screen(el, 'final' + Hub.lang, () => {
          const ranked = g.teams.slice().sort((a, b) => g.scores[b.id] - g.scores[a.id]);
          const best = g.scores[ranked[0].id];
          const max = Math.max(1, best);
          return `<div class="final-screen pm-final sb-final">
            <p class="eyebrow">${esc(t('core.gameOver'))}</p>
            <h1>🥗 ${esc(ranked.filter(x => g.scores[x.id] === best).map(x => UI.teamName(x.id)).join(' & '))} ${esc(t('pm.win'))}</h1>
            <div class="pm-bars">${ranked.map((tm, i) => `<div class="pm-bar team-${tm.id}" style="--h:${(g.scores[tm.id] / max) * 100}%;--i:${i}">
              <b>${num(g.scores[tm.id])}</b><div class="pm-bar-fill"></div>${UI.teamBadge(tm.id)}
              <div class="pm-bar-members">${tm.members.map(m => avatar(m.name)).join('')}</div></div>`).join('')}</div>
            <div class="dr-awards">${awardsHtml(g)}</div>
          </div>`;
        })) { Hub.confetti(170); Hub.sfx.fanfare(); }
      }
    },
    tick(s) {
      const g = s.game;
      if (g.status !== 'playing' || !g.endsAt) return;
      const left = Hub.secondsLeft(g.endsAt);
      if (left <= 10 && left > 0 && tv._lastTick !== left) { tv._lastTick = left; Hub.sfx.tick(); }
    },
    events: {
      'salad:correct': () => { Hub.sfx.chime(); Hub.flash('rgba(52,211,153,.3)'); },
      'salad:timeUp': () => { Hub.sfx.buzzer(); Hub.stamp(t('sb.timeUp'), 'stop'); },
      'salad:bowlEmpty': () => { Hub.sfx.gong(); Hub.stamp(t('sb.bowlEmptyStamp'), 'gold'); },
      'salad:flag': () => { Hub.sfx.alarm(); },
      'salad:foul': () => { Hub.sfx.buzzer(); Hub.stamp(t('sb.foul'), 'stop'); },
    },
  };

  // =============== phone ===============
  function writePanel(g) {
    const mine = g.myWords || [];
    const full = mine.length >= g.settings.wordsEach;
    return `<div class="sb-write">
      <h3>🥣 ${esc(t('sb.writeTitle', { n: num(mine.length), of: num(g.settings.wordsEach) }))}</h3>
      <p class="muted small">${esc(t('sb.writeSub'))}</p>
      ${full ? `<p class="sb-full">✓ ${esc(t('sb.allIn'))}</p>` : `<div class="pm-write-row"><input type="text" id="sb-input" maxlength="40" dir="auto" autocomplete="off" placeholder="${esc(t('sb.writePh'))}" enterkeyhint="done"><button class="primary" data-sbadd>+</button></div>
      <button class="sb-idea" data-sbidea>💡 ${esc(t('sb.idea'))}</button>`}
      <div class="pm-mywords">${mine.map((w, i) => `<span class="pm-myword"><bdi>${esc(w)}</bdi><button data-sbrm="${i}" aria-label="Remove">✕</button></span>`).join('')}</div>
      <p class="sb-note" id="sb-note"></p></div>`;
  }
  function note(text, cls) {
    const el = document.getElementById('sb-note');
    if (!el) return;
    el.textContent = text;
    el.className = 'sb-note show ' + (cls || '');
  }

  const player = {
    mount(root) {
      root.innerHTML = '<div class="pm-ph sb-ph" id="sb-ph"></div>';
      const add = () => {
        const input = document.getElementById('sb-input');
        if (!input || !input.value.trim()) return;
        Hub.emit('player:salad:addWord', { text: input.value });
        input.value = '';
        Hub.vibrate(15);
      };
      root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'sb-input') add(); });
      root.addEventListener('click', (e) => {
        if (e.target.closest('[data-sbadd]')) { add(); return; }
        if (e.target.closest('[data-sbidea]')) { Hub.emit('player:salad:idea'); return; }
        const rm = e.target.closest('[data-sbrm]');
        if (rm) { Hub.emit('player:salad:removeWord', { index: Number(rm.dataset.sbrm) }); return; }
        const b = e.target.closest('[data-sb]');
        if (!b || b.disabled) return;
        Hub.emit(`player:salad:${b.dataset.sb}`);
        Hub.vibrate(b.dataset.sb === 'correct' ? [40, 30, 80] : 30);
        if (b.dataset.sb === 'flag') { b.disabled = true; setTimeout(() => { b.disabled = false; }, 4000); return; }
        // Brief lock so a double tap doesn't burn the next word.
        b.disabled = true;
        setTimeout(() => { b.disabled = false; }, 650);
      });
    },
    update(s) {
      const g = s.game;
      const el = document.getElementById('sb-ph');
      const st = g.status;
      const me = Hub.myId;
      const amGiver = g.giver && g.giver.id === me;
      const myBadge = g.myTeam ? `<div class="ph-team">${esc(t('gp.youreOn'))} ${UI.teamBadge(g.myTeam)}</div>` : '';
      const mine = g.myTeam && g.myTeam === g.team;
      if (st === 'lobby') {
        // Keep what's being typed: only rebuild when the list itself changes.
        const typing = document.getElementById('sb-input');
        const draft = typing ? typing.value : '';
        const hadFocus = typing && document.activeElement === typing;
        if (Hub.screen(el, 'lobby' + Hub.lang + g.myTeam + JSON.stringify([g.myWords, g.settings.wordsEach, g.settings.rounds]), UI.phoneLobby('salad', myBadge + writePanel(g) + roundTrack(g)))) {
          const i2 = document.getElementById('sb-input');
          if (i2 && draft) i2.value = draft;
          if (i2 && hadFocus) i2.focus(); // keep the keyboard up while adding words
        }
        return;
      }
      if (st === 'final') {
        const best = Math.max(...g.teams.map(x => g.scores[x.id]));
        const won = g.myTeam && g.scores[g.myTeam] === best;
        Hub.screen(el, 'final' + Hub.lang, `<div class="ph-result"><div class="big-rank">${won ? '🏆' : '🥗'}</div>
          <h1>${esc(won ? t('pm.youWon') : t('pm.goodGame'))}</h1>${teamScores(g)}
          <div class="dr-awards ph">${awardsHtml(g)}</div>
          <p class="lobby-wait"><span class="dots"><i></i><i></i><i></i></span> ${esc(t('core.waitHost'))}</p></div>`);
        return;
      }
      if (st === 'ready') {
        if (amGiver) {
          if (Hub.screen(el, 'ready-me' + g.turnSeq + Hub.lang, `<div class="pm-ph-ready me">
            <div class="gp-big-ico">🥣</div><h1>${esc(t('sb.yourTurn'))}</h1>
            ${ruleBanner(g)}
            ${g.carried ? `<p class="sb-carry">⏩ ${esc(t('sb.carriedYou', { n: num(g.turnSeconds) }))}</p>` : ''}
            <button class="primary pm-go" data-sb="go">▶ ${esc(t('pm.start'))}</button></div>`)) Hub.vibrate([100, 50, 100]);
        } else {
          Hub.screen(el, 'ready' + g.turnSeq + mine + Hub.lang, `<div class="pm-ph-ready">${myBadge}
            <div class="gp-big-ico">${mine ? '🗣️' : '🤫'}</div>
            <h2>${esc(t(mine ? 'sb.getReady' : 'sb.otherTeam', { name: g.giver ? g.giver.name : '?', team: UI.teamName(g.team) }))}</h2>
            ${ruleBanner(g)}</div>`);
        }
        return;
      }
      if (st === 'playing') {
        if (amGiver) {
          Hub.screen(el, 'play-me' + g.turnSeq + Hub.lang, `<div class="pm-ph-act">
            <div class="pm-ph-top"><span class="pm-ph-time" data-ends="${g.endsAt}"></span><span class="sb-chip">${ROUND_EMOJI[g.round]} ${esc(roundName(g.round))}</span><span class="pm-ph-got">✅ <b id="sb-got"></b></span></div>
            <div class="pm-word-card sb-card" id="sb-word"></div>
            <div class="pm-ph-btns">
              <button class="pm-skip" data-sb="pass" id="sb-pass"></button>
              <button class="pm-correct" data-sb="correct">✅ ${esc(t('pm.gotItBtn'))}</button>
            </div>
            <div class="sb-ph-foot"><button class="sb-undo" data-sb="undo" id="sb-undo">↩ ${esc(t('sb.undo'))}</button><span class="muted small" id="sb-left"></span></div></div>`);
          Hub.screen(document.getElementById('sb-word'), (g.word || '') + g.wordMine, `<span class="pm-wc-cat">${ROUND_EMOJI[g.round]} ${esc(roundRule(g.round))}</span><b dir="auto">${esc(g.word || '')}</b>${g.wordMine ? `<span class="sb-mine">✍️ ${esc(t('sb.youWrote'))}</span>` : ''}`);
          document.getElementById('sb-got').textContent = num(g.gotThisTurn);
          document.getElementById('sb-left').textContent = t('sb.left', { n: num(g.left), of: num(g.bowlSize) });
          const pass = document.getElementById('sb-pass');
          pass.textContent = `⏭ ${t('sb.pass')} (${num(Math.max(0, g.passesLeft))})`;
          if (g.passesLeft <= 0 || g.left < 2) pass.setAttribute('disabled', ''); else if (!pass.dataset.lock) pass.removeAttribute('disabled');
          document.getElementById('sb-undo').hidden = !g.gotThisTurn;
          return;
        }
        if (mine) {
          Hub.screen(el, 'play-team' + g.turnSeq + Hub.lang, `<div class="pm-ph-watch guessing">
            <span class="pm-ph-time big" data-ends="${g.endsAt}"></span>
            <div class="gp-big-ico">🗣️</div><h2>${esc(t('sb.shout'))}</h2>
            ${ruleBanner(g)}
            <p class="pm-ph-got">✅ <b id="sb-got"></b></p></div>`);
          document.getElementById('sb-got').textContent = num(g.gotThisTurn);
          return;
        }
        // The other team: by default no word, just the rule to police and a Foul button.
        const seen = g.settings.rivalsSeeWord;
        Hub.screen(el, 'play-rival' + g.turnSeq + seen + Hub.lang, `<div class="pm-ph-watch watching">
          <span class="pm-ph-time big" data-ends="${g.endsAt}"></span>
          ${seen ? `<p class="eyebrow">${esc(t('sb.theyAreGiving', { name: g.giver ? g.giver.name : '' }))}</p>
          <div class="pm-word-card small" id="sb-word"></div>`
            : `<div class="gp-big-ico">🤫</div><p class="sb-rival-msg">${esc(t('sb.rivalWatch', { name: g.giver ? g.giver.name : '' }))}</p>`}
          <p class="sb-police">${ROUND_EMOJI[g.round]} ${esc(roundRule(g.round))}</p>
          <button class="sb-flag-btn" data-sb="flag">🚩 ${esc(t('sb.flagBtn'))}</button>
          <p class="pm-ph-got">✅ <b id="sb-got"></b></p></div>`);
        if (seen) Hub.screen(document.getElementById('sb-word'), g.word || '', `<b dir="auto">${esc(g.word || '')}</b>`);
        document.getElementById('sb-got').textContent = num(g.gotThisTurn);
        return;
      }
      if (st === 'turnEnd' || st === 'roundEnd') {
        const isEnd = st === 'roundEnd';
        const last = g.roundIdx >= g.settings.rounds.length - 1;
        const next = g.settings.rounds[g.roundIdx + 1];
        Hub.screen(el, st + g.turnSeq + Hub.lang, `<div class="pm-ph-end">
          <h1>${isEnd ? `🥣 ${esc(t('sb.bowlEmpty'))}` : `⌛ ${esc(t('sb.timeUp'))}`}</h1><p class="big-score">${Hub.signed(g.gotThisTurn)}</p>
          ${turnList(g)}
          ${isEnd && !last && next ? `<p class="sb-next-ph">${esc(t('sb.nextUp'))} <b>${ROUND_EMOJI[next]} ${esc(roundName(next))}</b><br><small>${esc(roundRule(next))}</small></p>` : ''}
          ${amGiver ? `<button class="primary pm-go" data-sb="next">${esc(isEnd ? (last ? t('sb.toResults') : t('sb.nextRound')) : t('pm.passOn'))} ▶</button>` : `<p class="lobby-wait"><span class="dots"><i></i><i></i><i></i></span> ${esc(t('pm.waitNext'))}</p>`}
        </div>`);
      }
    },
    events: {
      'salad:timeUp': () => Hub.vibrate([300, 100, 300]),
      'salad:idea': (d) => {
        const input = document.getElementById('sb-input');
        if (input && d && d.text) { input.value = d.text; input.focus(); }
      },
      'salad:dupe': (d) => note(t(d && d.mine ? 'sb.dupeMine' : 'sb.dupe'), 'bad'),
      'salad:foul': () => Hub.vibrate([60, 40, 60]),
    },
  };

  // =============== host ===============
  const host = {
    mount(root) {
      root.innerHTML = '<div class="host-grid" id="sb-host"></div>';
      UI.bindEmits(root);
      UI.bindSettings(root, 'host:salad:settings');
      UI.bindTeamEditor(root, 'salad');
      root.addEventListener('click', (e) => {
        const r = e.target.closest('[data-sbround]');
        if (!r) return;
        const all = Hub.state.game.roundsAll;
        const cur = Hub.state.game.settings.rounds.slice();
        const i = cur.indexOf(r.dataset.sbround);
        if (i >= 0) { if (cur.length > 1) cur.splice(i, 1); } else cur.push(r.dataset.sbround);
        Hub.emit('host:salad:settings', { rounds: all.filter(x => cur.includes(x)) });
      });
    },
    update(s) {
      const g = s.game;
      const el = document.getElementById('sb-host');
      const st = g.status;
      if (st === 'lobby' || st === 'final') {
        const teamsOk = g.teams.filter(x => x.members.length).length >= 2;
        // Words arriving from the phones only touch the bowl line below, so a
        // settings field being typed into isn't rebuilt under the host's finger.
        Hub.screen(el, 'lobby' + st + JSON.stringify([g.settings, g.teams, g.scores]), `<section class="h-card span2 h-hero">
            <h2>${st === 'final' ? '🏆 Game over' : '🥗 Salad Bowl'}</h2>
            <p class="muted small">Everyone writes words on their phone into one shared bowl (famous people, films, things — anything). Teams take turns: the clue-giver's phone shows one word at a time, their team guesses, the other teams see the word so they can flag a foul. The bowl is played <b>once per round, with a harder rule each round</b>. When the bowl runs dry mid-turn, that giver keeps their leftover seconds for the next round.</p>
            ${st === 'final' ? `${teamScores(g)}<div class="dr-awards">${awardsHtml(g)}</div>` : ''}
            <div class="h-btns"><button class="primary big-btn" id="sb-start" data-emit="host:salad:start">${st === 'final' ? 'Play again ▶' : 'Start ▶'}</button>
            <button data-emit="host:salad:shuffle" ${st === 'lobby' ? '' : 'disabled'}>🔀 Shuffle teams</button>
            <button class="danger" data-emit="host:salad:clearWords" data-confirm="Tap again — empties the bowl">🧹 Empty the bowl</button></div>
            <div id="sb-host-bowl"></div>
          </section>
          <section class="h-card"><h2>Teams <span class="muted small">tap a name to switch team</span></h2>${UI.teamEditor(g.teams, 'salad')}</section>
          <section class="h-card"><h2>Settings</h2>
            <div class="h-fields">
              ${UI.hostField('Words per player', UI.numberInput('wordsEach', g.settings.wordsEach, 2, 8))}
              ${UI.hostField('Seconds per turn', UI.numberInput('seconds', g.settings.seconds, 20, 180, 5))}
              ${UI.hostField('Passes per turn', UI.numberInput('passes', g.settings.passes, 0, 5))}
              ${UI.hostField('Teams', UI.numberInput('teamCount', g.settings.teamCount, 2, 4))}
              ${UI.hostField('Extra words from the app', UI.numberInput('bankWords', g.settings.bankWords, 0, 40, 5), 'Tops up the bowl (follows the TV language)')}
            </div>
            ${UI.toggle('rivalsSeeWord', g.settings.rivalsSeeWord, '👀 The other team sees the word', 'Off: only the clue-giver has the word. On: the other team sees it too, to catch fouls (but anyone could just read it out)')}
            ${UI.toggle('carryOver', g.settings.carryOver, '⏩ Leftover time carries over', 'When the bowl runs dry mid-turn, the same giver starts the next round with the seconds they had left')}
            <h3>Rounds <span class="muted small">(in this order, tap to switch on/off)</span></h3>
            <div class="cat-picker">${g.roundsAll.map(r => `<button class="cat-pick ${g.settings.rounds.includes(r) ? 'on' : ''}" data-sbround="${r}">${ROUND_EMOJI[r]} ${esc(HUB_STRINGS.en[`sb.round.${r}`])} <span class="fa-name">${esc(HUB_STRINGS.fa[`sb.round.${r}`])}</span></button>`).join('')}</div>
            <p class="muted small">${g.settings.rounds.map((r, i) => `${i + 1}. ${esc(HUB_STRINGS.en[`sb.round.${r}`])}: ${esc(HUB_STRINGS.en[`sb.rule.${r}`])}`).join('<br>')}</p>
          </section>`);
        UI.syncSettings(el, g.settings);
        document.getElementById('sb-start').disabled = !(teamsOk && g.bowlTotal >= 3);
        Hub.screen(document.getElementById('sb-host-bowl'), JSON.stringify([g.writers, g.bowlTotal, g.writtenCount, teamsOk]), `
          <p class="muted small">🥣 <b>${g.bowlTotal}</b> words in the bowl (${g.writtenCount} written${g.settings.bankWords ? ` + ${g.settings.bankWords} from the app` : ''}).${!teamsOk ? ' Needs two teams with players.' : ''}${g.bowlTotal < 3 ? ' Needs at least 3 words.' : ''}</p>
          <div class="roster">${g.writers.map(w => `<span class="roster-chip">${avatar(w.name)} ${esc(w.name)} <b class="${w.n >= g.settings.wordsEach ? 'sb-ok' : 'muted'}">${w.n}/${g.settings.wordsEach}</b></span>`).join('') || '<span class="muted small">Nobody here yet.</span>'}</div>`);
        return;
      }
      const roundLabel = `Round ${g.roundIdx + 1}/${g.settings.rounds.length}: ${ROUND_EMOJI[g.round]} ${esc(HUB_STRINGS.en[`sb.round.${g.round}`])}`;
      el.innerHTML = `<section class="h-card span2 h-hero">
          ${teamScores(g)}
          <p class="h-status">${roundLabel} · ${UI.teamName(g.team)} · 🥣 ${esc(g.giver ? g.giver.name : '—')}
            ${st === 'playing' ? `· <span data-ends="${g.endsAt}"></span>s left` : ''} · ${g.left}/${g.bowlSize} in the bowl</p>
          ${st === 'playing' ? `<p class="h-secret">🤫 <b dir="auto">${esc(g.word || '')}</b> · ✅ ${g.gotThisTurn} · passes left ${Math.max(0, g.passesLeft)}</p>` : ''}
          ${st === 'playing' && g.flags.length ? `<p class="sb-host-flag">🚩 Foul called by ${g.flags.map(esc).join(', ')} — if they're right, tap <b>Foul</b> (the word goes back in, no point).</p>` : ''}
          ${st === 'ready' && g.carried ? `<p class="muted">⏩ ${esc(g.giver ? g.giver.name : '')} carries over ${g.turnSeconds}s from the last round.</p>` : ''}
          <div class="h-btns">
            ${st === 'ready' ? '<button class="primary" data-emit="host:salad:go">▶ Start the turn</button><button data-emit="host:salad:skipGiver">Pick someone else</button>' : ''}
            ${st === 'playing' ? `<button class="good" data-emit="host:salad:correct">✅ Got it</button><button data-emit="host:salad:pass" ${g.passesLeft > 0 && g.left > 1 ? '' : 'disabled'}>⏭ Pass</button><button data-emit="host:salad:foul">🚩 Foul: put it back</button><button data-emit="host:salad:undo" ${g.gotThisTurn ? '' : 'disabled'}>↩ Undo last ✅</button><button data-emit="host:salad:endTurn">⏹ End turn</button>` : ''}
            ${st === 'turnEnd' ? '<button class="primary" data-emit="host:salad:next">Next team ▶</button>' : ''}
            ${st === 'roundEnd' ? `<button class="primary" data-emit="host:salad:next">${g.roundIdx + 1 >= g.settings.rounds.length ? 'Show final results 🏆' : `Start round ${g.roundIdx + 2} ▶`}</button>` : ''}
            <button class="danger" data-emit="host:salad:end" data-confirm="Tap again to end">End game</button>
          </div>
        </section>
        ${st === 'turnEnd' || st === 'roundEnd' ? `<section class="h-card"><h2>This turn</h2>${turnList(g)}</section><section class="h-card"><h2>Rounds</h2>${roundTable(g)}</section>` : ''}`;
    },
  };

  Hub.register('salad', { tv, player, host });
})();
