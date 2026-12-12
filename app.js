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
  const S = Object.assign({ title: 'Games', presenceTtl: 90, maxSession: 90, counterUrl: '', links: {}, tabNames: ['Games'] }, data.settings);
  const G = (data.games || []).map(g => Object.assign({ description: '', tags: [], action: 'play' }, g));
  if (S.links.games) document.getElementById('tabGames').href = S.links.games;
  if (S.links.chat) document.getElementById('tabChat').href = S.links.chat;
  const byId = new Map(G.map(g => [g.id, g]));
  for (const g of G) {
    g._n = g.name.toLowerCase();
    g._d = g.description.toLowerCase();
    g._t = g.tags.map(t => t.toLowerCase());
  }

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
  let query = '', tag = '', sort = 'pop', current = null, playing = null;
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

  /* ================= Game detail ================= */
  function openDetail(g) {
    const dl = g.action === 'download', rel = related(g);
    current = g.id;
    $('#dBody').innerHTML =
      `<div class="dgrid"><div class="dart art" data-name="${esc(g.name)}"><img src="${esc(g.image)}" alt="${esc(g.name)}" decoding="async" referrerpolicy="no-referrer"></div>` +
      `<div><h2 id="dTitle">${esc(g.name)}</h2>` +
      (g.tags.length ? `<div class="tags">${g.tags.map(t => `<button type="button" class="tag glass" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : '') +
      `<p class="desc">${esc(g.description)}</p>` +
      `<a class="btn" href="${esc(g.url)}" target="_blank" rel="noopener" data-play="${esc(g.id)}">${dl ? 'Download' : 'Play'}</a></div></div>` +
      (rel.length ? `<h3 class="mlt">More like this</h3><div class="row">${rel.map(card).join('')}</div>` : '');
    show('#detail', true);
    $('#detail').scrollTop = 0;
    $('#detail .close').focus({ preventScroll: true });
  }

  function show(sel, on) {
    $(sel).hidden = !on;
    document.body.classList.toggle('lock', !$('#detail').hidden || !$('#tabMenu').hidden);
    if (sel === '#detail' && !on) current = null;
  }

  function closeAll() {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    show('#detail', false);
    show('#tabMenu', false);
  }

  function route() {
    const m = /^#\/game\/([\w-]+)/.exec(location.hash), g = m && byId.get(m[1]);
    if (g) openDetail(g); else show('#detail', false);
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
    if (t) { setTag(t.dataset.tag); closeAll(); $('#browse').scrollIntoView({ behavior: 'smooth' }); return; }
    if (e.target.closest('[data-close]') || e.target.classList.contains('overlay')) closeAll();
  });

  window.addEventListener('hashchange', route);

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (!$('#detail').hidden || !$('#tabMenu').hidden) closeAll();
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
  function setQuery(v) { if (v === query) return; query = v; renderRows(); renderBrowse(); }

  $('#sort').addEventListener('change', e => { sort = e.target.value; renderBrowse(); });

  function setTag(t) {
    tag = t;
    document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.chip === t)));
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

  /* ================= Start ================= */
  const tagCount = {};
  for (const g of G) for (const t of g.tags) tagCount[t] = (tagCount[t] || 0) + 1;
  const tags = Object.keys(tagCount).sort((a, b) => tagCount[b] - tagCount[a] || a.localeCompare(b));
  $('#chips').innerHTML = tags.map(t => `<button type="button" class="chip glass" data-chip="${esc(t)}" aria-pressed="false">${esc(t)}</button>`).join('');
  if (demo) { $('#foot').hidden = false; $('#foot').textContent = 'Showing demo numbers.'; }

  stats();
  paintOnline();
  renderRows();
  renderBrowse();
  route();
  beat().then(poll);   // announce this page first so it counts itself
  setInterval(beat, 30000);
  setInterval(() => { if (!document.hidden) poll(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
})();
