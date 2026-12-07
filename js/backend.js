/*
  PlayPixo backends (open source, MIT)

  Two interchangeable implementations behind one API:
    - Demo   : accounts + games live only in this browser (IndexedDB / localStorage).
    - Cloud  : real email accounts + a shared library, via a free Supabase project (REST).

  The site picks Cloud automatically when config.js has a Supabase URL and anon key.
*/
(function () {
  'use strict';

  const CFG = window.PLAYPIXO_CONFIG || {};
  const CLOUD = !!(CFG.supabaseUrl && CFG.supabaseAnonKey);
  const MAX_HTML = 1500000;           // 1.5 MB per game
  const MAX_PROJECT = 2000000;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const META_COLS = 'id,author_id,author_name,title,description,thumb,open_source,plays,likes,created_at';

  /* ---------------------------------------------------------------- helpers */
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (_) { /* ignore */ } }
  };
  const uid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
  const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n);
  const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);

  function validateGame(g) {
    const title = clean(g.title, 60);
    if (title.length < 2) throw new Error('Please give your game a title (2+ characters).');
    const html = String(g.html || '');
    if (!html.trim()) throw new Error('No game file found.');
    if (html.length > MAX_HTML) throw new Error('That game is too big (limit is 1.5 MB).');
    const thumb = (typeof g.thumb === 'string' && g.thumb.length <= 60000 &&
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(g.thumb)) ? g.thumb : null;
    let project = (g.project && typeof g.project === 'object') ? g.project : null;
    if (project) { try { if (JSON.stringify(project).length > MAX_PROJECT) project = null; } catch (_) { project = null; } }
    return { title, description: clean(g.description, 500), html, thumb, project, open_source: !!g.open_source };
  }
  const meta = g => { const o = {}; META_COLS.split(',').forEach(k => { o[k] = g[k]; }); return o; };

  /* =============================================================== DEMO MODE */
  const idb = (function () {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('Your browser cannot store games locally.'));
      const r = indexedDB.open('playpixo', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('games', { keyPath: 'id' });
        r.result.createObjectStore('sources', { keyPath: 'game_id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
    const run = (store, mode, fn) => open().then(db => new Promise((res, rej) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => res(req ? req.result : undefined);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    }));
    return {
      all: s => run(s, 'readonly', st => st.getAll()),
      get: (s, k) => run(s, 'readonly', st => st.get(k)),
      put: (s, v) => run(s, 'readwrite', st => st.put(v)),
      del: (s, k) => run(s, 'readwrite', st => st.delete(k))
    };
  })();

  async function hashPw(pw, salt) {
    if (!(window.crypto && crypto.subtle)) throw new Error('This browser cannot create demo accounts securely.');
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: 120000, hash: 'SHA-256' }, key, 256);
    return Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  const sortRows = (rows, sort) => rows.sort((a, b) =>
    sort === 'plays' ? (b.plays - a.plays) || (b.created_at < a.created_at ? -1 : 1)
      : sort === 'likes' ? (b.likes - a.likes) || (b.created_at < a.created_at ? -1 : 1)
        : (b.created_at < a.created_at ? -1 : b.created_at > a.created_at ? 1 : 0));

  const Demo = {
    mode: 'demo',
    user() { return LS.get('pp_session', null); },
    async signUp({ email, password, username }) {
      email = clean(email, 120).toLowerCase();
      if (!isEmail(email)) throw new Error('Please enter a valid email address.');
      if (String(password || '').length < 8) throw new Error('Password must be at least 8 characters.');
      const users = LS.get('pp_users', []);
      if (users.some(u => u.email === email)) throw new Error('This email is already registered here. Try logging in.');
      const salt = uid();
      const u = { id: uid(), email, name: clean(username, 24) || email.split('@')[0], salt, hash: await hashPw(password, salt) };
      users.push(u); LS.set('pp_users', users);
      LS.set('pp_session', { id: u.id, email: u.email, name: u.name });
      return { user: Demo.user() };
    },
    async signIn({ email, password }) {
      email = clean(email, 120).toLowerCase();
      const u = LS.get('pp_users', []).find(x => x.email === email);
      if (!u || (await hashPw(password || '', u.salt)) !== u.hash) throw new Error('Wrong email or password.');
      LS.set('pp_session', { id: u.id, email: u.email, name: u.name });
      return { user: Demo.user() };
    },
    async signOut() { LS.del('pp_session'); },
    async recover() { throw new Error('Password reset needs the cloud database. In demo mode, just create a new account.'); },
    async updatePassword() { throw new Error('Not available in demo mode.'); },
    consumeAuthHash() { return null; },

    async listGames({ q = '', sort = 'new', limit = 24, offset = 0 } = {}) {
      let rows = (await idb.all('games')).map(meta);
      q = String(q).trim().toLowerCase();
      if (q) rows = rows.filter(g => g.title.toLowerCase().includes(q) || g.author_name.toLowerCase().includes(q));
      return sortRows(rows, sort).slice(offset, offset + limit);
    },
    async getGame(id) {
      const g = await idb.get('games', id);
      return g ? Object.assign(meta(g), { html: g.html }) : null;
    },
    async myGames() {
      const me = Demo.user(); if (!me) return [];
      return sortRows((await idb.all('games')).filter(g => g.author_id === me.id).map(meta), 'new');
    },
    async createGame(input) {
      const me = Demo.user(); if (!me) throw new Error('Please log in to publish.');
      const v = validateGame(input);
      const id = uid();
      const row = { id, author_id: me.id, author_name: me.name, title: v.title, description: v.description, thumb: v.thumb,
        html: v.html, open_source: v.open_source, plays: 0, likes: 0, created_at: new Date().toISOString() };
      await idb.put('games', row);
      if (v.project) await idb.put('sources', { game_id: id, project: v.project });
      return meta(row);
    },
    async updateGame(id, patch) {
      const me = Demo.user(); const g = await idb.get('games', id);
      if (!me || !g || g.author_id !== me.id) throw new Error('You can only edit your own games.');
      if ('open_source' in patch) g.open_source = !!patch.open_source;
      if ('title' in patch) g.title = clean(patch.title, 60) || g.title;
      if ('description' in patch) g.description = clean(patch.description, 500);
      await idb.put('games', g); return meta(g);
    },
    async deleteGame(id) {
      const me = Demo.user(); const g = await idb.get('games', id);
      if (!me || !g || g.author_id !== me.id) throw new Error('You can only delete your own games.');
      await idb.del('games', id); await idb.del('sources', id);
    },
    async getSource(id) {
      const me = Demo.user(); const g = await idb.get('games', id);
      if (!g || !(g.open_source || (me && g.author_id === me.id))) return null;
      const s = await idb.get('sources', id);
      return s ? s.project : null;
    },
    async hasLiked(id) { const me = Demo.user(); return !!me && (LS.get('pp_likes', {})[me.id] || []).includes(id); },
    async like(id) {
      const me = Demo.user(); if (!me) throw new Error('Log in to like games.');
      const g = await idb.get('games', id); if (!g) throw new Error('Game not found.');
      const all = LS.get('pp_likes', {}); const mine = all[me.id] || [];
      const i = mine.indexOf(id); let liked;
      if (i >= 0) { mine.splice(i, 1); g.likes = Math.max(0, g.likes - 1); liked = false; } else { mine.push(id); g.likes += 1; liked = true; }
      all[me.id] = mine; LS.set('pp_likes', all); await idb.put('games', g);
      return { liked, likes: g.likes };
    },
    async play(id) { const g = await idb.get('games', id); if (g) { g.plays += 1; await idb.put('games', g); } },
    async report(id, reason) {
      const r = LS.get('pp_reports', []); r.push({ id, reason: clean(reason, 300), at: new Date().toISOString() }); LS.set('pp_reports', r);
    }
  };

  /* ============================================================ CLOUD (SUPABASE) */
  const Cloud = (function () {
    const base = String(CFG.supabaseUrl || '').replace(/\/+$/, '');
    const anon = CFG.supabaseAnonKey;
    let session = LS.get('pp_cloud_session', null);

    const setSession = s => { session = s; if (s) LS.set('pp_cloud_session', s); else LS.del('pp_cloud_session'); };
    const normalize = r => {
      const s = { access_token: r.access_token, refresh_token: r.refresh_token, user: r.user || (session && session.user) || null };
      s.expires_at = r.expires_at || (Math.floor(Date.now() / 1000) + (r.expires_in || 3600));
      return s;
    };
    const userOf = s => (s && s.user && s.user.id) ? {
      id: s.user.id, email: s.user.email || '',
      name: (s.user.user_metadata && s.user.user_metadata.username) || String(s.user.email || 'player').split('@')[0]
    } : null;

    async function raw(path, { method = 'GET', body, headers = {}, auth = true } = {}) {
      const h = Object.assign({ apikey: anon, 'Content-Type': 'application/json' }, headers);
      h.Authorization = 'Bearer ' + ((auth && session && session.access_token) || anon);
      let res;
      try { res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }); }
      catch (_) { throw new Error('Cannot reach the PlayPixo database. Check your internet connection.'); }
      const text = await res.text(); let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
      if (!res.ok) {
        const msg = (data && (data.error_description || data.msg || data.message || data.error || data.hint)) || ('HTTP ' + res.status);
        const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
        err.status = res.status; throw err;
      }
      return data;
    }

    async function fresh() {
      if (!session) return;
      const now = Math.floor(Date.now() / 1000);
      if (session.expires_at && session.expires_at - now < 90) {
        try {
          const r = await raw('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token }, auth: false });
          setSession(normalize(r));
        } catch (e) { if (e.status === 400 || e.status === 401 || e.status === 403) setSession(null); }
      }
    }
    const api = async (path, opts) => { await fresh(); return raw(path, opts); };

    return {
      mode: 'cloud',
      user() { return userOf(session); },

      async signUp({ email, password, username }) {
        email = clean(email, 120).toLowerCase();
        if (!isEmail(email)) throw new Error('Please enter a valid email address.');
        if (String(password || '').length < 8) throw new Error('Password must be at least 8 characters.');
        const r = await raw('/auth/v1/signup', { method: 'POST', auth: false, body: { email, password, data: { username: clean(username, 24) } } });
        if (r && r.access_token) { setSession(normalize(r)); return { user: userOf(session) }; }
        if (r && Array.isArray(r.identities) && r.identities.length === 0) throw new Error('This email is already registered. Try logging in.');
        return { needsConfirm: true };
      },
      async signIn({ email, password }) {
        const r = await raw('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email: clean(email, 120).toLowerCase(), password } });
        setSession(normalize(r)); return { user: userOf(session) };
      },
      async signOut() {
        try { if (session) await raw('/auth/v1/logout', { method: 'POST' }); } catch (_) { /* ignore */ }
        setSession(null);
      },
      async recover(email) {
        const redirect = encodeURIComponent(location.origin + location.pathname);
        await raw('/auth/v1/recover?redirect_to=' + redirect, { method: 'POST', auth: false, body: { email: clean(email, 120).toLowerCase() } });
      },
      async updatePassword(pw) {
        if (String(pw || '').length < 8) throw new Error('Password must be at least 8 characters.');
        await api('/auth/v1/user', { method: 'PUT', body: { password: pw } });
      },
      /* Email-confirmation and password-reset links come back as  #access_token=...&type=recovery  */
      consumeAuthHash() {
        const h = location.hash.replace(/^#/, '');
        if (!/(^|&)access_token=/.test(h)) return null;
        const p = new URLSearchParams(h);
        const at = p.get('access_token'), rt = p.get('refresh_token');
        if (!at) return null;
        const exp = parseInt(p.get('expires_at') || '0', 10) || (Math.floor(Date.now() / 1000) + (parseInt(p.get('expires_in') || '3600', 10)));
        let user = null;
        try { const pl = JSON.parse(atob(at.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); user = { id: pl.sub, email: pl.email, user_metadata: pl.user_metadata || {} }; } catch (_) { /* ignore */ }
        setSession({ access_token: at, refresh_token: rt, expires_at: exp, user });
        return p.get('type') || 'signup';
      },

      async listGames({ q = '', sort = 'new', limit = 24, offset = 0 } = {}) {
        const order = sort === 'plays' ? 'plays.desc,created_at.desc' : sort === 'likes' ? 'likes.desc,created_at.desc' : 'created_at.desc';
        let qs = 'select=' + META_COLS + '&order=' + order + '&limit=' + limit + '&offset=' + offset;
        const s = String(q).replace(/[%*(),.:"\\]/g, ' ').trim().slice(0, 40);
        if (s) { const e = encodeURIComponent(s); qs += '&or=(title.ilike.*' + e + '*,author_name.ilike.*' + e + '*)'; }
        return (await api('/rest/v1/games?' + qs)) || [];
      },
      async getGame(id) {
        if (!UUID.test(id)) return null;
        try {
          return await api('/rest/v1/games?id=eq.' + id + '&select=' + META_COLS + ',html', { headers: { Accept: 'application/vnd.pgrst.object+json' } });
        } catch (e) { if (e.status === 406 || e.status === 404) return null; throw e; }
      },
      async myGames() {
        const me = userOf(session); if (!me) return [];
        return (await api('/rest/v1/games?author_id=eq.' + me.id + '&select=' + META_COLS + '&order=created_at.desc')) || [];
      },
      async createGame(input) {
        const me = userOf(session); if (!me) throw new Error('Please log in to publish.');
        const v = validateGame(input);
        const rows = await api('/rest/v1/games', { method: 'POST', headers: { Prefer: 'return=representation' },
          body: { author_name: me.name, title: v.title, description: v.description, thumb: v.thumb, html: v.html, open_source: v.open_source } });
        const row = Array.isArray(rows) ? rows[0] : rows;
        if (v.project && row) {
          try { await api('/rest/v1/game_sources', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: { game_id: row.id, project: v.project } }); }
          catch (_) { /* the game is published; remixing just won't be available */ }
        }
        return meta(row);
      },
      async updateGame(id, patch) {
        const body = {};
        if ('open_source' in patch) body.open_source = !!patch.open_source;
        if ('title' in patch) body.title = clean(patch.title, 60);
        if ('description' in patch) body.description = clean(patch.description, 500);
        const rows = await api('/rest/v1/games?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body });
        return Array.isArray(rows) && rows[0] ? meta(rows[0]) : null;
      },
      async deleteGame(id) { await api('/rest/v1/games?id=eq.' + id, { method: 'DELETE' }); },
      async getSource(id) {
        try {
          const rows = await api('/rest/v1/game_sources?game_id=eq.' + id + '&select=project');
          return rows && rows[0] ? rows[0].project : null;
        } catch (_) { return null; }
      },
      async hasLiked(id) {
        if (!userOf(session)) return false;
        try { const r = await api('/rest/v1/game_likes?game_id=eq.' + id + '&select=game_id'); return !!(r && r.length); } catch (_) { return false; }
      },
      async like(id) {
        if (!userOf(session)) throw new Error('Log in to like games.');
        return api('/rest/v1/rpc/toggle_like', { method: 'POST', body: { gid: id } });
      },
      async play(id) { try { await api('/rest/v1/rpc/increment_plays', { method: 'POST', body: { gid: id } }); } catch (_) { /* ignore */ } },
      async report(id, reason) {
        await api('/rest/v1/reports', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: { game_id: id, reason: clean(reason, 300) } });
      }
    };
  })();

  window.PPBackend = CLOUD ? Cloud : Demo;
  window.PPBackend.limits = { MAX_HTML };
})();
