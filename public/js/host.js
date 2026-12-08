const socket = io();

// Slow-WiFi mode (game option "Lighter host updates"): the server leaves the
// playlist out of an update when it didn't change, or sends only the changed
// songs (playlistPatch). Rebuild state.playlist here, in the FIRST 'state'
// listener, so every other listener below sees a complete playlist as usual.
// A full list always replaces the copy (a fresh connection gets one).
let hostPlaylist = [];
socket.on('state', (state) => {
  if (Array.isArray(state.playlist)) {
    hostPlaylist = state.playlist;
  } else if (state.playlistPatch && Array.isArray(state.playlistPatch.upsert)) {
    const byId = new Map(state.playlistPatch.upsert.map(s => [s.id, s]));
    hostPlaylist = hostPlaylist.map(s => byId.get(s.id) || s); // a new array, so "did it change" checks still work
  }
  state.playlist = hostPlaylist;
});

// Keep the host's phone/laptop screen on too (see keepawake.js) — arms on the first tap.
const awakePill = document.getElementById('awake-pill');
KeepAwake.onChange = (s) => {
  awakePill.hidden = s !== 'on' && s !== 'failed';
  awakePill.textContent = s === 'on' ? '🔆 screen stays on' : '⚠️ screen may lock — set Auto-Lock to Never';
  awakePill.classList.toggle('gold', s === 'failed');
};
KeepAwake.arm();

// Join-PIN gate (optional — see .env.example's JOIN_PIN). A URL param wins
// over a remembered one, same reasoning as player.js: a freshly-shared link
// should always take precedence over a stale value from a previous game.
let currentPin = new URLSearchParams(location.search).get('pin') || localStorage.getItem('gtm_pin') || '';

// 🌍 Invite links for playing from anywhere (remote-links.js).
if (window.RemoteLinks) RemoteLinks.attach({ socket, mount: document.querySelector('.header-right'), setPin: (p) => { currentPin = p; } });

// fetch() for the /api routes — carries the join PIN (if any) so the server's
// PIN check on /api applies to the host page too.
function apiFetch(url, opts = {}) {
  return fetch(url, { ...opts, headers: { ...(opts.headers || {}), 'x-join-pin': currentPin } });
}

// POST to an /api route with a time limit, one automatic retry if the network
// hiccups, and an error that says WHAT went wrong. The pre-flight and
// broken-video buttons used to show "Could not reach the server" for any
// failure at all — including a slow answer or a reply the page couldn't use —
// which made a real problem impossible to tell from a flaky connection.
async function apiPost(url, timeoutMs = 90000) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await apiFetch(url, { method: 'POST', signal: ctl.signal });
      let data = null;
      try { data = await r.json(); } catch (e) { /* not JSON */ }
      if (!r.ok) return { ok: false, status: r.status, error: (data && data.error) || `the server answered with an error (HTTP ${r.status})` };
      if (!data) return { ok: false, status: r.status, error: 'the server sent a reply the page could not read' };
      return { ok: true, data };
    } catch (e) {
      lastError = e.name === 'AbortError' ? `no answer after ${Math.round(timeoutMs / 1000)} seconds` : (e.message || 'network error');
      if (e.name === 'AbortError') break; // already waited long enough — don't wait again
      await new Promise(res => setTimeout(res, 800));
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: `couldn't reach the server (${lastError}) — check this device is on the same WiFi as the PC and try again` };
}

// Re-registering on every 'connect' (not just once at load) matters because
// Socket.IO fires 'connect' again after any auto-reconnect (network blip,
// screen lock) — without this, a reconnected socket silently stops
// receiving 'state' broadcasts until the page is manually reloaded.
socket.on('connect', () => socket.emit('register', { role: 'host', pin: currentPin }));

const pinGate = document.getElementById('pin-gate');
const hostWrap = document.getElementById('host-wrap');
const pinInput = document.getElementById('pin-input');
const pinError = document.getElementById('pin-error');
const pinSubmitBtn = document.getElementById('pin-submit-btn');

function unlockGate() {
  if (currentPin) localStorage.setItem('gtm_pin', currentPin);
  pinGate.hidden = true;
  const wasHidden = hostWrap.hidden;
  hostWrap.hidden = false;
  // The game-options list's expand height is measured at load, while this
  // whole panel is still display:none behind the gate — which reads as 0px
  // and leaves the list looking empty. Re-measure once it's actually shown.
  if (wasHidden && !optionsCollapsed && !document.body.classList.contains('mc-mode')) {
    optionsListEl.style.maxHeight = measureOptionsHeight() + 'px';
  }
}
// A 'state' broadcast only ever reaches this socket once the server has
// actually joined it to the 'host' room (see server.js's register handler)
// — so receiving one at all is proof the PIN (or lack of one) was accepted.
socket.on('state', unlockGate);

// A wrong/missing PIN means that join never happened — bounce to (or stay
// on) the gate screen instead of leaving a blank control panel that will
// never receive a single update.
socket.on('registerError', () => {
  localStorage.removeItem('gtm_pin');
  currentPin = '';
  hostWrap.hidden = true;
  pinGate.hidden = false;
  pinError.textContent = 'Incorrect PIN — try again.';
  pinInput.focus();
});

pinSubmitBtn.addEventListener('click', () => {
  const val = pinInput.value.trim();
  if (!val) return;
  currentPin = val;
  pinError.textContent = '';
  socket.emit('register', { role: 'host', pin: currentPin });
});
pinInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') pinSubmitBtn.click(); });

const connPill = document.getElementById('conn-pill');
const roundStatusPill = document.getElementById('round-status-pill');
const playbackPill = document.getElementById('playback-pill');
const openYoutubeFallbackBtn = document.getElementById('open-youtube-fallback-btn');
const findReplacementLiveBtn = document.getElementById('find-replacement-live-btn');
const findReplacementLiveResult = document.getElementById('find-replacement-live-result');
const timerPill = document.getElementById('timer-pill');
const autoAdvancePill = document.getElementById('auto-advance-pill');
const autoAdvanceInput = document.getElementById('auto-advance-input');
const currentSongInfo = document.getElementById('current-song-info');
const buzzOrderList = document.getElementById('buzz-order-list');
const playlistList = document.getElementById('playlist-list');
const hostScoreboard = document.getElementById('host-scoreboard');
const addError = document.getElementById('add-error');
const importInput = document.getElementById('import-input');
const importCategoryInput = document.getElementById('import-category-input');
const importBtn = document.getElementById('import-btn');
const importStatus = document.getElementById('import-status');
const timerInput = document.getElementById('timer-input');
const snippetRow = document.getElementById('snippet-row');
const snippetInput = document.getElementById('snippet-input');
const snippetPill = document.getElementById('snippet-pill');
const startOffsetRow = document.getElementById('start-offset-row');
const startOffsetInput = document.getElementById('start-offset-input');
const startOffsetPill = document.getElementById('start-offset-pill');
const gameLimitInputs = document.getElementById('game-limit-inputs');
const scoreLimitInput = document.getElementById('score-limit-input');
const roundLimitInput = document.getElementById('round-limit-input');
const prevSongBtn = document.getElementById('prev-song-btn');
const nextSongBtn = document.getElementById('next-song-btn');
const categoryFilterEl = document.getElementById('category-filter');
const decadeFilterEl = document.getElementById('decade-filter');
const difficultyFilterEl = document.getElementById('difficulty-filter');
const playPoolHintEl = document.getElementById('play-pool-hint');
const playlistMoreEl = document.getElementById('playlist-more');
const playlistMoreBtn = document.getElementById('playlist-more-btn');
const playlistMoreCountEl = document.getElementById('playlist-more-count');
const playlistSearchInput = document.getElementById('playlist-search');
const checkPlaylistBtn = document.getElementById('check-playlist-btn');
const checkPlaylistStatus = document.getElementById('check-playlist-status');
const brokenVideosList = document.getElementById('broken-videos-list');
const addSongCard = document.getElementById('add-song-card');
const addSongCollapsedHint = document.getElementById('add-song-collapsed-hint');
const mysteryPill = document.getElementById('mystery-pill');
const wagerPill = document.getElementById('wager-pill');
const gameLimitPill = document.getElementById('game-limit-pill');
const pauseBtn = document.getElementById('pause-btn');
const pausedPill = document.getElementById('paused-pill');
const categoryVoteCard = document.getElementById('category-vote-card');
const voteSetupEl = document.getElementById('vote-setup');
const voteCategoryChecksEl = document.getElementById('vote-category-checks');
const voteTimerInput = document.getElementById('vote-timer-input');
const startVoteBtn = document.getElementById('start-vote-btn');
const voteStatusEl = document.getElementById('vote-status');
const voteLiveEl = document.getElementById('vote-live');
const voteCountdownEl = document.getElementById('vote-countdown');
const voteTallyEl = document.getElementById('vote-tally');
const voteResultEl = document.getElementById('vote-result');
const voteWinnerTextEl = document.getElementById('vote-winner-text');
const setlistPresetsCard = document.getElementById('setlist-presets-card');
const presetNameInput = document.getElementById('preset-name-input');
const savePresetBtn = document.getElementById('save-preset-btn');
const presetList = document.getElementById('preset-list');
const actionLogCard = document.getElementById('action-log-card');
const actionLogList = document.getElementById('action-log-list');
const clearActionLogBtn = document.getElementById('clear-action-log-btn');
const preflightCard = document.getElementById('preflight-card');
const preflightBtn = document.getElementById('preflight-btn');
const preflightResults = document.getElementById('preflight-results');

let latestState = null;
let categoryFilter = 'All';
let decadeFilter = 'All';
let difficultyFilter = 'All';
let searchQuery = '';
let showAllGenres = false;
// A big playlist (1000+ songs) is far too many rows to rebuild on every
// state broadcast, so only the first PAGE_SIZE matches render at a time —
// "Show more" adds another page. Reset whenever the filters/search change.
const PAGE_SIZE = 100;
let renderLimit = PAGE_SIZE;

// The filter chips also decide what Play next / auto-advance draw from (see
// server.js matchesPlayFilter) — so every change is sent to the server, not
// just applied to this page's own list.
function currentPlayFilter() {
  return {
    category: categoryFilter === 'All' ? '' : categoryFilter,
    decade: decadeFilter === 'All' ? '' : decadeFilter,
    difficulty: difficultyFilter === 'All' ? '' : difficultyFilter,
  };
}
function setFilters(patch) {
  if ('category' in patch) categoryFilter = patch.category;
  if ('decade' in patch) decadeFilter = patch.decade;
  if ('difficulty' in patch) difficultyFilter = patch.difficulty;
  renderLimit = PAGE_SIZE;
  socket.emit('host:setPlayFilter', currentPlayFilter());
  renderFilters(latestState);
  renderPlaylist(latestState);
}
// Adopt the server's filter (first load, or another host device changing it).
function syncFiltersFromState(state) {
  const f = state.playFilter;
  if (!f) return;
  categoryFilter = f.category || 'All';
  decadeFilter = f.decade || 'All';
  difficultyFilter = f.difficulty || 'All';
}

// Round-option boxes (timer, snippet, start at): reported to the server whenever they
// change, so auto-advance uses them and the TV preloads the next song at the right
// start point; and adopted from the server, so every host device shows the same.
const roundOptionInputs = [timerInput, snippetInput, startOffsetInput];
roundOptionInputs.forEach(el => el.addEventListener('change', () => {
  socket.emit('host:setNextRoundOptions', {
    timerSeconds: Number(timerInput.value) || 0,
    snippetSeconds: Number(snippetInput.value) || 0,
    startOffsetSeconds: Number(startOffsetInput.value) || 0,
  });
}));
function syncRoundOptionsFromState(state) {
  const o = state.nextRoundOptions;
  if (!o) return;
  const set = (el, v) => { if (document.activeElement !== el) el.value = v; };
  set(timerInput, o.timerSeconds);
  set(snippetInput, o.snippetSeconds);
  set(startOffsetInput, o.startOffsetSeconds);
}

function matchesSearch(s) {
  return !searchQuery || s.title.toLowerCase().includes(searchQuery) || (s.artist || '').toLowerCase().includes(searchQuery)
    || (s.work || '').toLowerCase().includes(searchQuery);
}

playlistSearchInput.addEventListener('input', () => {
  searchQuery = playlistSearchInput.value.trim().toLowerCase();
  renderLimit = PAGE_SIZE;
  renderPlaylist(latestState);
});
playlistMoreBtn.addEventListener('click', () => {
  renderLimit += PAGE_SIZE;
  renderPlaylist(latestState);
});

// ---------- connection status ----------
socket.on('connect', () => { connPill.textContent = 'connected'; connPill.className = 'pill online'; });
socket.on('disconnect', () => { connPill.textContent = 'disconnected'; connPill.className = 'pill offline'; });
roundStatusPill.addEventListener('animationend', () => roundStatusPill.classList.remove('status-flash'));

// ---------- playback status (what the TV's player is *actually* doing) ----------
function setPlaybackPill(text, cls) {
  playbackPill.hidden = false;
  playbackPill.textContent = text;
  playbackPill.className = 'pill ' + cls;
}

socket.on('addSongWarning', ({ message }) => {
  addError.textContent = message;
  addError.classList.add('warn');
});
// More than one TV page open (see games/tv-screens.js): only one plays sound.
function tvScreensText(t) {
  if (!t || t.count < 2) return '';
  // Screens in other homes (playing from anywhere) each play their own sound.
  if (t.places > 1) return `📺 ${t.count} TV screens in ${t.places} places: each place plays its own sound`;
  return `📺 ${t.count} TV screens open: sound plays on ${t.soundIsKiosk ? 'the kiosk' : 'one'} only`;
}
// A successful add clears the "Checking…" note once the new row arrives.
socket.on('state', (st) => {
  const tvsPill = document.getElementById('tvs-pill');
  const tvsText = tvScreensText(st && st.tvScreens);
  tvsPill.hidden = !tvsText;
  tvsPill.textContent = tvsText;
  if (window.RemoteLinks) RemoteLinks.update(st && st.remote);
  if (addError.textContent === 'Checking the video…' && !addError.classList.contains('warn')) addError.textContent = '';
});

// Auto-search once per distinct error occurrence — saves the host a click
// at exactly the moment it matters most (a song just failed mid-party),
// without silently re-spending quota on every repeated error event for the
// same song (onError/onStateChange can both fire for one real failure).
let lastAutoSearchedErrorSongId = null;
let autoSearchPaused = false; // set once YouTube reports the daily search quota is used up — stop spending requests that can only fail

socket.on('playerStatus', ({ status, message }) => {
  openYoutubeFallbackBtn.hidden = status !== 'error';
  findReplacementLiveBtn.hidden = status !== 'error';
  if (status !== 'error') {
    findReplacementLiveResult.innerHTML = '';
    lastAutoSearchedErrorSongId = null; // a later, separate failure should be free to auto-search again
  }
  if (status === 'error') {
    setPlaybackPill('❌ ' + (message || 'Playback error'), 'error');
    const songId = latestState && latestState.currentSong && latestState.currentSong.id;
    if (songId && lastAutoSearchedErrorSongId !== songId && !autoSearchPaused) {
      lastAutoSearchedErrorSongId = songId;
      runFindReplacement(songId, findReplacementLiveResult);
    }
  }
  else if (status === 'playing') setPlaybackPill('🔊 Playing', 'ok');
  else if (status === 'buffering') setPlaybackPill('⏳ Buffering…', 'pending');
  else if (status === 'paused') setPlaybackPill('⏸ Paused', 'pending');
  else if (status === 'blocked') setPlaybackPill('🔇 TV needs one click to start sound — click its screen once', 'error');
  else if (status === 'unstarted' || status === 'cued') setPlaybackPill('⏳ Loading…', 'pending');
  else playbackPill.hidden = true;
});

openYoutubeFallbackBtn.addEventListener('click', () => socket.emit('host:openOnYoutube'));

// ---------- find a replacement for a non-embeddable video ----------
// Shared by the live "playback error" button and every broken-video scan
// row below — same lookup (/api/find-replacement), same found/apply/dismiss
// UI, just rendered into whichever container element is passed in.
async function runFindReplacement(songId, containerEl) {
  containerEl.innerHTML = '<p class="muted small">🔍 Searching for a replacement…</p>';
  try {
    const r = await apiFetch('/api/find-replacement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: songId }),
    });
    const data = await r.json();
    if (!r.ok) {
      if (data.code === 'quota') autoSearchPaused = true;
      containerEl.innerHTML = `<p class="muted small">${escapeHtml(data.error || 'Search failed.')}</p>`;
      return;
    }
    if (!data.replacement) {
      containerEl.innerHTML = '<p class="muted small">No embeddable copy found.</p>';
      return;
    }
    const { youtubeId, title, channelTitle } = data.replacement;
    containerEl.innerHTML = `
      <div class="replacement-found">
        <span class="info">Found: ${escapeHtml(title)}${channelTitle ? ` — ${escapeHtml(channelTitle)}` : ''}</span>
        <div class="actions">
          <button class="primary" data-apply-replacement>✅ Use this</button>
          <button data-dismiss-replacement>✕</button>
        </div>
      </div>
    `;
    containerEl.querySelector('[data-apply-replacement]').addEventListener('click', () => {
      socket.emit('host:replaceSongVideo', { id: songId, youtubeId });
      containerEl.innerHTML = '<p class="muted small">✅ Swapped in.</p>';
    });
    containerEl.querySelector('[data-dismiss-replacement]').addEventListener('click', () => {
      containerEl.innerHTML = '';
    });
  } catch (e) {
    containerEl.innerHTML = '<p class="muted small">Could not reach the server — try again.</p>';
  }
}

findReplacementLiveBtn.addEventListener('click', () => {
  if (!latestState || !latestState.currentSong) return;
  runFindReplacement(latestState.currentSong.id, findReplacementLiveResult);
});

// ---------- MC mode ----------
// A per-device DISPLAY preference, not a shared game rule — deliberately
// local (localStorage), not state.settings/host:updateSettings, so handing
// a guest a simplified phone doesn't also simplify the primary host's own
// screen elsewhere. Still a toggle right here in the host panel, per the
// ask — it just doesn't sync.
const mcModeToggleBtn = document.getElementById('mc-mode-toggle');
function applyMcMode(on) {
  document.body.classList.toggle('mc-mode', on);
  mcModeToggleBtn.classList.toggle('active', on);
  mcModeToggleBtn.textContent = on ? '🎤 Exit MC Mode' : '🎤 MC Mode';
}
let mcModeOn = false;
try { mcModeOn = localStorage.getItem('gtm_mc_mode') === '1'; } catch (e) { /* private browsing etc — just default off */ }
applyMcMode(mcModeOn);
mcModeToggleBtn.addEventListener('click', () => {
  mcModeOn = !mcModeOn;
  try { localStorage.setItem('gtm_mc_mode', mcModeOn ? '1' : '0'); } catch (e) { /* non-fatal — just won't persist */ }
  applyMcMode(mcModeOn);
  // Turning MC mode off re-reveals #options-card (display: none while MC
  // mode is on collapses its scrollHeight to 0 at measurement time) —
  // re-measure so a stale 0px max-height doesn't hide every option. See
  // applyOptionsCollapse()/measureOptionsHeight() further down this file.
  if (!mcModeOn && !optionsCollapsed) optionsListEl.style.maxHeight = measureOptionsHeight() + 'px';
});

// ---------- language toggle ----------
document.querySelectorAll('#lang-toggle [data-lang]').forEach(btn => {
  btn.addEventListener('click', () => socket.emit('host:setLanguage', btn.dataset.lang));
});

function renderLangToggle(state) {
  document.querySelectorAll('#lang-toggle [data-lang]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.lang === state.language);
  });
}

// ---------- theme toggle ---------- shared with tv/player (host:setTheme,
// mirrors host:setLanguage exactly) — the host's own page follows it too,
// for the same reason MC mode doesn't: unlike MC mode this is a shared
// look for the whole game, not a per-device layout choice.
document.querySelectorAll('#theme-toggle [data-theme]').forEach(btn => {
  btn.addEventListener('click', () => socket.emit('host:setTheme', btn.dataset.theme));
});

function renderThemeToggle(state) {
  const theme = state.theme || 'dark';
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('#theme-toggle [data-theme]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.theme === theme);
  });
}

// ---------- play order ---------- which unplayed song auto-advance/Play
// next picks: sequential (playlist order, same as before this existed) or
// random. Neither ever repeats an already-played song — manually clicking
// Play/Replay on a specific row is the only way to intentionally replay one.
document.querySelectorAll('#play-order-toggle [data-order]').forEach(btn => {
  btn.addEventListener('click', () => socket.emit('host:setPlayOrder', btn.dataset.order));
});

function renderPlayOrderToggle(state) {
  const order = state.playOrder || 'sequential';
  document.querySelectorAll('#play-order-toggle [data-order]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.order === order);
  });
}

document.getElementById('play-next-btn').addEventListener('click', () => {
  const timerSeconds = Number(timerInput.value) || 0;
  const snippetSeconds = Number(snippetInput.value) || 0;
  const startOffsetSeconds = Number(startOffsetInput.value) || 0;
  socket.emit('host:playNext', { timerSeconds, snippetSeconds, startOffsetSeconds });
});

// ---------- join info ----------
fetch('/join-info').then(r => r.json()).then(({ url, mdnsUrl }) => {
  document.getElementById('join-url').textContent = url;
  document.getElementById('qr').src = '/qr.png';
  if (mdnsUrl) document.getElementById('mdns-url').textContent = `or try: ${mdnsUrl}`;
});

// ---------- youtube id parsing ----------
function parseYoutubeId(raw) {
  const input = raw.trim();
  if (/^[\w-]{11}$/.test(input)) return input;
  try {
    const url = new URL(input);
    if (url.hostname.includes('youtu.be')) return url.pathname.slice(1) || null;
    const v = url.searchParams.get('v');
    if (v) return v;
    const m = url.pathname.match(/\/(shorts|embed|live)\/([\w-]{11})/);
    if (m) return m[2];
  } catch (e) { /* not a URL */ }
  return null;
}

// A song the server refused (can't play on the TV, or already in the
// playlist). The form was already cleared on submit, so put the link back —
// the host can swap the URL for a different upload without retyping the rest.
let lastAddAttempt = null;
socket.on('addSongRejected', ({ message }) => {
  addError.textContent = message;
  addError.classList.add('warn');
  if (lastAddAttempt) {
    document.getElementById('yt-input').value = lastAddAttempt.ytRaw;
    document.getElementById('title-input').value = lastAddAttempt.title;
    document.getElementById('artist-input').value = lastAddAttempt.artist;
    document.getElementById('category-input').value = lastAddAttempt.category;
  }
});

document.getElementById('add-song-btn').addEventListener('click', () => {
  const ytRaw = document.getElementById('yt-input').value;
  const title = document.getElementById('title-input').value.trim();
  const artist = document.getElementById('artist-input').value.trim();
  const category = document.getElementById('category-input').value.trim();
  const youtubeId = parseYoutubeId(ytRaw);

  if (!youtubeId) {
    addError.textContent = "Couldn't find a YouTube video ID in that — try pasting the full link.";
    return;
  }
  if (!title) {
    addError.textContent = 'Give the song a title so you can pick it later.';
    return;
  }
  addError.textContent = 'Checking the video…';
  addError.classList.remove('warn');
  lastAddAttempt = { ytRaw, title, artist, category };
  socket.emit('host:addSong', { youtubeId, title, artist, category });
  document.getElementById('yt-input').value = '';
  document.getElementById('title-input').value = '';
  document.getElementById('artist-input').value = '';
  document.getElementById('category-input').value = '';
});

importBtn.addEventListener('click', async () => {
  const url = importInput.value.trim();
  if (!url) return;
  importStatus.textContent = 'Importing…';
  importBtn.disabled = true;
  try {
    const r = await apiFetch('/api/import-playlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await r.json();
    if (!r.ok) {
      importStatus.textContent = data.error || 'Import failed.';
      return;
    }
    const category = importCategoryInput.value.trim();
    const songs = category ? data.songs.map(s => ({ ...s, category })) : data.songs;
    const existingIds = new Set((latestState ? latestState.playlist : []).map(s => s.youtubeId));
    const newCount = songs.filter(s => !existingIds.has(s.youtubeId)).length;
    const dupeCount = songs.length - newCount;
    socket.emit('host:addSongs', songs);
    importStatus.textContent = `Added ${newCount} song${newCount === 1 ? '' : 's'}` +
      (dupeCount ? ` (${dupeCount} already in the playlist)` : '') +
      (data.skipped ? ` (${data.skipped} skipped — not embeddable)` : '') + '.';
    importInput.value = '';
    importCategoryInput.value = '';
  } catch (e) {
    importStatus.textContent = 'Could not reach the server — try again.';
  } finally {
    importBtn.disabled = false;
  }
});

// ---------- check playlist for broken (non-embeddable) videos ----------
checkPlaylistBtn.addEventListener('click', async () => {
  checkPlaylistBtn.disabled = true;
  checkPlaylistStatus.textContent = 'Checking…';
  brokenVideosList.innerHTML = '';
  try {
    const res = await apiPost('/api/check-playlist');
    if (!res.ok) {
      checkPlaylistStatus.textContent = res.error;
      return;
    }
    const data = res.data;
    renderBrokenVideos(data.broken);
    let statusMsg = data.broken.length ? `Found ${data.broken.length} that won't play.` : 'All songs check out.';
    if (data.checkError) statusMsg = `⚠️ ${data.checkError}` + (data.broken.length ? ` (${data.broken.length} confirmed broken so far.)` : '');
    checkPlaylistStatus.textContent = statusMsg;
    checkPlaylistStatus.classList.toggle('warn', !!data.checkError);
  } catch (e) {
    checkPlaylistStatus.textContent = `The check ran, but the page could not show its result (${e.message}).`;
  } finally {
    checkPlaylistBtn.disabled = false;
  }
});

function renderBrokenVideos(broken) {
  if (!broken || !broken.length) {
    brokenVideosList.innerHTML = '';
    return;
  }
  brokenVideosList.innerHTML = `
    <div class="broken-videos">
      <div class="broken-header">
        <strong>❌ ${broken.length} won't play (embedding disabled)</strong>
        <div class="broken-header-actions">
          <button id="find-all-replacements-btn">🔁 Find replacements for all</button>
          <button class="danger" id="remove-all-broken-btn">Remove all</button>
        </div>
      </div>
      ${broken.map(s => `
        <div class="broken-row" data-id="${s.id}">
          <div class="broken-row-main">
            <span class="info">${escapeHtml(s.title)}${s.artist ? ` — ${escapeHtml(s.artist)}` : ''}</span>
            <div class="actions">
              <button data-find-replacement="${s.id}">🔁 Find replacement</button>
              <button class="danger" data-remove-broken="${s.id}">✕</button>
            </div>
          </div>
          <div class="replacement-result" data-replacement-result="${s.id}"></div>
        </div>
      `).join('')}
    </div>
  `;
  brokenVideosList.querySelectorAll('[data-remove-broken]').forEach(btn => {
    btn.addEventListener('click', () => {
      socket.emit('host:removeSong', { id: btn.dataset.removeBroken });
      btn.closest('.broken-row').remove();
      if (!brokenVideosList.querySelector('.broken-row')) brokenVideosList.innerHTML = '';
    });
  });
  brokenVideosList.querySelectorAll('[data-find-replacement]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.findReplacement;
      runFindReplacement(id, brokenVideosList.querySelector(`[data-replacement-result="${id}"]`));
    });
  });
  const removeAllBtn = document.getElementById('remove-all-broken-btn');
  if (removeAllBtn) {
    removeAllBtn.addEventListener('click', () => {
      if (!confirm(`Remove all ${broken.length} broken videos from the playlist?`)) return;
      broken.forEach(s => socket.emit('host:removeSong', { id: s.id }));
      brokenVideosList.innerHTML = '';
      checkPlaylistStatus.textContent = 'Removed.';
    });
  }
  const findAllBtn = document.getElementById('find-all-replacements-btn');
  if (findAllBtn) {
    findAllBtn.addEventListener('click', async () => {
      // Each search is its own YouTube search.list call (~100 quota units,
      // same cost as the single-song button) — worth a clear heads-up before
      // firing N of them at once, especially since quota exhaustion is
      // exactly what can make the scanner itself look unreliable.
      if (!confirm(`Search for replacements for all ${broken.length} broken videos? This uses about ${broken.length * 100} YouTube API quota units (roughly ${broken.length}% of the free daily default).`)) return;
      findAllBtn.disabled = true;
      // Sequential, not concurrent — keeps quota usage visible/predictable
      // one result at a time rather than firing everything at once.
      for (const s of broken) {
        const container = brokenVideosList.querySelector(`[data-replacement-result="${s.id}"]`);
        if (container) await runFindReplacement(s.id, container);
      }
      findAllBtn.disabled = false;
    });
  }
}

// ---------- pre-flight check ----------
preflightBtn.addEventListener('click', async () => {
  preflightBtn.disabled = true;
  preflightResults.innerHTML = '<p class="muted small">Checking…</p>';
  try {
    const res = await apiPost('/api/preflight');
    if (!res.ok) {
      preflightResults.innerHTML = `<p class="preflight-verdict bad">⚠️ Pre-flight check failed</p><p class="muted small">${escapeHtml(res.error)}</p>`;
      return;
    }
    const data = res.data;
    preflightResults.innerHTML = `
      <p class="preflight-verdict ${data.ready ? 'ok' : 'bad'}">${data.ready ? '✅ Ready to go!' : '⚠️ Not quite ready'}</p>
      <ul class="preflight-checks">
        ${data.checks.map(c => `
          <li class="${c.ok === true ? 'ok' : c.ok === false ? 'bad' : 'skip'}">
            <span class="icon">${c.ok === true ? '✅' : c.ok === false ? '❌' : '➖'}</span>
            <span>${escapeHtml(c.label)} — <span class="muted small">${escapeHtml(c.detail)}</span></span>
          </li>
        `).join('')}
      </ul>
    `;
  } catch (e) {
    preflightResults.innerHTML = `<p class="muted small">The check ran, but the page could not show its result (${escapeHtml(e.message)}).</p>`;
  } finally {
    preflightBtn.disabled = false;
  }
});

// ---------- round controls ----------

// Shared by the playlist's own Play/wager-start buttons and the Next/
// Previous buttons below — one place reading the round-start options
// (round timer, snippet length, start offset) currently set in the inputs,
// so all four ways to start a round apply them consistently.
function startRoundWithCurrentOptions(id, wagerPlayerId) {
  const timerSeconds = Number(timerInput.value) || 0;
  const snippetSeconds = Number(snippetInput.value) || 0;
  const startOffsetSeconds = Number(startOffsetInput.value) || 0;
  const payload = { id, timerSeconds, snippetSeconds, startOffsetSeconds };
  if (wagerPlayerId) payload.wagerPlayerId = wagerPlayerId;
  socket.emit('host:startRound', payload);
}

// Next/Previous: jump to the adjacent song in the list as the host currently
// sees it — the playlist's own order, narrowed by the decade/difficulty/genre
// chips and the search box (not "next unplayed" — this is a quick DJ-style
// skip control tied to the visible list order the host controls via drag-to-
// reorder), same round-start options as the Play button. Wraps around at
// either end. (It used to step through the WHOLE playlist, so with a filter on
// "Next" could jump to a song the filter had hidden.)
// Deliberately never triggers wager mode even for a wager-eligible song —
// that needs the host to explicitly pick who's wagering via its own picker,
// which a quick skip button can't do; it just plays normally instead.
function stepToAdjacentSong(delta) {
  if (!latestState || !latestState.playlist.length) return;
  const visible = latestState.playlist.filter(s => songMatchesFilters(s) && matchesSearch(s));
  if (!visible.length) return;
  const currentId = latestState.currentSong ? latestState.currentSong.id : null;
  const at = visible.findIndex(s => s.id === currentId);
  if (delta > 0) {
    // Next never hands back a song that has already been played this session — it
    // goes to the next UNPLAYED one after the current position (wrapping round).
    // Nothing playing (or the playing song isn't in this filtered list): from the top.
    for (let i = 1; i <= visible.length; i++) {
      const cand = visible[((at === -1 ? -1 : at) + i) % visible.length];
      if (!cand.played) { startRoundWithCurrentOptions(cand.id); return; }
    }
    const label = nextSongBtn.textContent;
    nextSongBtn.textContent = 'No unplayed songs here';
    setTimeout(() => { nextSongBtn.textContent = label; }, 2500);
    return;
  }
  // Previous is a deliberate step back, so it can land on a played song — that is
  // the host choosing to replay it. Nothing playing: start at the bottom of the list.
  const to = at === -1 ? visible.length - 1 : (at - 1 + visible.length) % visible.length;
  startRoundWithCurrentOptions(visible[to].id);
}
prevSongBtn.addEventListener('click', () => stepToAdjacentSong(-1));
nextSongBtn.addEventListener('click', () => stepToAdjacentSong(1));

document.getElementById('reveal-btn').addEventListener('click', () => {
  const autoAdvanceSeconds = Number(autoAdvanceInput.value) || 0;
  socket.emit('host:revealAnswer', { autoAdvanceSeconds });
});
document.getElementById('reset-buzzers-btn').addEventListener('click', () => socket.emit('host:resetBuzzers'));
pauseBtn.addEventListener('click', () => socket.emit('host:togglePause'));
document.getElementById('close-round-btn').addEventListener('click', () => socket.emit('host:closeRound'));
const revealHintBtn = document.getElementById('reveal-hint-btn');
revealHintBtn.addEventListener('click', () => socket.emit('host:revealHintLetter'));
document.getElementById('reset-game-btn').addEventListener('click', () => {
  if (confirm('Reset all scores and mark every song unplayed?')) {
    socket.emit('host:resetGame');
  }
});
document.getElementById('show-results-btn').addEventListener('click', () => socket.emit('host:showResults'));

// ---------- keyboard shortcuts (desktop hosting) ----------
document.addEventListener('keydown', (e) => {
  const el = document.activeElement;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return; // don't hijack typing in search/add-song fields
  // Space/Enter on a focused button or chip is that button's own key, not "reveal";
  // nor while the song editor is open, or when something already handled the key.
  if (e.defaultPrevented || tag === 'BUTTON' || (el.getAttribute && el.getAttribute('role') === 'button')) return;
  if (!document.getElementById('song-edit').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === ' ') {
    e.preventDefault(); // avoid scrolling the page
    document.getElementById('reveal-btn').click();
  } else if (e.key.toLowerCase() === 'r') {
    document.getElementById('reset-buzzers-btn').click();
  } else if (e.key.toLowerCase() === 'c') {
    document.getElementById('close-round-btn').click();
  }
});

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- rendering ----------
let timerInterval = null;
let autoAdvanceInterval = null;

function updateTimerPill(state) {
  if (state.buzzingLocked) {
    timerPill.hidden = false;
    timerPill.textContent = "⏰ Time's up";
    return;
  }
  if (!state.roundTimer) {
    timerPill.hidden = true;
    return;
  }
  const remaining = Math.max(0, Math.ceil((state.roundTimer.endsAt - Date.now()) / 1000));
  timerPill.hidden = false;
  timerPill.textContent = `⏱ ${remaining}s`;
}

function updateAutoAdvancePill(state) {
  if (!state.autoAdvance) {
    autoAdvancePill.hidden = true;
    return;
  }
  const remaining = Math.max(0, Math.ceil((state.autoAdvance.endsAt - Date.now()) / 1000));
  autoAdvancePill.hidden = false;
  autoAdvancePill.textContent = `⏭ Next song in ${remaining}s`;
}

let prevRoundStatus = null;

function renderRound(state) {
  roundStatusPill.textContent = state.roundStatus;
  roundStatusPill.dataset.status = state.roundStatus; // color-codes the pill, see host.css
  if (prevRoundStatus !== null && prevRoundStatus !== state.roundStatus) {
    roundStatusPill.classList.add('status-flash');
  }
  prevRoundStatus = state.roundStatus;

  clearInterval(timerInterval);
  updateTimerPill(state);
  if (state.roundTimer && !state.buzzingLocked) {
    timerInterval = setInterval(() => updateTimerPill(state), 500);
  }

  clearInterval(autoAdvanceInterval);
  updateAutoAdvancePill(state);
  if (state.autoAdvance) {
    autoAdvanceInterval = setInterval(() => updateAutoAdvancePill(state), 500);
  }

  if (state.currentSong) {
    currentSongInfo.innerHTML = `<strong>${escapeHtml(state.currentSong.title)}</strong>` +
      (state.currentSong.artist ? ` — ${escapeHtml(state.currentSong.artist)}` : '') +
      (state.currentSong.work ? ` <span class="muted">· 🎬 ${escapeHtml(state.currentSong.work)}</span>` : '');
    currentSongInfo.classList.remove('muted');
  } else {
    currentSongInfo.textContent = 'No round started — pick a song from the playlist below.';
    currentSongInfo.classList.add('muted');
  }

  // Only appears once the mystery song is actually the one playing — see
  // server.js payloadFor(), which withholds it until then on purpose.
  if (state.mysteryRound) {
    mysteryPill.hidden = false;
    mysteryPill.textContent = `🎭 Mystery Round: ${state.mysteryRound.label}`;
  } else {
    mysteryPill.hidden = true;
  }

  revealHintBtn.hidden = !(state.settings && state.settings.karaokeHint && state.roundStatus === 'playing')
    || (state.mysteryRound && state.mysteryRound.modifier === 'noHint');

  if (state.wager) {
    wagerPill.hidden = false;
    wagerPill.textContent = state.wager.amount == null
      ? `💰 Waiting for ${state.wager.playerName || 'them'} to wager…`
      : `💰 ${state.wager.playerName || 'They'} wagered ${state.wager.amount}`;
  } else {
    wagerPill.hidden = true;
  }

  if (state.snippetSeconds > 0 && (state.roundStatus === 'playing' || state.roundStatus === 'buzzed')) {
    snippetPill.hidden = false;
    snippetPill.textContent = `✂️ Snippet: ${state.snippetSeconds}s`;
  } else {
    snippetPill.hidden = true;
  }

  if (state.startOffsetSeconds > 0 && (state.roundStatus === 'playing' || state.roundStatus === 'buzzed' || state.roundStatus === 'revealed')) {
    startOffsetPill.hidden = false;
    startOffsetPill.textContent = `⏩ Starts at ${state.startOffsetSeconds}s`;
  } else {
    startOffsetPill.hidden = true;
  }

  if (state.settings && state.settings.gameLimit && (state.settings.scoreLimitValue > 0 || state.settings.roundLimitValue > 0)) {
    const bits = [];
    if (state.settings.scoreLimitValue > 0) {
      const highScore = Math.max(0, ...(state.players || []).map(p => p.score));
      bits.push(`🏁 ${highScore}/${state.settings.scoreLimitValue} pts`);
    }
    if (state.settings.roundLimitValue > 0) bits.push(`🎯 round ${state.roundsPlayed || 0}/${state.settings.roundLimitValue}`);
    gameLimitPill.hidden = false;
    gameLimitPill.textContent = bits.join(' · ');
  } else {
    gameLimitPill.hidden = true;
  }

  prevSongBtn.disabled = !state.playlist.length;
  nextSongBtn.disabled = !state.playlist.length;

  pauseBtn.hidden = !(state.settings && state.settings.pauseGame);
  pauseBtn.textContent = state.paused ? '▶ Resume game' : '⏸ Pause game';
  pausedPill.hidden = !state.paused;
  // Freeze every other round control while paused — the whole point is a
  // clean break, not a state where a stray tap can still change anything.
  ['reveal-btn', 'reset-buzzers-btn', 'close-round-btn', 'reveal-hint-btn'].forEach(id => {
    document.getElementById(id).disabled = state.paused;
  });

  // With "Point values per song" on, awarding a correct buzz gives that
  // song's assigned value instead of a flat point — defaults to 1, so this
  // is a no-op when the setting's off or a song has no value set. A wager
  // round overrides this entirely: the award is whatever was risked.
  const songPoints = state.wager && state.wager.amount != null
    ? state.wager.amount
    : (state.currentSong && state.currentSong.points) || 1;
  const lastIdx = state.buzzOrder.length - 1;
  const wagerOn = !!(state.wager && state.wager.amount != null);
  buzzOrderList.innerHTML = state.buzzOrder.map((b, i) => {
    // Only the CURRENT buzz-in (the latest one, still waiting for a verdict)
    // gets the buttons. Earlier buzzers were judged wrong — that is what
    // reopened buzzing — and a judged buzz just shows its verdict.
    const awaitingVerdict = state.roundStatus === 'buzzed' && i === lastIdx && !b.verdict;
    let right;
    if (awaitingVerdict) {
      right = `<div class="actions">
          <button class="good" title="Awards the points${state.settings && state.settings.autoRevealOnCorrect ? ' and reveals the song' : ''}" data-award="${b.id}:${songPoints}" ${state.paused ? 'disabled' : ''}>✅ Correct +${songPoints}</button>
          <button class="danger" data-wrong="${b.id}" ${state.paused ? 'disabled' : ''}>❌ Wrong${wagerOn ? ` −${songPoints}` : (state.settings && state.settings.wrongPenalty ? ' −1' : '')}</button>
        </div>`;
    } else if (b.verdict === 'correct') {
      right = '<span class="verdict-chip ok">✅ Correct</span>';
    } else {
      right = '<span class="verdict-chip bad">❌ Wrong</span>';
    }
    // Steal is off, so a wrong answer doesn't reopen buzzing by itself — say what to do next.
    const hint = state.roundStatus === 'buzzed' && i === lastIdx && b.verdict === 'wrong'
      ? '<div class="verdict-hint muted small">Buzzing stays closed. Reveal the answer, or press Reset buzzers to let the others try.</div>' : '';
    return `
    <div class="buzz-row">
      <div class="buzz-who"><span class="order">#${i + 1}</span>${avatarHtml(b.name)}<span>${escapeHtml(b.name)}</span>${b.tease ? ` <span class="muted small">${escapeHtml(b.tease)}</span>` : ''}</div>
      ${right}
      ${hint}
    </div>`;
  }).join('');

  buzzOrderList.querySelectorAll('[data-award]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [id, delta] = btn.dataset.award.split(':');
      buzzOrderList.querySelectorAll('button').forEach(b => { b.disabled = true; }); // one verdict per buzz — no double-clicks
      socket.emit('host:awardPoint', { id, delta: Number(delta), autoAdvanceSeconds: Number(autoAdvanceInput.value) || 0 });
    });
  });
  buzzOrderList.querySelectorAll('[data-wrong]').forEach(btn => {
    btn.addEventListener('click', () => {
      buzzOrderList.querySelectorAll('button').forEach(b => { b.disabled = true; });
      socket.emit('host:markWrong', { id: btn.dataset.wrong });
    });
  });
}

const DIFFICULTY_LABELS = { easy: '🟢 Easy', medium: '🟡 Medium', hard: '🔴 Hard' };
const DIFFICULTY_ORDER = ['easy', 'medium', 'hard'];
const GENRE_CHIP_LIMIT = 14;

function songMatchesFilters(s, skip) {
  return (skip === 'category' || categoryFilter === 'All' || s.category === categoryFilter)
    && (skip === 'decade' || decadeFilter === 'All' || s.decade === decadeFilter)
    && (skip === 'difficulty' || difficultyFilter === 'All' || s.difficulty === difficultyFilter);
}

// Chip counts are "faceted": each row's counts apply every OTHER active
// filter, so the numbers always say how many songs you'd get by clicking.
function facetCounts(playlist, axis, key) {
  const counts = new Map();
  for (const s of playlist) {
    if (!songMatchesFilters(s, axis)) continue;
    const v = s[key];
    if (v) counts.set(v, (counts.get(v) || 0) + 1);
  }
  return counts;
}

function chipRow(el, attr, items, active, total) {
  const all = [{ value: 'All', label: 'All', count: total }, ...items];
  el.innerHTML = all.map(i => `
    <button class="${i.value === active ? 'active' : ''}" data-${attr}="${escapeHtml(i.value)}">${escapeHtml(i.label)}${i.count != null ? ` <span class="chip-count">${i.count}</span>` : ''}</button>
  `).join('');
  return el;
}

function renderFilters(state) {
  const playlist = state.playlist;
  let reset = false;

  const decades = facetCounts(playlist, 'decade', 'decade');
  const allDecades = [...new Set(playlist.map(s => s.decade).filter(Boolean))].sort();
  if (decadeFilter !== 'All' && !allDecades.includes(decadeFilter)) { decadeFilter = 'All'; reset = true; }
  const decadeTotal = playlist.filter(s => songMatchesFilters(s, 'decade')).length;
  decadeFilterEl.parentElement.hidden = !allDecades.length;
  chipRow(decadeFilterEl, 'decade', allDecades.map(d => ({ value: d, label: d, count: decades.get(d) || 0 })), decadeFilter, decadeTotal)
    .querySelectorAll('[data-decade]').forEach(btn => btn.addEventListener('click', () => setFilters({ decade: btn.dataset.decade })));

  const diffs = facetCounts(playlist, 'difficulty', 'difficulty');
  const diffTotal = playlist.filter(s => songMatchesFilters(s, 'difficulty')).length;
  difficultyFilterEl.parentElement.hidden = !playlist.some(s => s.difficulty);
  chipRow(difficultyFilterEl, 'difficulty', DIFFICULTY_ORDER.map(d => ({ value: d, label: DIFFICULTY_LABELS[d], count: diffs.get(d) || 0 })), difficultyFilter, diffTotal)
    .querySelectorAll('[data-difficulty]').forEach(btn => btn.addEventListener('click', () => setFilters({ difficulty: btn.dataset.difficulty })));

  const cats = facetCounts(playlist, 'category', 'category');
  const allCats = [...new Set(playlist.map(s => s.category).filter(Boolean))];
  if (categoryFilter !== 'All' && !allCats.includes(categoryFilter)) { categoryFilter = 'All'; reset = true; }
  const catTotal = playlist.filter(s => songMatchesFilters(s, 'category')).length;
  categoryFilterEl.parentElement.hidden = !allCats.length;
  // Most-populated genres first; the long tail hides behind "More" so a
  // playlist with dozens of tags doesn't turn into a wall of chips.
  let ranked = allCats.map(c => ({ value: c, label: c, count: cats.get(c) || 0 })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  let hiddenCount = 0;
  if (!showAllGenres && ranked.length > GENRE_CHIP_LIMIT) {
    const kept = ranked.slice(0, GENRE_CHIP_LIMIT);
    const active = ranked.find(i => i.value === categoryFilter);
    if (active && !kept.includes(active)) kept.push(active);
    hiddenCount = ranked.length - kept.length;
    ranked = kept;
  }
  chipRow(categoryFilterEl, 'category', ranked, categoryFilter, catTotal)
    .querySelectorAll('[data-category]').forEach(btn => btn.addEventListener('click', () => setFilters({ category: btn.dataset.category })));
  if (hiddenCount || (showAllGenres && allCats.length > GENRE_CHIP_LIMIT)) {
    const more = document.createElement('button');
    more.className = 'chip-more';
    more.textContent = showAllGenres ? 'Fewer ▴' : `+${hiddenCount} more ▾`;
    more.addEventListener('click', () => { showAllGenres = !showAllGenres; renderFilters(latestState); });
    categoryFilterEl.appendChild(more);
  }

  if (reset) socket.emit('host:setPlayFilter', currentPlayFilter());

  const filtered = categoryFilter !== 'All' || decadeFilter !== 'All' || difficultyFilter !== 'All';
  const pool = playlist.filter(s => !s.played && songMatchesFilters(s)).length;
  const unplayed = playlist.filter(s => !s.played).length;
  playPoolHintEl.hidden = !playlist.length;
  playPoolHintEl.textContent = filtered
    ? `🎯 Play next and auto-advance pick from the ${pool} unplayed song${pool === 1 ? '' : 's'} matching these filters.`
    : `Play next picks from all ${unplayed} unplayed song${unplayed === 1 ? '' : 's'}. Pick a decade, difficulty or genre to narrow it.`;
}

function renderPlaylist(state) {
  snippetRow.hidden = !(state.settings && state.settings.snippetMode);
  startOffsetRow.hidden = !(state.settings && state.settings.startOffset);
  let songs = state.playlist.filter(s => songMatchesFilters(s));
  if (searchQuery) {
    songs = songs.filter(s =>
      s.title.toLowerCase().includes(searchQuery) || (s.artist || '').toLowerCase().includes(searchQuery) || (s.work || '').toLowerCase().includes(searchQuery));
  }
  const totalMatches = songs.length;
  songs = songs.slice(0, renderLimit);
  playlistMoreEl.hidden = totalMatches <= songs.length;
  playlistMoreCountEl.textContent = `Showing ${songs.length} of ${totalMatches}`;
  playlistMoreBtn.textContent = `Show ${Math.min(PAGE_SIZE, totalMatches - songs.length)} more`;
  const pointValuesOn = state.settings && state.settings.pointValues;
  const wagerRoundOn = state.settings && state.settings.wagerRound;
  playlistList.innerHTML = songs.map(song => {
    const isCurrent = state.currentIndex >= 0 && state.playlist[state.currentIndex].id === song.id;
    // A wager-eligible song (with the toggle on) swaps the normal Play
    // button for a "pick who wagers" chooser right in the row — starting it
    // needs a player picked first, there's no plain "just play it" path.
    const showWagerPicker = wagerRoundOn && song.wagerEligible && !isCurrent;
    const playOrWagerControl = showWagerPicker
      ? `<div class="wager-picker" data-wager-picker="${song.id}">
          ${state.players.length
            ? `<select data-wager-select="${song.id}">
                ${state.players.map(p => `<option value="${p.id}">${escapeHtml(p.name)} (${p.score} pts)</option>`).join('')}
              </select>
              <button class="primary" data-wager-start="${song.id}">🎲 Start Daily Double</button>`
            : `<span class="muted small">Need a player to wager first</span>`}
        </div>`
      : `<button class="primary" data-play="${song.id}" ${isCurrent ? 'disabled' : ''}>${song.played ? 'Replay' : 'Play'}</button>`;
    return `
    <div class="playlist-row ${song.played ? 'played' : ''}" data-id="${song.id}">
      <span class="grip" title="Drag to reorder">⠿</span>
      <div class="info">
        <div class="t">${song.id === state.mysterySongId ? '<span class="mystery-badge" title="This game\'s Mystery Round song — modifier stays secret until it plays">🎭</span> ' : ''}${wagerRoundOn && song.wagerEligible ? '<span title="Daily Double eligible">💰</span> ' : ''}${escapeHtml(song.title)}</div>
        <div class="a">${escapeHtml(song.artist || '')}${song.work ? ` <span class="work">· 🎬 ${escapeHtml(song.work)}</span>` : ''}</div>
        <div class="tags">
          ${song.category ? `<span class="cat">${escapeHtml(song.category)}</span>` : ''}
          ${song.decade ? `<span class="cat decade-tag" role="button" tabindex="0" data-edit="${song.id}" title="${song.year ? song.year + ' — c' : 'C'}lick to edit">${escapeHtml(song.decade)}</span>` : `<span class="cat decade-tag missing" role="button" tabindex="0" data-edit="${song.id}" title="No year yet — click to add one">＋ year</span>`}
          <span class="cat diff-tag diff-${song.difficulty || 'none'}" role="button" tabindex="0" data-difficulty-cycle="${song.id}" title="Click to change difficulty">${song.difficulty ? DIFFICULTY_LABELS[song.difficulty] : '＋ difficulty'}</span>
        </div>
      </div>
      <div class="actions">
        ${pointValuesOn ? `<input type="number" class="points-input" min="1" step="1" value="${song.points || 1}" data-points="${song.id}" title="Points this song is worth">` : ''}
        ${wagerRoundOn ? `<button class="wager-toggle ${song.wagerEligible ? 'active' : ''}" data-wager-toggle="${song.id}" title="Mark as Daily Double eligible">💰</button>` : ''}
        ${playOrWagerControl}
        <button class="edit-btn" data-edit="${song.id}" title="Edit title, artist, year, film">✎</button>
        <button class="danger" data-remove="${song.id}">✕</button>
      </div>
    </div>
  `;
  }).join('') || `<p class="muted">${state.playlist.length ? 'No songs match.' : 'No songs yet — add one above.'}</p>`;

  playlistList.querySelectorAll('[data-play]').forEach(btn => {
    btn.addEventListener('click', () => startRoundWithCurrentOptions(btn.dataset.play));
  });
  playlistList.querySelectorAll('[data-difficulty-cycle]').forEach(el => {
    const cycle = () => {
      const song = latestState.playlist.find(s => s.id === el.dataset.difficultyCycle);
      if (!song) return;
      const order = ['', ...DIFFICULTY_ORDER];
      const next = order[(order.indexOf(song.difficulty || '') + 1) % order.length];
      socket.emit('host:setSongDifficulty', { id: song.id, difficulty: next });
    };
    el.addEventListener('click', cycle);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cycle(); } });
  });
  playlistList.querySelectorAll('[data-edit]').forEach(el => {
    el.addEventListener('click', () => openSongEditor(el.dataset.edit));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSongEditor(el.dataset.edit); } });
  });
  playlistList.querySelectorAll('[data-wager-start]').forEach(btn => {
    btn.addEventListener('click', () => {
      const select = playlistList.querySelector(`[data-wager-select="${btn.dataset.wagerStart}"]`);
      if (!select || !select.value) return;
      startRoundWithCurrentOptions(btn.dataset.wagerStart, select.value);
    });
  });
  playlistList.querySelectorAll('[data-wager-toggle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const song = latestState.playlist.find(s => s.id === btn.dataset.wagerToggle);
      socket.emit('host:setWagerEligible', { id: btn.dataset.wagerToggle, eligible: !(song && song.wagerEligible) });
    });
  });
  playlistList.querySelectorAll('[data-remove]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (confirm('Remove this song from the playlist?')) socket.emit('host:removeSong', { id: btn.dataset.remove });
    });
  });
  playlistList.querySelectorAll('[data-points]').forEach(input => {
    input.addEventListener('change', () => {
      socket.emit('host:setSongPoints', { id: input.dataset.points, points: input.value });
    });
  });
}

// ---- ✎ song editor ----
// A dialog outside the playlist (which is rebuilt on every broadcast), so typing
// isn't interrupted. Saves through host:setSongInfo; the new values come back in
// the next state broadcast like any other change.
const songEdit = document.getElementById('song-edit');
const songEditForm = document.getElementById('song-edit-form');
const seField = (id) => document.getElementById(id);
let editingSongId = null;
function seDecadeHint() {
  const y = Number(seField('se-year').value);
  seField('se-decade').textContent = y >= 1900 && y <= 2100 ? `→ ${Math.floor(y / 10) * 10}s` : seField('se-year').value ? 'Year must be 1900–2100' : 'No year: no decade filter';
}
function openSongEditor(id) {
  const song = latestState && latestState.playlist.find(s => s.id === id);
  if (!song) return;
  editingSongId = id;
  seField('se-title').value = song.title || '';
  seField('se-artist').value = song.artist || '';
  seField('se-year').value = song.year || '';
  seField('se-work').value = song.work || '';
  seField('se-video').textContent = `YouTube: ${song.youtubeId}${song.decade && !song.year ? ` · decade ${song.decade} (no exact year)` : ''}`;
  seDecadeHint();
  songEdit.hidden = false;
  seField('se-title').focus();
}
function closeSongEditor() { songEdit.hidden = true; editingSongId = null; }
seField('se-year').addEventListener('input', seDecadeHint);
seField('se-cancel').addEventListener('click', closeSongEditor);
songEdit.addEventListener('click', (e) => { if (e.target === songEdit) closeSongEditor(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !songEdit.hidden) closeSongEditor(); });
songEditForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!editingSongId) return;
  const song = latestState && latestState.playlist.find(s => s.id === editingSongId);
  const yearText = seField('se-year').value.trim();
  const year = Number(yearText);
  if (yearText && !(year >= 1900 && year <= 2100)) { seField('se-year').focus(); return; }
  // Leave the year alone if the song only has a decade and the box was left empty.
  const yearOut = yearText ? year : (song && !song.year && song.decade ? undefined : '');
  socket.emit('host:setSongInfo', {
    id: editingSongId,
    title: seField('se-title').value,
    artist: seField('se-artist').value,
    ...(yearOut === undefined ? {} : { year: yearOut }),
    work: seField('se-work').value,
  });
  closeSongEditor();
});

// ---- drag-to-reorder (mouse + touch, via SortableJS) ----
// Initialized once: renderPlaylist() only replaces playlistList's children
// via innerHTML, and Sortable reads children live, so one instance keeps
// working across every re-render.
//
// Guarded: this loads from a CDN (see host.html), and everything below this
// point in the file — including the socket.on('state', ...) registration
// that drives the entire rest of the page — used to sit after an unguarded
// top-level Sortable.create() call. A blocked/offline CDN threw here and
// silently killed every handler registered after it, taking down the whole
// control panel (playlist, scoreboard, settings, voting — not just
// reordering) over what should have been a purely cosmetic loss. Drag-to-
// reorder degrades gracefully now; nothing else should ever depend on it.
if (typeof Sortable !== 'undefined') {
  Sortable.create(playlistList, {
    handle: '.grip',
    animation: 150,
    delay: 150,
    delayOnTouchOnly: true, // avoids mistaking a scroll-through-the-grip for a drag on touch, no delay added for mouse
    ghostClass: 'sortable-ghost',
    chosenClass: 'sortable-chosen',
    onEnd: (evt) => {
      if (!latestState) return;
      const draggedId = evt.item.dataset.id;
      const rows = [...playlistList.querySelectorAll('.playlist-row')];
      const nextRow = rows[rows.indexOf(evt.item) + 1];
      const anchorId = nextRow ? nextRow.dataset.id : null;

      const ids = latestState.playlist.map(s => s.id);
      const from = ids.indexOf(draggedId);
      if (from === -1) return;
      ids.splice(from, 1);
      const to = anchorId ? ids.indexOf(anchorId) : ids.length;
      ids.splice(to, 0, draggedId);
      socket.emit('host:reorderPlaylist', { ids });
    },
  });
} else {
  console.error('SortableJS failed to load — drag-to-reorder is unavailable, everything else still works.');
}

const prevScores = new Map();

function renderScoreboard(state) {
  // Deliberately NOT sorted by score (unlike the TV/player boards) — this is
  // a control panel the host is actively tapping, not a public leaderboard.
  // Re-sorting on every score change used to shuffle row positions the
  // instant you tapped +1, so a quick second tap (natural when awarding
  // several points fast) could land on whichever player's row had just
  // slid into that screen position, awarding THEM the point instead.
  const players = state.players;
  const teamModeOn = state.settings && state.settings.teamMode;
  hostScoreboard.innerHTML = players.map(p => `
    <div class="score-row">
      <div class="name">
        <span class="avatar-wrap">${avatarHtml(p.name)}<span class="dot ${p.connected ? 'connected' : ''}"></span></span><span class="pname">${escapeHtml(p.name)}</span>
        ${teamModeOn && p.team ? `<span class="team-tag">${escapeHtml(p.team)}</span>` : ''}
      </div>
      <div class="actions">
        <div class="score-adjust">
          <button data-adjust="${p.id}:-1">−</button>
          <span class="pts" data-score-id="${p.id}">${p.score}</span>
          <button data-adjust="${p.id}:1">+</button>
        </div>
        <button class="danger" data-remove-player="${p.id}" title="Remove player">✕</button>
      </div>
    </div>
  `).join('') || '<p class="muted">No one has joined yet.</p>';

  players.forEach(p => {
    const prev = prevScores.get(p.id);
    if (prev !== undefined && prev !== p.score) {
      const el = hostScoreboard.querySelector(`[data-score-id="${p.id}"]`);
      if (el) el.classList.add('score-pulse');
    }
    prevScores.set(p.id, p.score);
  });

  hostScoreboard.querySelectorAll('[data-adjust]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [id, delta] = btn.dataset.adjust.split(':');
      socket.emit('host:awardPoint', { id, delta: Number(delta) });
    });
  });
  hostScoreboard.querySelectorAll('[data-remove-player]').forEach(btn => {
    btn.addEventListener('click', () => {
      const player = state.players.find(p => p.id === btn.dataset.removePlayer);
      if (confirm(`Remove ${player ? player.name : 'this player'} from the game?`)) {
        socket.emit('host:removePlayer', { id: btn.dataset.removePlayer });
      }
    });
  });
}

// ---------- game options ----------
// Collapsible — the list has grown long (20+ toggles), and most of them get
// set once per game night rather than looked at every visit. Remembered
// per-device via localStorage, same pattern as MC mode, defaulting to open
// so nothing changes for a host who's never touched the toggle.
//
// The expand/collapse animation needs an actual max-height to transition
// to/from (max-height: none doesn't animate) — this used to be a hardcoded
// 2000px in host.css. That silently clipped the bottom of the list once
// enough options were added to exceed it (with overflow: hidden and no
// scrollbar, those options became completely unreachable, not just
// visually cut off). Measuring the real content height in JS instead means
// this can never happen again regardless of how many options get added in
// future phases.
const optionsCard = document.getElementById('options-card');
const optionsToggle = document.getElementById('options-toggle');
const optionsListEl = optionsCard.querySelector('.options-list');
let optionsCollapsed = false;
try { optionsCollapsed = localStorage.getItem('gtm_options_collapsed') === '1'; } catch (e) { /* private browsing etc */ }

function measureOptionsHeight() {
  const prevMaxHeight = optionsListEl.style.maxHeight;
  optionsListEl.style.maxHeight = 'none'; // unclip momentarily to get the true content height
  const height = optionsListEl.scrollHeight;
  optionsListEl.style.maxHeight = prevMaxHeight;
  return height;
}

function applyOptionsCollapse() {
  optionsCard.classList.toggle('collapsed', optionsCollapsed);
  if (optionsCollapsed) {
    // From 'none' there is nothing to animate from: pin the current height first.
    if (!optionsListEl.style.maxHeight || optionsListEl.style.maxHeight === 'none') {
      optionsListEl.style.maxHeight = optionsListEl.scrollHeight + 'px';
      void optionsListEl.offsetHeight;
    }
    optionsListEl.style.maxHeight = '0px';
  } else {
    optionsListEl.style.maxHeight = measureOptionsHeight() + 'px';
  }
}
applyOptionsCollapse();
// A pixel max-height is only needed while it animates. Once open, let the list
// size itself — a height measured before the web fonts (or a resize) finished
// reflowing the text used to clip the last group of options.
const releaseOptionsHeight = () => { if (!optionsCollapsed && optionsListEl.style.maxHeight !== '0px') optionsListEl.style.maxHeight = 'none'; };
optionsListEl.addEventListener('transitionend', (e) => { if (e.target === optionsListEl && e.propertyName === 'max-height') releaseOptionsHeight(); });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => setTimeout(releaseOptionsHeight, 500));

optionsToggle.addEventListener('click', () => {
  optionsCollapsed = !optionsCollapsed;
  try { localStorage.setItem('gtm_options_collapsed', optionsCollapsed ? '1' : '0'); } catch (e) { /* non-fatal */ }
  applyOptionsCollapse();
});

// Re-measure on resize (debounced) — rotating a phone or resizing the
// window reflows the option descriptions onto a different number of lines,
// which changes the real content height.
let optionsResizeTimer = null;
window.addEventListener('resize', () => {
  if (optionsCollapsed) return; // nothing visible to re-measure
  clearTimeout(optionsResizeTimer);
  optionsResizeTimer = setTimeout(() => { optionsListEl.style.maxHeight = measureOptionsHeight() + 'px'; }, 150);
});

document.querySelectorAll('#options-card [data-setting]').forEach(input => {
  input.addEventListener('change', () => {
    socket.emit('host:updateSettings', { [input.dataset.setting]: input.checked });
  });
});

function renderSettings(state) {
  document.querySelectorAll('[data-setting]').forEach(input => {
    const key = input.dataset.setting;
    if (state.settings && key in state.settings) input.checked = state.settings[key];
  });
  const gameLimitInputsWereHidden = gameLimitInputs.hidden;
  gameLimitInputs.hidden = !(state.settings && state.settings.gameLimit);
  // Only sync from server state when the host isn't actively typing in it —
  // a value blindly overwritten on every broadcast would fight the cursor.
  if (document.activeElement !== scoreLimitInput) scoreLimitInput.value = (state.settings && state.settings.scoreLimitValue) || 0;
  if (document.activeElement !== roundLimitInput) roundLimitInput.value = (state.settings && state.settings.roundLimitValue) || 0;
  // Showing/hiding that row changes the options list's real content height —
  // re-measure so the collapse animation's max-height stays accurate (see
  // applyOptionsCollapse() above).
  if (gameLimitInputsWereHidden !== gameLimitInputs.hidden && !optionsCollapsed) {
    optionsListEl.style.maxHeight = measureOptionsHeight() + 'px';
  }
}

scoreLimitInput.addEventListener('change', () => {
  socket.emit('host:updateSettings', { scoreLimitValue: Number(scoreLimitInput.value) || 0 });
});
roundLimitInput.addEventListener('change', () => {
  socket.emit('host:updateSettings', { roundLimitValue: Number(roundLimitInput.value) || 0 });
});

// ---------- category vote ----------
startVoteBtn.addEventListener('click', () => {
  const categories = [...voteCategoryChecksEl.querySelectorAll('input:checked')].map(el => el.value);
  const seconds = Number(voteTimerInput.value) || 0;
  socket.emit('host:startCategoryVote', { categories, seconds });
});
document.getElementById('close-vote-btn').addEventListener('click', () => socket.emit('host:closeCategoryVote'));
document.getElementById('apply-vote-filter-btn').addEventListener('click', () => {
  if (!latestState || !latestState.categoryVote || !latestState.categoryVote.result) return;
  setFilters({ category: latestState.categoryVote.result });
});

let voteInterval = null;
function updateVoteCountdown(state) {
  const vote = state.categoryVote;
  if (!vote || vote.closed || !vote.endsAt) {
    voteCountdownEl.hidden = true;
    return;
  }
  const remaining = Math.max(0, Math.ceil((vote.endsAt - Date.now()) / 1000));
  voteCountdownEl.hidden = false;
  voteCountdownEl.textContent = `⏳ ${remaining}s left`;
}

function renderCategoryVote(state) {
  const enabled = state.settings && state.settings.categoryVoting;
  categoryVoteCard.hidden = !enabled;
  clearInterval(voteInterval);
  if (!enabled) return;

  const vote = state.categoryVote;

  if (!vote) {
    voteSetupEl.hidden = false;
    voteLiveEl.hidden = true;
    voteResultEl.hidden = true;
    const unplayedCounts = new Map();
    state.playlist.forEach(s => { if (!s.played && s.category) unplayedCounts.set(s.category, (unplayedCounts.get(s.category) || 0) + 1); });
    const available = [...unplayedCounts.keys()].sort((a, b) => unplayedCounts.get(b) - unplayedCounts.get(a) || a.localeCompare(b));
    // A big playlist has dozens of genres — the TV can't show them all as
    // vote rows. Only the most-populated few start ticked; tick more by hand.
    const DEFAULT_VOTE_OPTIONS = 6;
    // Keep whatever the host has already ticked across re-renders (this runs
    // on every state broadcast) — only the very first render uses the default.
    const ticked = new Set([...voteCategoryChecksEl.querySelectorAll('input:checked')].map(el => el.value));
    const hadRows = voteCategoryChecksEl.querySelector('input') !== null;
    voteCategoryChecksEl.innerHTML = available.length
      ? available.map((c, i) => `
          <label class="option-row"><input type="checkbox" value="${escapeHtml(c)}" ${(hadRows ? ticked.has(c) : i < DEFAULT_VOTE_OPTIONS) ? 'checked' : ''}><span>${categoryAvatar(c)} ${escapeHtml(c)} <span class="muted small">(${unplayedCounts.get(c)})</span></span></label>
        `).join('')
      : `<p class="muted small">Tag at least 2 categories on unplayed songs first.</p>`;
    const notIdle = state.roundStatus !== 'idle';
    startVoteBtn.disabled = notIdle || available.length < 2;
    voteStatusEl.textContent = notIdle ? "Voting only runs between rounds — close or finish the current round first." : '';
    return;
  }

  if (!vote.closed) {
    voteSetupEl.hidden = true;
    voteLiveEl.hidden = false;
    voteResultEl.hidden = true;
    const totalVotes = Object.values(vote.counts).reduce((a, b) => a + b, 0);
    voteTallyEl.innerHTML = vote.options.map(c => `
      <div class="vote-row"><span>${categoryAvatar(c)} ${escapeHtml(c)}</span><span>${vote.counts[c] || 0}</span></div>
    `).join('') + `<p class="muted small">${totalVotes} vote${totalVotes === 1 ? '' : 's'} so far</p>`;
    updateVoteCountdown(state);
    if (vote.endsAt) voteInterval = setInterval(() => updateVoteCountdown(state), 500);
  } else {
    voteSetupEl.hidden = true;
    voteLiveEl.hidden = true;
    voteResultEl.hidden = false;
    voteWinnerTextEl.textContent = vote.result;
  }
}

// ---------- setlist presets ----------
savePresetBtn.addEventListener('click', () => {
  const name = presetNameInput.value.trim();
  if (!name) return;
  const existing = latestState && latestState.presets && latestState.presets.some(p => p.name === name);
  if (existing && !confirm(`A preset named "${name}" already exists — overwrite it?`)) return;
  socket.emit('host:savePreset', { name });
  presetNameInput.value = '';
});

function renderPresets(state) {
  const enabled = state.settings && state.settings.setlistPresets;
  setlistPresetsCard.hidden = !enabled;
  if (!enabled) return;
  const presets = state.presets || [];
  const notIdle = state.roundStatus !== 'idle';
  presetList.innerHTML = presets.length
    ? presets.map(p => `
        <div class="preset-row">
          <div class="info">
            <div class="t">${escapeHtml(p.name)}</div>
            <div class="a muted small">${p.songCount} song${p.songCount === 1 ? '' : 's'} · saved ${new Date(p.savedAt).toLocaleDateString()}</div>
          </div>
          <div class="actions">
            <button class="primary" data-load-preset="${escapeHtml(p.name)}" ${notIdle ? 'disabled title="Only between rounds"' : ''}>Load</button>
            <button class="danger" data-delete-preset="${escapeHtml(p.name)}">✕</button>
          </div>
        </div>
      `).join('')
    : '<p class="muted small">No presets saved yet.</p>';

  presetList.querySelectorAll('[data-load-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (confirm(`Load "${btn.dataset.loadPreset}"? This replaces the current playlist and game options (scores are untouched).`)) {
        socket.emit('host:loadPreset', { name: btn.dataset.loadPreset });
      }
    });
  });
  presetList.querySelectorAll('[data-delete-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (confirm(`Delete preset "${btn.dataset.deletePreset}"?`)) {
        socket.emit('host:deletePreset', { name: btn.dataset.deletePreset });
      }
    });
  });
}

clearActionLogBtn.addEventListener('click', () => socket.emit('host:clearActionLog'));

function renderActionLog(state) {
  const enabled = state.settings && state.settings.actionLog;
  actionLogCard.hidden = !enabled;
  if (!enabled) return;
  const log = state.actionLog || [];
  actionLogList.innerHTML = log.length
    ? log.map(entry => `
        <div class="action-log-row">
          <span class="time">${new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          <span>${escapeHtml(entry.text)}</span>
        </div>
      `).join('')
    : '<p class="muted small">Nothing logged yet.</p>';
}

function renderPreflightCard(state) {
  preflightCard.hidden = !(state.settings && state.settings.preflightCheck);
}

function renderAddSongCollapse(state) {
  // Nothing to do in "Add a song" while a round is actively live — free
  // up visual priority for the Current Round card and Scoreboard.
  const collapsed = state.roundStatus === 'playing' || state.roundStatus === 'buzzed';
  addSongCard.classList.toggle('collapsed', collapsed);
  addSongCollapsedHint.hidden = !collapsed;
}

socket.on('state', (state) => {
  // The site files changed since this page loaded (a deploy while it was open):
  // reload to pick up the new scripts instead of running stale ones.
  if (state.buildId) {
    if (window.__buildId && window.__buildId !== state.buildId) { location.reload(); return; }
    window.__buildId = state.buildId;
  }
  // Another game is on (see games/hub.js): this page belongs to the music game,
  // so hand over to the hub's page for this screen.
  if (state.activeGame && state.activeGame !== 'music') { location.replace('/hub/host.html' + location.search); return; }
  latestState = state;
  // Back to the game hub — not while a round is live (the server refuses too).
  const hubBtn = document.getElementById('hub-btn');
  if (hubBtn) hubBtn.disabled = ['playing', 'buzzed', 'wagering'].includes(state.roundStatus);
  renderRound(state);
  syncFiltersFromState(state);
  syncRoundOptionsFromState(state);
  renderFilters(state);
  renderPlaylist(state);
  renderScoreboard(state);
  renderLangToggle(state);
  renderThemeToggle(state);
  renderPlayOrderToggle(state);
  renderAddSongCollapse(state);
  renderSettings(state);
  renderCategoryVote(state);
  renderPreflightCard(state);
  renderActionLog(state);
  renderPresets(state);
});

// ---- game hub ----
document.getElementById('hub-btn').addEventListener('click', () => socket.emit('host:hub:select', { game: 'hub' }));
socket.on('hubError', ({ message }) => alertLike(message));
function alertLike(message) {
  const el = document.createElement('div');
  el.className = 'pill';
  el.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:999;background:var(--surface-solid);color:var(--bad);padding:.7em 1.2em';
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}
