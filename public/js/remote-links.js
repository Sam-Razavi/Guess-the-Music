// "🌍 Invite" on both host pages (music host.html and hub/host.html): the invite
// links for playing from anywhere (see games/remote.js). The server puts
// { url, key, hostKey } in every host update when REMOTE_PORT is set (null
// otherwise, and then nothing here shows).
//
//   RemoteLinks.attach({ socket, mount, setPin })  once: where the button goes,
//                                                  and how to hand the page a new
//                                                  host key after "Make new links"
//   RemoteLinks.update(remote)                      on every host update
(function () {
  let opts = { socket: null, mount: null, setPin: null };
  let data = null;
  let btn = null;
  let panel = null;
  let viaRemote = false; // this host page itself came in through the internet door
  let armedUntil = 0;

  fetch('/join-info').then(r => r.json()).then(info => { viaRemote = !!(info && info.remote); syncPin(); }).catch(() => {});

  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function links(r) {
    return {
      player: `${r.url}/player.html?pin=${encodeURIComponent(r.key)}`,
      tv: `${r.url}/tv.html?pin=${encodeURIComponent(r.key)}`,
      host: `${r.url}/host.html?pin=${encodeURIComponent(r.hostKey)}`,
    };
  }

  // A host on the internet address keeps working after "Make new links": its
  // page switches to the new host key (for reconnects and the /api calls).
  function syncPin() {
    if (!viaRemote || !data || !opts.setPin) return;
    opts.setPin(data.hostKey);
    try { localStorage.setItem('gtm_pin', data.hostKey); } catch (e) { /* private mode */ }
  }

  function attach(o) {
    opts = { ...opts, ...o };
    if (data) ensureButton();
  }

  function ensureButton() {
    if (btn || !opts.mount) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill rl-btn';
    btn.textContent = '🌍 Invite';
    btn.title = 'Links for people outside your WiFi';
    btn.addEventListener('click', open);
    opts.mount.insertBefore(btn, opts.mount.firstChild);
  }

  function update(r) {
    const before = data ? JSON.stringify(data) : '';
    data = r && typeof r === 'object' ? r : null;
    if (!data) {
      if (btn) btn.hidden = true;
      if (panel) panel.hidden = true;
      return;
    }
    ensureButton();
    if (btn) btn.hidden = false;
    if (JSON.stringify(data) !== before) {
      syncPin();
      if (panel && !panel.hidden) render();
    }
  }

  async function copy(text, button) {
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); ok = true; }
    } catch (e) { /* fall back below */ }
    if (!ok) {
      // Plain http on the home WiFi has no clipboard API: the old select + copy way.
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
    }
    const label = button.textContent;
    button.textContent = ok ? '✓ Copied' : 'Select it and copy';
    setTimeout(() => { button.textContent = label; }, 1600);
  }

  function row(kind, icon, title, link, note) {
    const share = navigator.share ? `<button type="button" data-share="${kind}">Share</button>` : '';
    return `<div class="rl-row">
      <div class="rl-head"><b>${icon} ${esc(title)}</b><span class="rl-acts"><button type="button" class="primary" data-copy="${kind}">Copy</button>${share}</span></div>
      <input class="rl-link" type="text" readonly value="${esc(link)}" data-link="${kind}" dir="ltr">
      <p class="rl-note">${note}</p>
    </div>`;
  }

  function render() {
    if (!panel || !data) return;
    const body = panel.querySelector('.rl-body');
    if (!data.url) {
      body.innerHTML = `<p>Almost there: the internet address isn't set yet. Put it in the game's <code>.env</code> file as <code>REMOTE_URL</code> and restart.</p>`;
      return;
    }
    const l = links(data);
    body.innerHTML = `
      <p class="rl-intro">People outside your WiFi open these in any browser. No app or account needed.</p>
      ${row('player', '👥', 'Players', l.player, 'Send this to friends. It opens the game on their phone.')}
      ${row('tv', '📺', 'A TV in another home', l.tv, 'Open it on a laptop or smart TV there. It plays its own sound. (Or share your TV on a video call.)')}
      ${row('host', '🎛️', 'Host: only for you', l.host, 'This one controls the whole game. Don\'t share it.')}
      <div class="rl-foot">
        <button type="button" class="danger" data-new>🔄 Make new links</button>
        <p class="rl-note">Old links stop working. Anyone who joined from outside with them has to use the new ones.</p>
      </div>`;
  }

  function open() {
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'rl-backdrop';
      panel.innerHTML = `<div class="rl-panel" role="dialog" aria-modal="true" aria-label="Play from anywhere">
        <div class="rl-title"><h2>🌍 Play from anywhere</h2><button type="button" class="rl-close" data-close aria-label="Close">✕</button></div>
        <div class="rl-body"></div>
      </div>`;
      panel.addEventListener('click', (e) => {
        if (e.target === panel || e.target.closest('[data-close]')) { panel.hidden = true; return; }
        const c = e.target.closest('[data-copy]');
        if (c && data) { copy(links(data)[c.dataset.copy], c); return; }
        const s = e.target.closest('[data-share]');
        if (s && data && navigator.share) { navigator.share({ title: 'Game Night', url: links(data)[s.dataset.share] }).catch(() => {}); return; }
        const n = e.target.closest('[data-new]');
        if (n) {
          // Two taps: it cuts off everyone who joined from outside.
          if (Date.now() > armedUntil) {
            armedUntil = Date.now() + 3000;
            n.textContent = 'Tap again to make new links';
            setTimeout(() => { if (Date.now() >= armedUntil) n.textContent = '🔄 Make new links'; }, 3100);
            return;
          }
          armedUntil = 0;
          if (opts.socket) opts.socket.emit('host:remote:newLinks');
          return;
        }
        const input = e.target.closest('.rl-link');
        if (input) input.select();
      });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel && !panel.hidden) panel.hidden = true; });
      document.body.appendChild(panel);
    }
    render();
    panel.hidden = false;
  }

  const css = document.createElement('style');
  css.textContent = `
    .rl-btn[hidden], .rl-backdrop[hidden] { display: none; }
    .rl-backdrop { position: fixed; inset: 0; z-index: 9000; display: flex; align-items: center; justify-content: center;
      padding: 16px; background: rgba(5, 3, 12, .6); backdrop-filter: blur(4px); }
    .rl-panel { width: min(640px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; padding: 20px 20px 18px;
      border-radius: var(--radius, 20px); background: var(--surface-solid, #1a1430); color: var(--text, #f6f2ff);
      border: 1px solid var(--border-strong, rgba(255,255,255,.16)); box-shadow: 0 24px 60px rgba(0,0,0,.45); }
    .rl-title { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 4px; }
    .rl-title h2 { margin: 0; font-size: 1.25rem; }
    .rl-close { flex: none; width: 2.4rem; height: 2.4rem; border-radius: 50%; padding: 0; }
    .rl-intro, .rl-note { color: var(--text-muted, #a69cc4); }
    .rl-intro { margin: 4px 0 14px; }
    .rl-note { margin: 6px 0 0; font-size: .88rem; line-height: 1.35; }
    .rl-row { padding: 12px 0; border-top: 1px solid var(--border, rgba(255,255,255,.09)); }
    .rl-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
    .rl-acts { display: flex; gap: 8px; }
    .rl-acts button { padding: .45em 1.1em; }
    .rl-link { width: 100%; box-sizing: border-box; font-family: ui-monospace, Consolas, monospace; font-size: .9rem; }
    .rl-foot { padding-top: 14px; border-top: 1px solid var(--border, rgba(255,255,255,.09)); }
    .rl-foot code, .rl-body code { font-family: ui-monospace, Consolas, monospace; }`;
  document.head.appendChild(css);

  window.RemoteLinks = { attach, update };
})();
