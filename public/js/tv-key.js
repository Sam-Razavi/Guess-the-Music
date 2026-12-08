// A TV screen opened through the internet address (playing from anywhere, see
// games/remote.js) needs the invite key. The TV invite link carries it as
// ?pin=…; this file remembers it, puts it on the join QR code (the server only
// draws the internet QR for a page that holds a key) and shows a "type the
// code" screen if the key is missing or old. Shared by tv.html and hub/tv.html.
// On the home WiFi none of this shows: TV screens there need no key.
(function () {
  const ls = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
    del: (k) => { try { localStorage.removeItem(k); } catch (e) { /* private mode */ } },
  };
  let pin = new URLSearchParams(location.search).get('pin') || ls.get('gtm_pin') || '';
  let gate = null;
  let again = null;
  let accepted = null; // the key the server last let in

  const qr = () => '/qr.png' + (pin ? `?pin=${encodeURIComponent(pin)}` : '');
  function refreshQr() {
    document.querySelectorAll('img.qr, img#qr').forEach(img => {
      if (img.dataset.key !== pin && img.getAttribute('src')) { img.dataset.key = pin; img.src = qr(); }
    });
  }

  function showGate() {
    if (!gate) {
      gate = document.createElement('div');
      gate.className = 'tv-key-gate';
      gate.innerHTML = `<div class="tv-key-card">
        <div class="tv-key-ico" aria-hidden="true">🔑</div>
        <h1>Enter the code from your invite link</h1>
        <p dir="rtl" lang="fa">کدِ لینکِ دعوت رو وارد کن</p>
        <form><input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" dir="ltr" aria-label="Invite code"><button type="submit">OK</button></form>
        <p class="tv-key-err" hidden>That code didn't work. Ask the host for a new link. <span dir="rtl" lang="fa">این کد کار نکرد؛ از میزبان لینک تازه بگیر.</span></p>
      </div>`;
      gate.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = gate.querySelector('input').value.trim();
        if (!v) return;
        pin = v;
        if (again) again();
      });
      document.body.appendChild(gate);
    }
    gate.hidden = false;
    setTimeout(() => { const i = gate.querySelector('input'); if (i) i.focus(); }, 50);
  }

  window.TvKey = {
    get pin() { return pin; },
    qr,
    // The server let this screen in.
    ok() {
      if (pin === accepted) return; // every update calls this — only act on a change
      accepted = pin;
      if (pin) ls.set('gtm_pin', pin);
      if (gate) gate.hidden = true;
      refreshQr();
    },
    // The server turned the key down: ask for one; retry() registers again.
    bad(retry) {
      const tried = !!pin;
      ls.del('gtm_pin');
      pin = '';
      accepted = null;
      again = retry;
      showGate();
      gate.querySelector('.tv-key-err').hidden = !tried;
    },
  };

  const css = document.createElement('style');
  css.textContent = `
    .tv-key-gate { position: fixed; inset: 0; z-index: 10000; display: flex; align-items: center; justify-content: center;
      padding: 16px; background: var(--bg, #0b0814); color: var(--text, #f6f2ff); text-align: center; }
    .tv-key-gate[hidden] { display: none; }
    .tv-key-card { width: min(36rem, 100%); }
    .tv-key-ico { font-size: 3.5rem; line-height: 1; margin-bottom: .4em; }
    .tv-key-card h1 { font-size: max(20px, 1.8rem); margin: 0 0 .3em; }
    .tv-key-card p { margin: 0 0 1em; font-size: max(16px, 1.2rem); opacity: .85; }
    .tv-key-card form { display: flex; gap: .6em; justify-content: center; }
    .tv-key-card input { flex: 1; min-width: 0; max-width: 18rem; font: inherit; font-size: max(18px, 1.4rem); padding: .55em .8em;
      border-radius: 12px; border: 1px solid rgba(255,255,255,.25); background: rgba(255,255,255,.08); color: inherit; text-align: center; }
    .tv-key-card button { font: inherit; font-weight: 800; font-size: max(18px, 1.3rem); padding: .55em 1.3em; border: 0; border-radius: 12px;
      background: var(--gold, #ffc24b); color: #16121f; cursor: pointer; }
    .tv-key-err { color: #ff8a8a; }
    .tv-key-err[hidden] { display: none; }`;
  document.head.appendChild(css);
})();
