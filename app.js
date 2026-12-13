(async () => {
  'use strict';

  // Built page: the data is inlined. Plain page (no build): load games.json from next to this file.
  let data;
  try {
    const inline = document.getElementById('data');
    data = inline ? JSON.parse(inline.textContent) : await (await fetch('games.json')).json();
  } catch (e) {
    document.getElementById('grid').innerHTML = '<p class="empty">Could not load games.json.</p>';
    return;
  }
  const S = Object.assign({ title: 'Games', presenceTtl: 90, maxSession: 90, counterUrl: '', links: {}, tabNames: ['Games'], admin: {} }, data.settings);
  const prep = g => {
    g = Object.assign({ description: '', tags: [], action: 'play' }, g);
    g.description = String(g.description || '');
    g.tags = Array.isArray(g.tags) ? g.tags.map(String) : [];
    g._n = g.name.toLowerCase();
    g._d = g.description.toLowerCase();
    g._t = g.tags.map(t => t.toLowerCase());
    return g;
  };
  const staticGames = (data.games || []).map(prep);   // from games.json
  let dbGames = [];                                    // added from the site, stored in the database
  let G = staticGames;
  let byId = new Map(G.map(g => [g.id, g]));
  if (S.links.games) document.getElementById('tabGames').href = S.links.games;
  if (S.links.chat) document.getElementById('tabChat').href = S.links.chat;
  const $ = s => document.querySelector(s);
  const nf = new Intl.NumberFormat();
  const fmt = n => nf.format(n);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };

  /* ================= State ================= */
  const demo = /[?&]demo\b/.test(location.search);
  const base = (S.counterUrl || '').replace(/\/+$/, '');
  let counts = {};            // people who launched each game from this page and still have it open (used for ranking, not shown)
  let peaks = {};             // recorded highs by game id (ranking only), plus peaks._site = most people ever online at once
  let online = 1;             // people with this page open right now (at least you)
  let hist = store.get('hub.plays', {}); // { id: { n, t } }
  let query = '', tag = '', sort = 'pop', playing = null;
  let ranked = !base && !demo;
  let maxA = 1, maxP = 1;

  /* ================= Popularity, recommendations, search ================= */
  function stats() {
    maxA = Math.log1p(Math.max(0, ...G.map(g => counts[g.id] || 0))) || 1;
    maxP = Math.log1p(Math.max(0, ...G.map(g => peaks[g.id] || 0))) || 1;
  }
  // 0..1: 60% players online now, 40% recorded peak (both log-scaled so one huge game does not bury the rest)
  const pop = g => 0.6 * Math.log1p(counts[g.id] || 0) / maxA + 0.4 * Math.log1p(peaks[g.id] || 0) / maxP;

  function profile() {
    const w = {}; let tot = 0;
    for (const id in hist) {
      const g = byId.get(id); if (!g) continue;
      for (const t of g.tags) { w[t] = (w[t] || 0) + hist[id].n; tot += hist[id].n; }
    }
    return { w, tot };
  }

  function recommend(pf) {
    return G.map((g, i) => {
      const aff = Math.min(1, g.tags.reduce((s, t) => s + (pf.w[t] || 0), 0) / pf.tot);
      const s = 0.6 * aff + 0.4 * pop(g);
      // games you already played go last (they have their own "Play again" row); ties keep games.json order
      return [g, (hist[g.id] ? 0 : 10) + s - i * 1e-6];
    }).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  }

  function related(g) {
    return G.filter(o => o !== g).map(o => {
      const shared = o.tags.filter(t => g.tags.includes(t)).length;
      const union = new Set([...o.tags, ...g.tags]).size || 1;
      return [o, 0.7 * shared / union + 0.3 * pop(o)];
    }).sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]);
  }

  function search(q) {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = [];
    for (const g of G) {
      let total = 0, ok = true;
      for (const w of terms) {
        let s = 0;
        if (g._n.startsWith(w)) s = 100;
        else if (g._n.includes(' ' + w)) s = 70;
        else if (g._n.includes(w)) s = 50;
        else if (g._t.includes(w)) s = 40;
        else if (g._t.some(t => t.startsWith(w))) s = 30;
        else if (g._d.includes(w)) s = 10;
        if (!s) { ok = false; break; }
        total += s;
      }
      if (ok) out.push([g, total + pop(g)]);
    }
    return out.sort((a, b) => b[1] - a[1]).map(x => x[0]);
  }

  /* ================= Rendering ================= */
  function card(g) {
    const dl = g.action === 'download', id = esc(g.id), nm = esc(g.name);
    return `<article class="card glass" data-id="${id}">` +
      `<a class="art" href="#/game/${id}" data-name="${nm}" tabindex="-1" aria-hidden="true"><img src="${esc(g.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></a>` +
      `<h3 class="name"><a href="#/game/${id}">${nm}</a></h3>` +
      `<a class="play${dl ? ' dl' : ''}" href="${esc(g.url)}" target="_blank" rel="noopener" data-play="${id}" aria-label="${dl ? 'Download' : 'Play'} ${nm}">${dl ? 'Download' : ''}</a>` +
      `</article>`;
  }

  const rowHTML = (title, sub, list) => list.length
    ? `<section><div class="sh"><h2>${title}</h2><span class="sub">${sub}</span></div><div class="row">${list.map(card).join('')}</div></section>`
    : '';

  function renderRows() {
    if (query) { $('#rows').innerHTML = ''; return; }
    const pf = profile(), rows = [];
    if (pf.tot > 0) {
      rows.push(rowHTML('Recommended for you', 'Based on games you played and what others play', recommend(pf).slice(0, 8)));
      const recent = Object.entries(hist).sort((a, b) => b[1].t - a[1].t).map(e => byId.get(e[0])).filter(Boolean).slice(0, 8);
      rows.push(rowHTML('Play again', 'Your recent games', recent));
    } else {
      rows.push(rowHTML('Popular', 'Trending now', [...G].sort((a, b) => pop(b) - pop(a)).slice(0, 8)));
    }
    $('#rows').innerHTML = rows.join('');
  }

  function renderBrowse() {
    let list = query ? search(query) : [...G];
    if (tag) list = list.filter(g => g.tags.includes(tag));
    if (!query) list.sort(sort === 'az' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => pop(b) - pop(a));
    $('#bTitle').textContent = query ? `${list.length} result${list.length === 1 ? '' : 's'}` : 'All games';
    $('#grid').innerHTML = list.length ? list.map(card).join('') : '';
    if (!list.length) $('#grid').innerHTML = `<p class="empty">No games match${query ? ' “' + esc(query) + '”' : ''}. Try another word or tag.</p>`;
  }

  function paintOnline() {
    const el = $('#online'), v = fmt(online);
    el.textContent = v;
    el.dataset.v = v;
    const pk = $('#oPeak');
    pk.hidden = !(base || demo);
    pk.textContent = ' · peak ' + fmt(Math.max(online, peaks._site || 0));
  }

  /* ================= Game page (#/game/<id>) and views ================= */
  let homeY = 0, pageId = null, gamesLoaded = !base;

  function renderPage(g) {
    const dl = g.action === 'download', id = esc(g.id), nm = esc(g.name), rel = related(g);
    const media = g.screenshots && g.screenshots.length ? g.screenshots : [g.image];
    const rows = [['Type', dl ? 'Download' : 'Play online'], g.developer && ['Developer', g.developer], g.released && ['Released', g.released]].filter(Boolean);
    const img = (src, alt, extra = '') => `<img src="${esc(src)}" alt="${alt}" ${extra} decoding="async" referrerpolicy="no-referrer">`;
    $('#page').innerHTML =
      `<nav class="crumbs"><a href="#/">All Games</a>` +
      (g.tags[0] ? ` <i>&rsaquo;</i> <button type="button" data-tag="${esc(g.tags[0])}">${esc(g.tags[0])}</button>` : '') +
      ` <i>&rsaquo;</i> <span>${nm}</span></nav>` +
      `<h1 class="gtitle">${nm}</h1>` +
      `<div class="gcols"><div class="gmedia">` +
        `<div class="gmain art" id="gMain" data-name="${nm}">${img(media[0], nm)}</div>` +
        (media.length > 1 ? `<div class="gthumbs">${media.map((m, i) => `<button type="button" class="gthumb glass" data-shot="${esc(m)}" aria-pressed="${i === 0}" aria-label="Image ${i + 1}">${img(m, '', 'loading="lazy"')}</button>`).join('')}</div>` : '') +
      `</div><aside class="gside glass">` +
        (media[0] !== g.image ? `<div class="gcap art" data-name="${nm}">${img(g.image, '')}</div>` : '') +
        (g.description ? `<p class="desc">${esc(g.description)}</p>` : '') +
        `<dl class="ginfo">${rows.map(r => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl>` +
        (g.tags.length ? `<div class="gtags"><div class="lbl">Tags</div><div class="tags">${g.tags.map(t => `<button type="button" class="tag glass" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>` : '') +
      `</aside></div>` +
      `<div class="gbar glass"><a class="btn gplay" href="${esc(g.url)}" target="_blank" rel="noopener" data-play="${id}">${dl ? 'Download' : 'Play'}</a>` +
      `<button type="button" class="gsec glass" id="copyLink">Copy link</button>` +
      `<a class="gsec glass gback" href="#/">Back to games</a></div>` +
      (rel.length ? `<h2 class="mlt">More like this</h2><div class="row">${rel.map(card).join('')}</div>` : '');
  }

  function showView(page, fresh) {
    const wasHome = !$('#home').hidden;
    if (page && wasHome) homeY = window.scrollY;
    $('#home').hidden = page;
    $('#page').hidden = !page;
    if (page && (wasHome || fresh)) window.scrollTo(0, 0);
    else if (!page && !wasHome) window.scrollTo(0, homeY);
  }

  function route() {
    const m = /^#\/game\/([\w-]+)/.exec(location.hash);
    if (!m) { pageId = null; return showView(false); }
    const g = byId.get(m[1]), fresh = pageId !== m[1];
    pageId = m[1];
    if (g) renderPage(g);
    else $('#page').innerHTML = gamesLoaded
      ? '<nav class="crumbs"><a href="#/">All Games</a></nav><h1 class="gtitle">Game not found</h1>'
      : '<h1 class="gtitle">Loading…</h1>';
    showView(true, fresh);
  }

  function goHome() {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    route();
  }

  function show(sel, on) {
    $(sel).hidden = !on;
    document.body.classList.toggle('lock', !!document.querySelector('.overlay:not([hidden])'));
  }

  function closeAll() {
    show('#tabMenu', false);
    show('#addMenu', false);
  }

  /* ================= Player counts (Firebase Realtime Database over REST) ================= */
  const sid = sessionStorage.getItem('hub.sid') || (() => {
    const v = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(36)).join('');
    try { sessionStorage.setItem('hub.sid', v); } catch (e) {}
    return v;
  })();

  function demoData() {
    const t = Date.now() / 6e4;
    let sum = 0;
    G.forEach((g, i) => {
      let h = 0; for (const c of g.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      const b = 30 + h % 900;
      counts[g.id] = Math.round(b * (1 + 0.25 * Math.sin(t + i)));
      peaks[g.id] = Math.round(b * 2.4);
      sum += counts[g.id];
    });
    online = sum;
    peaks._site = Math.round(sum * 1.6);
  }

  function after() {
    stats();
    if (!ranked) { ranked = true; renderRows(); renderBrowse(); }
    paintOnline();
  }

  async function poll() {
    if (demo) { demoData(); return after(); }
    if (!base) return;
    try {
      const cut = Date.now() - S.presenceTtl * 1000;
      const [a, b] = await Promise.all([
        fetch(`${base}/presence.json?orderBy=%22t%22&startAt=${cut}`),
        fetch(`${base}/peaks.json`)
      ]);
      if (!a.ok || !b.ok) return;
      // Every open copy of this page has one presence entry; entries older than presenceTtl are ignored
      const presence = (await a.json()) || {};
      const c = {};
      let total = 0;
      for (const k in presence) {
        const v = presence[k]; if (!v) continue;
        total++;
        if (byId.has(v.g)) c[v.g] = (c[v.g] || 0) + 1;
      }
      counts = c;
      peaks = (await b.json()) || {};
      online = Math.max(1, total);
      const record = (key, n) => {        // the database rules only accept increases
        if (n > (peaks[key] || 0)) {
          peaks[key] = n;
          fetch(`${base}/peaks/${key}.json`, { method: 'PUT', body: String(n) }).catch(() => {});
        }
      };
      for (const id in c) record(id, c[id]);
      record('_site', online);
      after();
    } catch (e) {}
  }

  // Tell the database this page is open. Runs every 30 seconds; a closed page drops out after presenceTtl.
  function beat() {
    if (!base) return Promise.resolve();
    if (playing && Date.now() - playing.since > S.maxSession * 60000) playing = null;
    const body = { t: { '.sv': 'timestamp' } };
    if (playing) body.g = playing.id;
    return fetch(`${base}/presence/${sid}.json`, { method: 'PUT', body: JSON.stringify(body) }).catch(() => {});
  }

  function play(id) {
    hist[id] = { n: ((hist[id] && hist[id].n) || 0) + 1, t: Date.now() };
    store.set('hub.plays', hist);
    playing = { id, since: Date.now() };
    beat();
    setTimeout(renderRows, 400);
  }

  /* ================= Events ================= */
  document.addEventListener('click', e => {
    const p = e.target.closest('[data-play]');
    if (p) return play(p.dataset.play);
    const t = e.target.closest('[data-tag]');
    if (t) { setTag(t.dataset.tag); closeAll(); goHome(); $('#browse').scrollIntoView({ behavior: 'smooth' }); return; }
    const sh = e.target.closest('[data-shot]');
    if (sh) {
      const m = $('#gMain');
      m.classList.remove('noimg');
      m.innerHTML = `<img src="${esc(sh.dataset.shot)}" alt="" decoding="async" referrerpolicy="no-referrer">`;
      document.querySelectorAll('[data-shot]').forEach(b => b.setAttribute('aria-pressed', String(b === sh)));
      return;
    }
    if (e.target.closest('#copyLink')) {
      try { navigator.clipboard.writeText(location.href).then(() => toast('Link copied'), () => toast('Could not copy')); } catch (err) { toast('Could not copy'); }
      return;
    }
    if (e.target.closest('[data-close]') || e.target.classList.contains('overlay')) closeAll();
  });

  window.addEventListener('hashchange', route);

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (document.querySelector('.overlay:not([hidden])')) closeAll();
      else if (document.activeElement === $('#q')) { $('#q').value = ''; setQuery(''); }
    } else if (e.key === '/' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) {
      e.preventDefault(); $('#q').focus();
    }
  });

  document.addEventListener('error', e => {   // broken image: show the game name instead
    const i = e.target;
    if (i.tagName === 'IMG' && i.parentNode) { i.parentNode.classList.add('noimg'); i.remove(); }
  }, true);

  let timer;
  $('#q').addEventListener('input', e => { clearTimeout(timer); timer = setTimeout(() => setQuery(e.target.value.trim()), 60); });
  function setQuery(v) { if (v === query) return; query = v; if (v && !$('#page').hidden) goHome(); renderRows(); renderBrowse(); }

  $('#sort').addEventListener('change', e => { sort = e.target.value; renderBrowse(); });

  function setTag(t) {
    tag = t;
    document.querySelectorAll('#chips .chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.chip === t)));
    renderBrowse();
  }

  $('#chips').addEventListener('click', e => {
    const c = e.target.closest('.chip');
    if (c) setTag(tag === c.dataset.chip ? '' : c.dataset.chip);
  });

  /* ================= Tab name menu ================= */
  $('#openMenu').onclick = () => show('#tabMenu', true);
  $('#choices').innerHTML = S.tabNames.map(n => `<button type="button" class="glass">${esc(n)}</button>`).join('');
  $('#choices').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    document.title = b.textContent;
    try { localStorage.setItem('tabName', b.textContent); } catch (err) {}
    show('#tabMenu', false);
  });
  try { document.title = localStorage.getItem('tabName') || S.title; } catch (e) {}

  /* ================= Games list: games.json plus games added from the site ================= */
  function buildChips() {
    const n = {};
    for (const g of G) for (const t of g.tags) n[t] = (n[t] || 0) + 1;
    const list = Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b));
    $('#chips').innerHTML = list.map(t => `<button type="button" class="chip glass" data-chip="${esc(t)}" aria-pressed="${t === tag}">${esc(t)}</button>`).join('');
  }

  function setGames() {
    const ids = new Set(staticGames.map(g => g.id));
    G = [...staticGames, ...dbGames.filter(g => !ids.has(g.id))];
    byId = new Map(G.map(g => [g.id, g]));
    if (tag && !G.some(g => g.tags.includes(tag))) tag = '';
    buildChips(); stats(); renderRows(); renderBrowse();
    if (location.hash) route();
  }

  // Only accept database games that look exactly like what the form writes
  const okGame = g => g && typeof g.name === 'string' && /^https?:\/\//.test(g.url) && (g.action === 'play' || g.action === 'download') &&
    /^data:image\/(png|jpeg|webp|gif);base64,/.test(g.image || '') && /^[a-z0-9-]{1,60}$/.test(g.id);

  async function loadGames() {
    if (!base) return;
    try {
      const r = await fetch(`${base}/games.json`);
      if (!r.ok) return;
      const o = (await r.json()) || {};
      dbGames = Object.keys(o).map(id => Object.assign({}, o[id], { id })).filter(okGame).map(prep);
      if (dbGames.length) setGames();
    } catch (e) {
    } finally {
      gamesLoaded = true;
      if (!dbGames.length && location.hash) route();
    }
  }

  /* ================= Add a game (password) ================= */
  const adm = S.admin || {};
  $('#openAdd').hidden = !(base && adm.apiKey && adm.email);
  let auth = null, newImg = '', newAct = 'play', toastT;
  try { auth = JSON.parse(sessionStorage.getItem('hub.auth')); } catch (e) {}
  const token = () => (auth && auth.exp > Date.now() + 30000) ? auth.token : null;
  const slug = s => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'game';
  const canon = t => G.flatMap(g => g.tags).find(x => x.toLowerCase() === t.toLowerCase()) || t;

  function toast(t) {
    const el = $('#toast');
    el.textContent = t; el.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 2500);
  }

  function signOut(note) {
    auth = null;
    try { sessionStorage.removeItem('hub.auth'); } catch (e) {}
    addView();
    $('#loginMsg').textContent = note || '';
  }

  function addView() {
    const ok = !!token();
    $('#loginForm').hidden = ok;
    $('#addForm').hidden = !ok;
    $('#manage').hidden = !ok;
    $('#addTitle').textContent = ok ? 'Add a game' : 'Enter password';
    if (ok) renderManage();
    setTimeout(() => (ok ? $('#fName') : $('#fPass')).focus(), 0);
  }

  function renderManage() {
    $('#mList').innerHTML = dbGames.length
      ? dbGames.map(g => `<div class="mrow"><span>${esc(g.name)}</span><button type="button" data-del="${esc(g.id)}">Remove</button></div>`).join('')
      : '<p class="sub">Nothing added from the site yet.</p>';
  }

  // Shrink the logo in the browser so it can be stored as a small image (max 480x240, under about 95 KB)
  async function makeThumb(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('bad image')); i.src = url; });
      const w0 = img.naturalWidth || 480, h0 = img.naturalHeight || 240;
      let k = Math.min(1, 480 / w0, 240 / h0);
      for (let n = 0; n < 6; n++, k *= 0.8) {
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w0 * k));
        c.height = Math.max(1, Math.round(h0 * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const out = c.toDataURL('image/webp', 0.85);
        if (out.length <= 95000 && /^data:image\/(png|jpeg|webp);base64,/.test(out)) return out;
      }
      throw new Error('too big');
    } finally { URL.revokeObjectURL(url); }
  }

  function resetAdd() {
    $('#addForm').reset();
    newImg = ''; newAct = 'play';
    $('#thumb').innerHTML = '';
    [...$('#actSeg').children].forEach(c => c.setAttribute('aria-pressed', String(c.dataset.act === 'play')));
  }

  $('#openAdd').onclick = () => { show('#addMenu', true); addView(); };

  $('#loginForm').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]'), msg = $('#loginMsg');
    btn.disabled = true; msg.textContent = '';
    try {
      const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(adm.apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adm.email, password: $('#fPass').value, returnSecureToken: true })
      });
      const j = await r.json();
      if (!r.ok) {
        const m = (j.error && j.error.message) || '';
        msg.textContent = /TOO_MANY/.test(m) ? 'Too many tries. Wait a few minutes.' : /INVALID|PASSWORD|EMAIL_NOT_FOUND/.test(m) ? 'Wrong password.' : 'Could not sign in.';
        return;
      }
      auth = { token: j.idToken, exp: Date.now() + (+j.expiresIn || 3600) * 1000 };
      try { sessionStorage.setItem('hub.auth', JSON.stringify(auth)); } catch (err) {}
      $('#fPass').value = '';
      addView();
    } catch (err) {
      msg.textContent = 'Could not reach the server.';
    } finally { btn.disabled = false; }
  };

  $('#actSeg').onclick = e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    newAct = b.dataset.act;
    [...$('#actSeg').children].forEach(c => c.setAttribute('aria-pressed', String(c === b)));
  };

  $('#fFile').onchange = async e => {
    const f = e.target.files[0];
    newImg = ''; $('#thumb').innerHTML = '';
    if (!f) return;
    try {
      newImg = await makeThumb(f);
      $('#thumb').innerHTML = `<img src="${newImg}" alt="">`;
      $('#addMsg').textContent = '';
    } catch (err) {
      $('#addMsg').textContent = 'That image could not be used. Try a PNG, JPG or WebP.';
    }
  };

  $('#addForm').onsubmit = async e => {
    e.preventDefault();
    const msg = $('#addMsg'), btn = e.target.querySelector('button[type=submit]');
    const name = $('#fName').value.trim(), link = $('#fUrl').value.trim();
    if (!name) { msg.textContent = 'Enter a title.'; return; }
    if (!/^https?:\/\/\S+$/i.test(link)) { msg.textContent = 'The link must start with http:// or https://'; return; }
    if (!newImg) { msg.textContent = 'Choose a logo image.'; return; }
    const tk = token(); if (!tk) return signOut('Session ended. Enter the password again.');
    let id = slug(name);
    while (byId.has(id)) id = slug(name).slice(0, 34) + '-' + Math.random().toString(36).slice(2, 6);
    const game = { name, url: link, action: newAct, image: newImg };
    const desc = $('#fDesc').value.trim(); if (desc) game.description = desc.slice(0, 400);
    const tg = $('#fTags').value.split(',').map(t => canon(t.trim().slice(0, 30))).filter(Boolean).slice(0, 6); if (tg.length) game.tags = tg;
    btn.disabled = true; msg.textContent = 'Adding…';
    try {
      const r = await fetch(`${base}/games/${id}.json?auth=${encodeURIComponent(tk)}`, { method: 'PUT', body: JSON.stringify(game) });
      if (r.status === 401 || r.status === 403) return signOut('Session ended. Enter the password again.');
      if (!r.ok) { msg.textContent = 'The database refused it. Check the rules in the README.'; return; }
      dbGames.push(prep(Object.assign({ id }, game)));
      setGames();
      resetAdd(); msg.textContent = '';
      closeAll(); toast('Added ' + name);
    } catch (err) {
      msg.textContent = 'Could not reach the server.';
    } finally { btn.disabled = false; }
  };

  $('#mList').onclick = async e => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const tk = token(); if (!tk) return signOut('Session ended. Enter the password again.');
    if (!confirm('Remove this game?')) return;
    const id = b.dataset.del;
    b.disabled = true;
    try {
      const r = await fetch(`${base}/games/${id}.json?auth=${encodeURIComponent(tk)}`, { method: 'DELETE' });
      if (!r.ok) { b.disabled = false; return; }
      dbGames = dbGames.filter(g => g.id !== id);
      setGames(); renderManage(); toast('Removed');
    } catch (err) { b.disabled = false; }
  };

  /* ================= Start ================= */
  buildChips();
  if (demo) { $('#foot').hidden = false; $('#foot').textContent = 'Showing demo numbers.'; }

  stats();
  paintOnline();
  renderRows();
  renderBrowse();
  route();
  loadGames();
  beat().then(poll);   // announce this page first so it counts itself
  setInterval(beat, 30000);
  setInterval(() => { if (!document.hidden) poll(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
})();
