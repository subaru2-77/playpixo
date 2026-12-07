/* PlayPixo – site app (open source, MIT) */
(function () {
  'use strict';

  const CFG = window.PLAYPIXO_CONFIG || {};
  const B = window.PPBackend;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STUDIO_SAVE_KEY = 'spritecraft_ide_autosave_v1';   // the Studio's own autosave slot (used by Remix)

  /* ------------------------------------------------------------ official games */
  const OFFICIAL = [{
    id: 'battle-of-gods', official: true,
    title: 'Battle of Gods: Goku vs Vegeta',
    author_name: 'PlayPixo',
    description: 'A 2D fighting game in the style of classic M.U.G.E.N. Pick Goku or Vegeta, charge your ki, fire blasts and land your special. Play Versus (you vs the CPU) or practise in Training mode.',
    src: 'games/battle-of-gods.html',
    thumb: 'assets/battle-of-gods.jpg',
    open_source: false, plays: 0, likes: 0,
    tags: ['Fighting', '1 player vs CPU', 'Keyboard + touch'],
    controls: [['← →', 'Move (hold away from the enemy to block)'], ['↑ / ↓', 'Jump / crouch'], ['Q', 'Punch'], ['W', 'Kick'],
      ['A', 'Ki blast (costs 15 ki)'], ['E', 'Hold to charge ki'], ['S', 'Special attack (costs 50 ki)'], ['D', 'Guard'], ['Esc', 'Pause']],
    license: 'Code: MIT license. Artwork: fan sprites, not licensed for reuse.'
  }];

  /* ---------------------------------------------------------------- helpers */
  const fmt = n => { n = Number(n) || 0; return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k' : String(n); };
  const ago = iso => {
    const s = Math.max(1, (Date.now() - new Date(iso).getTime()) / 1000);
    for (const [n, l] of [[31536000, 'year'], [2592000, 'month'], [604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']]) {
      if (s >= n) { const v = Math.floor(s / n); return v + ' ' + l + (v > 1 ? 's' : '') + ' ago'; }
    }
    return 'just now';
  };
  const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  const initials = t => (String(t).match(/[A-Za-z0-9]+/g) || ['?']).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const safeThumb = u => (typeof u === 'string' && (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u) || /^assets\/[\w.-]+$/.test(u))) ? u : null;
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game';

  let toastT = 0;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2800);
  }

  const art = g => {
    const t = safeThumb(g.thumb);
    return t ? '<img src="' + esc(t) + '" alt="" loading="lazy" decoding="async">'
      : '<div class="ph" style="--h:' + hue(g.id + g.title) + '"><span>' + esc(initials(g.title)) + '</span></div>';
  };

  function cardHTML(g) {
    const badge = g.official ? '<span class="badge">OFFICIAL</span>' : (g.open_source ? '<span class="badge open">OPEN</span>' : '');
    return '<a class="card" href="#/game/' + encodeURIComponent(g.id) + '"><div class="art">' + art(g) + badge + '<span class="play">▶</span></div>' +
      '<div class="meta"><h3>' + esc(g.title) + '</h3><p class="by">by ' + esc(g.author_name) + '</p>' +
      '<p class="stats">' + (g.official ? 'Official game' : '▶ ' + fmt(g.plays) + ' · ♥ ' + fmt(g.likes)) + '</p></div></a>';
  }

  /* ----------------------------------------------------------------- modals */
  let lastFocus = null;
  function openModal(id) {
    const m = $('#' + id); lastFocus = document.activeElement; m.classList.add('open'); document.body.style.overflow = 'hidden';
    setTimeout(() => { const f = m.querySelector('input:not([hidden]):not([type=file]):not([type=radio]):not([type=checkbox]),textarea:not([hidden])'); if (f) f.focus(); }, 30);
  }
  function closeModal(id) {
    const m = $('#' + id); m.classList.remove('open');
    if (!$('.modal-back.open')) document.body.style.overflow = '';
    if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (_) { /* ignore */ }
  }
  function dismiss(m) { closeModal(m.id); m.dispatchEvent(new Event('dismiss')); }

  function ask({ title, text = '', ok = 'OK', danger = false, input = null }) {
    return new Promise(res => {
      const m = $('#askModal'), form = $('#askForm'), inp = $('#askInput');
      $('#askTitle').textContent = title; $('#askText').textContent = text; $('#askErr').textContent = '';
      inp.hidden = !input; inp.value = ''; inp.placeholder = (input && input.placeholder) || '';
      const btn = $('#askOk'); btn.textContent = ok; btn.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
      let done = false;
      const finish = v => { if (done) return; done = true; form.onsubmit = null; m.removeEventListener('dismiss', onDismiss); closeModal('askModal'); res(v); };
      const onDismiss = () => finish(null);
      m.addEventListener('dismiss', onDismiss);
      form.onsubmit = e => {
        e.preventDefault();
        if (input && inp.value.trim().length < (input.min || 0)) { $('#askErr').textContent = input.minMsg || 'Please write a little more.'; return; }
        finish(input ? inp.value.trim() : true);
      };
      openModal('askModal');
    });
  }

  /* ---------------------------------------------------------------- account */
  let authTab = 'login';
  let pending = null;          // publish payload waiting for the user to log in

  function renderAcct() {
    const me = B.user(), box = $('#acct');
    if (!me) {
      box.innerHTML = '<button class="btn btn-ghost btn-sm" data-act="login">Log in</button><button class="btn btn-primary btn-sm" data-act="signup">Sign up</button>';
    } else {
      box.innerHTML = '<button class="btn btn-ghost btn-sm" data-act="menu" aria-haspopup="true" aria-expanded="false"><span class="avatar">' + esc((me.name[0] || '?').toUpperCase()) + '</span><span>' + esc(me.name) + '</span> ▾</button>' +
        '<div class="menu" id="acctMenu" hidden><div class="who">' + esc(me.email) + '</div><a href="#/account">My games</a><button data-act="publish">Publish a game</button><button data-act="logout">Log out</button></div>';
    }
  }
  const closeMenu = () => { const m = $('#acctMenu'); if (m) { m.hidden = true; const b = $('[data-act=menu]'); if (b) b.setAttribute('aria-expanded', 'false'); } };
  function toggleMenu() { const m = $('#acctMenu'); if (!m) return; m.hidden = !m.hidden; $('[data-act=menu]').setAttribute('aria-expanded', String(!m.hidden)); }

  function setAuthTab(tab) {
    authTab = tab;
    $$('#authModal .seg button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $('#rowName').hidden = tab !== 'signup';
    $('#authSubmit').textContent = tab === 'signup' ? 'Create account' : 'Log in';
    $('#authForm').password.setAttribute('autocomplete', tab === 'signup' ? 'new-password' : 'current-password');
    $('#authForgot').hidden = tab === 'signup';
    $('#authErr').textContent = ''; $('#authErr').className = 'err';
  }
  function openAuth(tab, note) {
    setAuthTab(tab || 'login');
    $('#authNote').textContent = note || (tab === 'signup' ? 'Create a free account to publish games and like them.' : 'Log in to publish and like games.');
    $('#authMode').textContent = B.mode === 'demo' ? 'Demo mode: accounts and games are saved only in this browser until the cloud database is connected.' : '';
    openModal('authModal');
  }
  function afterAuth() {
    const me = B.user(); renderAcct();
    if (me) toast('Welcome, ' + me.name + '!');
    if (pending) { const p = pending; pending = null; openPublish(p); }
    if (current.name === 'game') viewGame(current.arg); else if (current.name === 'account') viewAccount();
  }
  async function doLogout() {
    await B.signOut(); renderAcct(); toast('Logged out');
    if (current.name === 'account') viewAccount(); else if (current.name === 'game') viewGame(current.arg);
  }

  function wireAuth() {
    $$('#authModal .seg button').forEach(b => b.addEventListener('click', () => setAuthTab(b.dataset.tab)));
    $('#pwEye').addEventListener('click', () => {
      const i = $('#authForm').password; const show = i.type === 'password'; i.type = show ? 'text' : 'password';
      $('#pwEye').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
    $('#authGuest').addEventListener('click', () => { pending = null; closeModal('authModal'); toast('You are browsing as a guest'); });
    $('#authForgot').addEventListener('click', async () => {
      const err = $('#authErr'); err.className = 'err';
      const email = $('#authForm').email.value.trim();
      if (!email) { err.textContent = 'Type your email above first, then press "Forgot your password?"'; return; }
      try { await B.recover(email); err.className = 'err okmsg'; err.textContent = 'If that email has an account, a reset link is on its way.'; }
      catch (ex) { err.textContent = ex.message; }
    });
    $('#authForm').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, err = $('#authErr'); err.className = 'err'; err.textContent = '';
      const email = f.email.value.trim(), password = f.password.value, username = f.username.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'Please enter a valid email address.'; return; }
      if (password.length < 8) { err.textContent = 'Password must be at least 8 characters.'; return; }
      if (authTab === 'signup' && !/^[\p{L}\p{N}_ -]{3,24}$/u.test(username)) { err.textContent = 'Display name: 3 to 24 letters, numbers, spaces, _ or -'; return; }
      const btn = $('#authSubmit'), label = btn.textContent; btn.disabled = true; btn.textContent = 'Please wait…';
      try {
        if (authTab === 'signup') {
          const r = await B.signUp({ email, password, username });
          if (r.needsConfirm) { err.className = 'err okmsg'; err.textContent = 'Almost there! We emailed you a confirmation link. Click it, then come back and log in.'; return; }
        } else { await B.signIn({ email, password }); }
        f.reset(); closeModal('authModal'); afterAuth();
      } catch (ex) { err.textContent = ex.message || 'Something went wrong. Please try again.'; }
      finally { btn.disabled = false; btn.textContent = label; }
    });
    $('#pwForm').addEventListener('submit', async e => {
      e.preventDefault(); const err = $('#pwErr'); err.textContent = '';
      try { await B.updatePassword(e.target.password.value); e.target.reset(); closeModal('pwModal'); toast('Password updated'); renderAcct(); }
      catch (ex) { err.textContent = ex.message; }
    });
  }

  /* ------------------------------------------------------------------ router */
  let current = { name: 'home', arg: '' };
  const TITLES = { home: 'PlayPixo – Build, play and share 2D games', library: 'Library – PlayPixo', account: 'My games – PlayPixo', about: 'About – PlayPixo', studio: 'Studio – PlayPixo' };

  function parseRoute() {
    const h = location.hash.replace(/^#\/?/, '');
    const parts = h.split('/');
    let arg = ''; try { arg = decodeURIComponent(parts.slice(1).join('/')); } catch (_) { arg = parts.slice(1).join('/'); }
    return { name: parts[0] || 'home', arg };
  }

  function route() {
    const r = parseRoute();
    let name = ['home', 'library', 'game', 'account', 'about', 'studio'].includes(r.name) ? r.name : 'home';
    if (name === 'game' && !r.arg) name = 'library';
    current = { name, arg: r.arg };
    if (name !== 'studio') hideStudio();
    if (name !== 'game') unloadGame();
    $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + name; });
    $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === name || (name === 'game' && a.dataset.nav === 'library')));
    document.title = TITLES[name] || 'PlayPixo';
    window.scrollTo(0, 0);
    ({ home: viewHome, library: viewLibrary, game: viewGame, account: viewAccount, about: viewAbout, studio: showStudio })[name](r.arg);
  }

  /* -------------------------------------------------------------------- home */
  async function viewHome() {
    const o = OFFICIAL[0];
    $('#featured').innerHTML = '<article class="featured"><a class="art" href="#/game/' + o.id + '" aria-label="Play ' + esc(o.title) + '"><img src="' + esc(o.thumb) + '" alt="" decoding="async"><span class="badge">OFFICIAL</span></a>' +
      '<div class="info"><div class="tags">' + o.tags.map(t => '<span class="tag">' + esc(t) + '</span>').join('') + '</div><h3>' + esc(o.title) + '</h3><p class="muted">' + esc(o.description) + '</p>' +
      '<div class="cta"><a class="btn btn-primary" href="#/game/' + o.id + '">▶ Play now</a></div></div></article>';
    const box = $('#homeFresh'); box.innerHTML = Array(4).fill('<div class="skel"></div>').join('');
    try {
      const rows = await B.listGames({ sort: 'new', limit: 4 });
      if (current.name !== 'home') return;
      box.innerHTML = rows.length ? rows.map(cardHTML).join('') :
        '<div class="empty"><strong>No community games yet</strong>Be the first to publish one. Build it in the Studio, then share it here.<div style="margin-top:14px"><button class="btn btn-primary btn-sm" data-act="publish">⬆ Publish a game</button></div></div>';
    } catch (e) { box.innerHTML = '<div class="empty"><strong>Could not load community games</strong>' + esc(e.message) + '</div>'; }
  }

  /* ----------------------------------------------------------------- library */
  const PAGE = 24;
  const lib = { q: '', sort: 'new', filter: 'all', offset: 0, items: [], done: false, seq: 0, wired: false };

  function wireLibrary() {
    if (lib.wired) return; lib.wired = true;
    let t = 0;
    $('#libSearch').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { lib.q = e.target.value; loadLib(true); }, 250); });
    $('#libSort').addEventListener('change', e => { lib.sort = e.target.value; loadLib(true); });
    $('#libChips').addEventListener('click', e => {
      const b = e.target.closest('.chip'); if (!b) return;
      $$('#libChips .chip').forEach(c => c.classList.toggle('active', c === b)); lib.filter = b.dataset.f; loadLib(true);
    });
    $('#libMore').addEventListener('click', () => loadLib(false));
    $('#btnPublishLib').addEventListener('click', () => openPublish({}));
  }
  function viewLibrary() { wireLibrary(); loadLib(true); }

  async function loadLib(reset) {
    const seq = ++lib.seq, grid = $('#libGrid');
    if (reset) { lib.offset = 0; lib.items = []; lib.done = false; grid.innerHTML = Array(6).fill('<div class="skel"></div>').join(''); $('#libMore').hidden = true; }
    try {
      if (lib.filter !== 'official') {
        const rows = await B.listGames({ q: lib.q, sort: lib.sort, limit: PAGE, offset: lib.offset });
        if (seq !== lib.seq) return;
        lib.items.push(...rows); lib.offset += rows.length; if (rows.length < PAGE) lib.done = true;
      } else lib.done = true;
      renderLib();
    } catch (e) {
      if (seq !== lib.seq) return;
      grid.innerHTML = '<div class="empty"><strong>Couldn\'t load games</strong>' + esc(e.message) + '<br><button class="btn btn-ghost btn-sm" id="libRetry" style="margin-top:12px">Try again</button></div>';
      $('#libRetry').onclick = () => loadLib(true);
    }
  }
  function renderLib() {
    const q = lib.q.trim().toLowerCase();
    const off = lib.filter === 'community' ? [] : OFFICIAL.filter(o => !q || o.title.toLowerCase().includes(q) || o.author_name.toLowerCase().includes(q));
    const all = off.concat(lib.items);
    let html;
    if (all.length) html = all.map(cardHTML).join('');
    else if (q) html = '<div class="empty"><strong>No games match "' + esc(lib.q.trim()) + '"</strong>Try a different word.</div>';
    else html = '<div class="empty"><strong>No community games yet</strong>Be the first to publish one!<div style="margin-top:14px"><button class="btn btn-primary btn-sm" data-act="publish">⬆ Publish a game</button></div></div>';
    if (lib.filter === 'community' && !lib.items.length && !q) { /* keeps the friendly empty state above */ }
    $('#libGrid').innerHTML = html;
    $('#libMore').hidden = lib.done;
  }

  /* -------------------------------------------------------------------- game */
  const CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
  function withCSP(html) {
    const meta = '<meta http-equiv="Content-Security-Policy" content="' + CSP + '">';
    return /^\s*<!doctype[^>]*>/i.test(html) ? html.replace(/^(\s*<!doctype[^>]*>)/i, '$1' + meta) : meta + html;
  }
  const played = new Set();
  let theGame = null;

  function unloadGame() {
    if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (_) { /* ignore */ } }
    $('#gameRoot').innerHTML = ''; theGame = null;
  }

  function startGame() {
    const g = theGame, box = $('#player'); if (!g || !box) return;
    $$('iframe', box).forEach(f => f.remove());
    const f = document.createElement('iframe');
    f.title = g.title; f.setAttribute('allow', 'autoplay; fullscreen; gamepad'); f.setAttribute('allowfullscreen', '');
    if (g.official) { f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-pointer-lock'); f.src = g.src; }
    else { f.setAttribute('sandbox', 'allow-scripts allow-pointer-lock'); f.srcdoc = withCSP(g.html); }
    f.addEventListener('load', () => { try { f.focus(); } catch (_) { /* ignore */ } });
    box.appendChild(f); box.classList.add('running');
    if (!g.official && !played.has(g.id)) { played.add(g.id); B.play(g.id).catch(() => { }); }
  }

  function toggleFullscreen() {
    const el = $('#player'); if (!el) return;
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    if (el.classList.contains('pseudo-fs')) { el.classList.remove('pseudo-fs'); return; }
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) { try { const p = req.call(el); if (p && p.catch) p.catch(() => el.classList.add('pseudo-fs')); } catch (_) { el.classList.add('pseudo-fs'); } }
    else el.classList.add('pseudo-fs');
  }

  async function shareGame(g) {
    const url = location.origin + location.pathname + '#/game/' + encodeURIComponent(g.id);
    if (navigator.share) { try { await navigator.share({ title: g.title, text: 'Play ' + g.title + ' on PlayPixo', url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); toast('Link copied!'); } catch (_) { window.prompt('Copy this link:', url); }
  }

  function download(name, text, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  async function viewGame(id) {
    const root = $('#gameRoot');
    root.innerHTML = '<p class="muted" style="padding:50px 0">Loading…</p>';
    let g = OFFICIAL.find(o => o.id === id) || null;
    try { if (!g) g = await B.getGame(id); }
    catch (e) { if (current.name === 'game') root.innerHTML = '<div class="empty" style="margin-top:40px"><strong>Could not load this game</strong>' + esc(e.message) + '</div>'; return; }
    if (current.name !== 'game' || current.arg !== id) return;
    if (!g) { root.innerHTML = '<div class="empty" style="margin-top:40px"><strong>Game not found</strong>It may have been removed. <a class="link" href="#/library">Back to the library</a></div>'; return; }

    theGame = g; document.title = g.title + ' – PlayPixo';
    const me = B.user();
    const mine = !!(me && g.author_id && me.id === g.author_id);
    const liked = (!g.official && me) ? await B.hasLiked(g.id).catch(() => false) : false;
    if (current.name !== 'game' || current.arg !== id) return;
    const canSource = !g.official && (g.open_source || mine);
    const t = safeThumb(g.thumb);

    root.innerHTML =
      '<a class="back" href="#/library">← Library</a><div class="gp"><div>' +
      '<div class="player" id="player"><button class="start" id="btnStart" aria-label="Play ' + esc(g.title) + '">' +
      (t ? '<img class="bgimg" src="' + esc(t) + '" alt="">' : '<div class="ph" style="--h:' + hue(g.id + g.title) + '"></div>') +
      '<span class="big"><b>▶</b>CLICK TO PLAY</span></button><button class="btn btn-sm xfs" id="btnXfs">✕ Exit fullscreen</button></div>' +
      '<div class="bar"><button class="btn btn-ghost btn-sm" id="btnFs">⛶ Fullscreen</button><button class="btn btn-ghost btn-sm" id="btnRestart">↻ Restart</button>' +
      (g.official ? '' : '<button class="btn btn-ghost btn-sm" id="btnLike" aria-pressed="' + liked + '"><span id="likeIcon">' + (liked ? '♥' : '♡') + '</span> <span id="likeN">' + fmt(g.likes) + '</span></button>') +
      '<button class="btn btn-ghost btn-sm" id="btnShare">🔗 Share</button>' +
      (g.official ? '' : '<button class="btn btn-ghost btn-sm" id="btnReport">⚑ Report</button>') +
      (canSource ? '<button class="btn btn-ghost btn-sm" id="btnRemix">🔓 Remix in Studio</button><button class="btn btn-ghost btn-sm" id="btnDownload">⬇ Download .html</button>' : '') +
      '</div></div>' +
      '<aside class="panel"><h1>' + esc(g.title) + '</h1><p class="by">by ' + esc(g.author_name) + (g.official ? '' : ' · ' + ago(g.created_at)) + '</p>' +
      (g.official ? '<div class="tags" style="margin-top:10px">' + g.tags.map(x => '<span class="tag">' + esc(x) + '</span>').join('') + '</div>' : '') +
      '<p class="desc">' + esc(g.description || (g.official ? '' : 'No description yet.')) + '</p>' +
      (g.official ? '<h3 style="font-size:.95rem">Controls</h3><table class="keys">' + g.controls.map(c => '<tr><td><kbd>' + esc(c[0]) + '</kbd></td><td>' + esc(c[1]) + '</td></tr>').join('') + '</table><p class="fine" style="margin-top:8px">On phones, on-screen buttons appear. Rotate to landscape.</p>' : '') +
      (g.official ? '' : '<div class="kv"><span>Plays</span><b>' + fmt(g.plays) + '</b><span>Source</span><b id="srcState">' + (g.open_source ? '🔓 Open source' : '🔒 Locked') + '</b></div>') +
      (mine ? '<div class="bar"><button class="btn btn-ghost btn-sm" id="btnToggleSrc">' + (g.open_source ? '🔒 Make locked' : '🔓 Make open source') + '</button><button class="btn btn-danger btn-sm" id="btnDelete">🗑 Delete</button></div>' : '') +
      '<div class="lic">' + (g.official ? esc(g.license) : (g.open_source ? '🔓 The creator shared this game as open source. You can download it and remix it.' : (mine ? '🔒 Locked for everyone else. As the creator you can still download and remix it.' : '🔒 Locked: all rights reserved by the creator. Play only; no download or remix.'))) + '</div></aside></div>';

    $('#btnStart').addEventListener('click', () => {
      startGame();
      // On phones the game needs the whole screen (and landscape), so go fullscreen automatically.
      if (window.matchMedia && matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 900) toggleFullscreen();
    });
    $('#btnFs').addEventListener('click', () => { if (!$('#player').classList.contains('running')) startGame(); toggleFullscreen(); });
    $('#btnXfs').addEventListener('click', toggleFullscreen);
    $('#btnRestart').addEventListener('click', startGame);
    $('#btnShare').addEventListener('click', () => shareGame(g));

    const likeBtn = $('#btnLike');
    if (likeBtn) likeBtn.addEventListener('click', async () => {
      if (!B.user()) { openAuth('login', 'Log in to like games.'); return; }
      try {
        const r = await B.like(g.id);
        $('#likeIcon').textContent = r.liked ? '♥' : '♡'; $('#likeN').textContent = fmt(r.likes); likeBtn.setAttribute('aria-pressed', String(r.liked));
      } catch (e) { toast(e.message); }
    });
    const rep = $('#btnReport');
    if (rep) rep.addEventListener('click', async () => {
      if (!B.user()) { openAuth('login', 'Log in to report a game.'); return; }
      const why = await ask({ title: 'Report this game', text: 'Tell us what is wrong. Reports are read by the site owner.', ok: 'Send report', input: { min: 3, minMsg: 'Please write at least a few words.', placeholder: 'What is the problem?' } });
      if (!why) return;
      try { await B.report(g.id, why); toast('Thanks, your report was sent.'); } catch (e) { toast(e.message); }
    });
    const dl = $('#btnDownload');
    if (dl) dl.addEventListener('click', () => download(slug(g.title) + '.html', g.html, 'text/html'));
    const rm = $('#btnRemix');
    if (rm) rm.addEventListener('click', async () => {
      const proj = await B.getSource(g.id);
      if (!proj) { toast('This game has no editable project. You can still download the .html file.'); return; }
      const ok = await ask({ title: 'Remix in the Studio?', text: 'This replaces the project currently saved in your Studio. Use "⬇ JSON" in the Studio first if you want to keep it.', ok: 'Open in Studio' });
      if (!ok) return;
      try { localStorage.setItem(STUDIO_SAVE_KEY, JSON.stringify(Object.assign({}, proj, { name: String(proj.name || g.title).slice(0, 40) + ' (remix)' }))); }
      catch (_) { toast('Could not copy the project into the Studio.'); return; }
      location.hash = '#/studio';
    });
    const tg = $('#btnToggleSrc');
    if (tg) tg.addEventListener('click', async () => {
      try { await B.updateGame(g.id, { open_source: !g.open_source }); toast(g.open_source ? 'Now locked' : 'Now open source'); viewGame(g.id); } catch (e) { toast(e.message); }
    });
    const del = $('#btnDelete');
    if (del) del.addEventListener('click', async () => {
      const ok = await ask({ title: 'Delete this game?', text: 'It disappears from the library for everyone. This cannot be undone.', ok: 'Delete', danger: true });
      if (!ok) return;
      try { await B.deleteGame(g.id); toast('Game deleted'); location.hash = '#/account'; } catch (e) { toast(e.message); }
    });
  }

  /* ----------------------------------------------------------------- account */
  async function viewAccount() {
    const root = $('#accountRoot'), me = B.user();
    if (!me) {
      root.innerHTML = '<div class="page-head"><h1 class="page-title">Your account</h1></div><div class="panel" style="margin-top:20px;max-width:560px"><h2 style="font-size:1.2rem">You are browsing as a guest</h2>' +
        '<p class="muted" style="margin:8px 0 16px">You can play every game and use the Studio as a guest. Log in to publish games and manage them here.</p>' +
        '<div class="cta"><button class="btn btn-primary" data-act="login">Log in</button><button class="btn btn-ghost" data-act="signup">Create account</button></div></div>';
      return;
    }
    root.innerHTML = '<p class="muted" style="padding:50px 0">Loading…</p>';
    let games = [];
    try { games = await B.myGames(); } catch (e) { root.innerHTML = '<div class="empty" style="margin-top:40px"><strong>Could not load your games</strong>' + esc(e.message) + '</div>'; return; }
    if (current.name !== 'account') return;
    root.innerHTML = '<div class="page-head"><div><h1 class="page-title">' + esc(me.name) + '</h1><p class="muted">' + esc(me.email) + '</p></div>' +
      '<div class="cta"><button class="btn btn-primary" data-act="publish">⬆ Publish a game</button><button class="btn btn-ghost" data-act="logout">Log out</button></div></div>' +
      '<h2 class="sec-title">My games</h2><div class="rows">' + (games.length ? games.map(g =>
        '<div class="row"><a class="art" href="#/game/' + encodeURIComponent(g.id) + '">' + art(g) + '</a><div><h3>' + esc(g.title) + '</h3><p class="by">' + (g.open_source ? '🔓 Open source' : '🔒 Locked') + ' · ▶ ' + fmt(g.plays) + ' · ♥ ' + fmt(g.likes) + ' · ' + ago(g.created_at) + '</p></div>' +
        '<div class="acts"><a class="btn btn-ghost btn-sm" href="#/game/' + encodeURIComponent(g.id) + '">View</a><button class="btn btn-ghost btn-sm" data-toggle="' + esc(g.id) + '" data-open="' + (g.open_source ? 1 : 0) + '">' + (g.open_source ? 'Make locked' : 'Make open') + '</button><button class="btn btn-danger btn-sm" data-del="' + esc(g.id) + '">Delete</button></div></div>').join('')
        : '<div class="empty"><strong>You have not published anything yet</strong>Build a game in the Studio, then press Publish.<div style="margin-top:14px"><button class="btn btn-primary btn-sm" data-act="publish">⬆ Publish a game</button></div></div>') + '</div>';
  }

  /* ------------------------------------------------------------------- about */
  function viewAbout() {
    const url = CFG.repoUrl || '#';
    ['#repoLink', '#repoLink2'].forEach(s => { const a = $(s); if (a) a.href = url; });
  }

  /* ------------------------------------------------------------------ studio */
  function showStudio() {
    const w = $('#studioWrap');
    if (!w.firstChild) {
      const f = document.createElement('iframe');
      f.id = 'studioFrame'; f.title = 'PlayPixo Studio'; f.src = 'studio.html'; f.setAttribute('allow', 'fullscreen; clipboard-write');
      w.appendChild(f);
    }
    w.hidden = false; document.body.classList.add('studio-open');
  }
  function hideStudio() {
    const w = $('#studioWrap'); if (!w || w.hidden) return;
    w.hidden = true; w.innerHTML = ''; document.body.classList.remove('studio-open');
  }

  /* ----------------------------------------------------------------- publish */
  let pub = null;

  function placeholderThumb(title) {
    const h = hue(title || 'game');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(' + h + ',70%,32%)"/><stop offset="1" stop-color="hsl(' + ((h + 50) % 360) + ',70%,14%)"/></linearGradient></defs><rect width="320" height="180" fill="url(#g)"/><text x="160" y="104" font-family="monospace" font-size="44" font-weight="bold" fill="white" fill-opacity=".85" text-anchor="middle">' + esc(initials(title || 'GAME')) + '</text></svg>';
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }
  const refreshPubThumb = () => { $('#pubThumb').src = (pub && pub.thumb) || placeholderThumb($('#pubTitle').value); };

  function openPublish(pre) {
    pre = pre || {};
    if (!B.user()) { pending = pre; openAuth('login', 'Log in to publish your game. It only takes a minute.'); return; }
    pub = { html: pre.html || '', project: pre.project || null, thumb: safeThumb(pre.thumb) ? pre.thumb : null, fromStudio: !!pre.html };
    $('#pubTitle').value = pre.title || ''; $('#pubDesc').value = ''; $('#pubOk').checked = false; $('#pubErr').textContent = '';
    $('#pubFile').value = ''; $('#pubThumbFile').value = '';
    $('[name=pubSrc][value=locked]').checked = true;
    $('#pubFileRow').hidden = pub.fromStudio; $('#pubFromStudio').hidden = !pub.fromStudio;
    refreshPubThumb(); openModal('publishModal');
  }

  async function imageToThumb(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read that image.')); i.src = url; });
      const c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d');
      const r = Math.max(320 / img.width, 180 / img.height), w = img.width * r, h = img.height * r;
      x.fillStyle = '#070b14'; x.fillRect(0, 0, 320, 180); x.drawImage(img, (320 - w) / 2, (180 - h) / 2, w, h);
      for (const q of [0.72, 0.6, 0.5, 0.4]) { const d = c.toDataURL('image/jpeg', q); if (d.length <= 58000) return d; }
      return c.toDataURL('image/jpeg', 0.3);
    } finally { URL.revokeObjectURL(url); }
  }

  function wirePublish() {
    $('#pubTitle').addEventListener('input', () => { if (pub && !pub.thumb) refreshPubThumb(); });
    $('#pubFile').addEventListener('change', async e => {
      const f = e.target.files[0], err = $('#pubErr'); err.textContent = ''; if (!f || !pub) return;
      if (f.size > B.limits.MAX_HTML) { err.textContent = 'That file is too big (limit is 1.5 MB).'; e.target.value = ''; pub.html = ''; return; }
      const txt = await f.text();
      if (!/<\s*(html|body|script|canvas)/i.test(txt)) { err.textContent = 'That does not look like an HTML game file.'; e.target.value = ''; pub.html = ''; return; }
      pub.html = txt; pub.project = null;
      if (!$('#pubTitle').value) {
        const m = txt.match(/<title>([^<]{2,60})<\/title>/i);
        $('#pubTitle').value = (m ? m[1] : f.name.replace(/\.html?$/i, '').replace(/[-_]+/g, ' ')).trim().slice(0, 60);
        refreshPubThumb();
      }
    });
    $('#pubThumbFile').addEventListener('change', async e => {
      const f = e.target.files[0], err = $('#pubErr'); if (!f || !pub) return;
      try { pub.thumb = await imageToThumb(f); refreshPubThumb(); err.textContent = ''; } catch (ex) { err.textContent = ex.message; }
    });
    $('#pubForm').addEventListener('submit', async e => {
      e.preventDefault(); const err = $('#pubErr'); err.textContent = '';
      const title = $('#pubTitle').value.trim();
      if (!pub || !pub.html) { err.textContent = 'Choose your game file first.'; return; }
      if (title.length < 2) { err.textContent = 'Please add a title (2 or more characters).'; return; }
      if (!$('#pubOk').checked) { err.textContent = 'Please confirm you have the right to share this game.'; return; }
      const btn = $('#pubSubmit'); btn.disabled = true; btn.textContent = 'Publishing…';
      try {
        const g = await B.createGame({ title, description: $('#pubDesc').value, thumb: pub.thumb, html: pub.html, project: pub.project, open_source: $('[name=pubSrc]:checked').value === 'open' });
        closeModal('publishModal'); pub = null; toast('Published! 🎉'); location.hash = '#/game/' + encodeURIComponent(g.id);
      } catch (ex) { err.textContent = ex.message || 'Could not publish. Please try again.'; }
      finally { btn.disabled = false; btn.textContent = 'Publish'; }
    });
  }

  /* ----------------------------------------------------- messages from frames */
  window.addEventListener('message', e => {
    const d = e.data || {};
    const sf = $('#studioFrame');
    if (sf && e.source === sf.contentWindow) {
      if (d.type === 'pp-close-studio') location.hash = '#/library';
      else if (d.type === 'pp-publish') openPublish({ title: d.title, html: d.html, project: d.project, thumb: d.thumb });
      return;
    }
    const gf = $('#player iframe');
    if (gf && e.source === gf.contentWindow && d.type === 'pp-exit') location.hash = '#/library';
  });

  /* --------------------------------------------------------------- hero art */
  function initHero() {
    const c = $('#heroCanvas'); if (!c) return;
    const g = c.getContext('2d'), W = 480, H = 300;
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stars = Array.from({ length: 46 }, () => ({ x: Math.random() * W, y: Math.random() * 150, s: Math.random() < 0.2 ? 3 : 2, p: Math.random() * 6 }));
    const HERO = ['..1111..', '.111111.', '.122122.', '.111111.', '..3333..', '.333333.', '.3.33.3.', '..3..3..'];
    const COL = { 1: '#fcd5b0', 2: '#111827', 3: '#6366f1' };
    let vis = true;
    if ('IntersectionObserver' in window) new IntersectionObserver(es => { vis = es[0].isIntersecting; }).observe(c);
    const rect = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), w, h); };

    function draw(t) {
      const sky = g.createLinearGradient(0, 0, 0, 220); sky.addColorStop(0, '#0b1030'); sky.addColorStop(1, '#3b2a6b');
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      stars.forEach(s => { g.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(t * 1.5 + s.p)); rect(s.x, s.y, s.s, s.s, '#fff'); }); g.globalAlpha = 1;
      rect(360, 40, 36, 36, '#fde68a'); rect(368, 36, 20, 4, '#fde68a'); rect(368, 76, 20, 4, '#fde68a');
      for (let l = 0; l < 2; l++) {
        const sp = 18 + l * 26, base = 210 - l * 26; g.fillStyle = l ? '#1f2a5a' : '#2a2160';
        for (let x = -16; x < W + 16; x += 16) { const o = Math.floor((x + t * sp) / 16); const h = 22 + ((o * 37 + l * 11) % 7) * 9; g.fillRect(x - ((t * sp) % 16), base - h, 16, h + 30); }
      }
      rect(0, 232, W, 68, '#16203f'); rect(0, 232, W, 6, '#22d3ee');
      const off = (t * 110) % 32; for (let x = -32; x < W + 32; x += 32) rect(x - off, 238, 16, 4, '#2a3a70'), rect(x - off + 12, 262, 16, 4, '#202d5c');
      for (let i = 0; i < 4; i++) { const x = ((i * 150 - t * 110 + 600) % 660) - 60, y = 150 + Math.sin(t * 3 + i) * 6; rect(x, y, 14, 14, '#fbbf24'); rect(x + 3, y + 3, 8, 8, '#fde68a'); }
      const ph = (t * 1.2) % 2, jump = ph < 0.9 ? Math.sin(ph / 0.9 * Math.PI) * 70 : 0, hy = 192 - jump, hx = 120;
      for (let r = 0; r < 8; r++) for (let q = 0; q < 8; q++) { const k = HERO[r][q]; if (k !== '.') rect(hx + q * 5, hy + r * 5 + (jump ? 0 : (Math.floor(t * 10) % 2)), 5, 5, COL[k]); }
      g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(hx + 4 + jump * 0.1, 234, 32 - jump * 0.2, 4);
    }
    function frame(ms) { if (vis && !document.hidden) draw(ms / 1000); if (!reduce) requestAnimationFrame(frame); }
    if (reduce) draw(3); else requestAnimationFrame(frame);
  }

  /* -------------------------------------------------------------------- init */
  function init() {
    const authType = B.consumeAuthHash && B.consumeAuthHash();
    if (authType) history.replaceState(null, '', location.pathname + location.search + '#/');

    const rb = $('#modeRibbon');
    rb.textContent = B.mode === 'cloud' ? 'Live library' : 'Demo mode · saved in this browser';
    rb.className = 'ribbon' + (B.mode === 'cloud' ? ' cloud' : '');

    let downOnBack = false;
    document.addEventListener('mousedown', e => { downOnBack = e.target.classList && e.target.classList.contains('modal-back'); });
    document.addEventListener('click', e => {
      const a = e.target.closest('[data-act]');
      if (a) {
        const k = a.dataset.act;
        if (k === 'login') openAuth('login'); else if (k === 'signup') openAuth('signup');
        else if (k === 'publish') { closeMenu(); openPublish({}); }
        else if (k === 'logout') { closeMenu(); doLogout(); } else if (k === 'menu') toggleMenu();
        return;
      }
      if (!e.target.closest('#acct')) closeMenu();
      const x = e.target.closest('[data-close]'); if (x) { dismiss(x.closest('.modal-back')); return; }
      if (downOnBack && e.target.classList.contains('modal-back')) { dismiss(e.target); return; }
      const tg = e.target.closest('[data-toggle]');
      if (tg) {
        B.updateGame(tg.dataset.toggle, { open_source: tg.dataset.open !== '1' }).then(viewAccount).catch(err => toast(err.message)); return;
      }
      const dl = e.target.closest('[data-del]');
      if (dl) {
        ask({ title: 'Delete this game?', text: 'It disappears from the library for everyone. This cannot be undone.', ok: 'Delete', danger: true }).then(ok => {
          if (ok) B.deleteGame(dl.dataset.del).then(() => { toast('Game deleted'); viewAccount(); }).catch(err => toast(err.message));
        });
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      const open = $$('.modal-back.open').pop();
      if (open) dismiss(open); else { const p = $('#player.pseudo-fs'); if (p) p.classList.remove('pseudo-fs'); closeMenu(); }
    });

    wireAuth(); wirePublish(); renderAcct(); initHero();
    window.addEventListener('hashchange', route);
    route();
    if (authType === 'recovery') openModal('pwModal');
    else if (authType) { renderAcct(); toast('Email confirmed. Welcome to PlayPixo!'); }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
