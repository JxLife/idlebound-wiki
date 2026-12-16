// Theme switch (top corner): Refined or Modern, kept in this browser.
(function () {
  const buttons = document.querySelectorAll('.wiki-theme [data-theme]');
  const show = () => buttons.forEach(b => b.classList.toggle('active', b.dataset.theme === (document.documentElement.classList.contains('theme-modern') ? 'modern' : 'refined')));
  buttons.forEach(b => b.addEventListener('click', () => {
    document.documentElement.classList.toggle('theme-modern', b.dataset.theme === 'modern');
    try { localStorage.setItem('idlebound_wiki_theme', b.dataset.theme); } catch {}
    show();
  }));
  show();
})();

(function () {
  const root = window.WIKI_ROOT || '.';
  const input = document.getElementById('wiki-search-input');
  const results = document.getElementById('wiki-search-results');
  if (!input || !results) return;

  let index = null;
  fetch(root + '/search-index.json').then(r => r.json()).then(data => { index = data; });

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function render(matches) {
    if (!matches.length) { results.classList.remove('visible'); results.innerHTML = ''; return; }
    results.innerHTML = matches.slice(0, 12).map(m =>
      `<a class="wiki-search-result" href="${root}/${m.url}">${esc(m.name)}<span class="cat">${esc(m.cat)}</span></a>`
    ).join('');
    results.classList.add('visible');
  }

  // Names that start with the text come first, then a word that starts with it, then anywhere.
  function score(name, q) {
    const n = name.toLowerCase();
    if (n.startsWith(q)) return 0;
    if (n.split(/[\s'()-]+/).some(w => w.startsWith(q))) return 1;
    return n.includes(q) ? 2 : -1;
  }

  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    if (!index || !q) { render([]); return; }
    render(index.map(e => ({ e, s: score(e.name, q) })).filter(r => r.s >= 0)
      .sort((a, b) => a.s - b.s || a.e.name.localeCompare(b.e.name)).map(r => r.e));
  });

  input.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const first = results.querySelector('a');
    if (first) location.href = first.href;
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('.wiki-search')) render([]);
  });
})();

// Grand Market prices, live from the game's server (GET /market/public): the nav link once the market is open, the
// Market price row on item pages and the prices page with its 90-day charts.
(function () {
  const server = window.WIKI_SERVER, root = window.WIKI_ROOT || '.';
  if (!server) return;
  const DAY = 864e5, KEY = 'idlebound_wiki_market_open';
  const num = n => Number(n).toLocaleString('en-US');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const get = q => fetch(`${server}/market/public${q || ''}`).then(r => r.ok ? r.json() : Promise.reject(r.status));
  const ago = t => { const m = Math.max(0, (Date.now() - t) / 6e4); return m < 60 ? `${Math.round(m)}m ago` : m < 2880 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
  const date = d => new Date(d * DAY).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const showNav = open => {
    document.querySelectorAll('[data-market-nav]').forEach(a => { if (!a.classList.contains('active')) a.hidden = !open; });
    try { localStorage.setItem(KEY, JSON.stringify({ open, at: Date.now() })); } catch {}
  };
  // The price a week ago: the day's average from 7 or more days back, for the change column.
  const change = e => {
    const old = e.history.filter(([d]) => d <= Math.floor(Date.now() / DAY) - 7).pop();
    return old && e.price ? (e.price - old[1]) / old[1] : null;
  };

  // A little line of the last 30 days' average price.
  function spark(e) {
    const from = Math.floor(Date.now() / DAY) - 29, pts = e.history.filter(([d]) => d >= from);
    if (pts.length < 2) return '';
    const ys = pts.map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys);
    const line = pts.map(([d, p]) => `${((d - from) / 29 * 78 + 1).toFixed(1)},${(hi === lo ? 11 : 20 - (p - lo) / (hi - lo) * 18).toFixed(1)}`).join(' ');
    return `<svg class="ge-spark" viewBox="0 0 80 22" width="80" height="22" aria-hidden="true"><polyline points="${line}"/></svg>`;
  }

  // An item's last 90 days: average price a day, and below it the amount traded (its own chart, its own scale).
  function detail(id, e, name) {
    const box = document.getElementById('ge-detail');
    const today = Math.floor(Date.now() / DAY), from = today - 89, W = 600, H = 160, VH = 56, L = 56;
    const pts = e.history.filter(([d]) => d >= from);
    let chart = '<p class="wiki-muted">No trades in the last 90 days.</p>';
    if (pts.length) {
      const ys = pts.map(p => p[1]), lo = Math.min(...ys) * 0.95, hi = Math.max(...ys) * 1.05 || 1, vmax = Math.max(...pts.map(p => p[2]));
      const x = d => L + (d - from) / 89 * (W - L - 8), y = p => 10 + (1 - (p - lo) / (hi - lo || 1)) * (H - 30);
      const line = pts.map(([d, p]) => `${x(d).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
      const dots = pts.length === 1 ? `<circle cx="${x(pts[0][0])}" cy="${y(pts[0][1])}" r="4"/>` : '';
      const bars = pts.map(([d, , q]) => { const h = Math.max(2, q / vmax * (VH - 8)); return `<rect x="${(x(d) - 2).toFixed(1)}" y="${(VH - h).toFixed(1)}" width="4" height="${h.toFixed(1)}" rx="1"/>`; }).join('');
      const hits = pts.map(([d, p, q]) => `<rect class="ge-hit" x="${(x(d) - 4).toFixed(1)}" y="0" width="8" height="${H}" data-tip="${date(d)}: ${num(p)} coins on average, ${num(q)} traded"/>`).join('');
      chart = `<div class="ge-chart-label">Average price a day</div>
<svg class="ge-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(name)} average price a day">
  <line class="ge-grid" x1="${L}" x2="${W}" y1="${y(hi / 1.05).toFixed(1)}" y2="${y(hi / 1.05).toFixed(1)}"/><line class="ge-grid" x1="${L}" x2="${W}" y1="${y(lo / 0.95).toFixed(1)}" y2="${y(lo / 0.95).toFixed(1)}"/>
  <text x="${L - 6}" y="${y(hi / 1.05) + 4}" text-anchor="end">${num(Math.round(hi / 1.05))}</text><text x="${L - 6}" y="${y(lo / 0.95) + 4}" text-anchor="end">${num(Math.round(lo / 0.95))}</text>
  <text x="${L}" y="${H - 4}">${date(from)}</text><text x="${W - 8}" y="${H - 4}" text-anchor="end">Today</text>
  <polyline points="${line}"/>${dots}${hits}
</svg>
<div class="ge-chart-label">Amount traded a day</div>
<svg class="ge-vol" viewBox="0 0 ${W} ${VH}" role="img" aria-label="${esc(name)} amount traded a day"><text x="${L - 6}" y="12" text-anchor="end">${num(vmax)}</text>${bars}</svg>
<div class="ge-tip" hidden></div>`;
    }
    box.innerHTML = `<div class="ge-detail-head"><b>${esc(name)}</b><span>${e.price ? `${num(e.price)} coins` : 'No price yet'}</span><a href="${root}/items/${id}.html">Item page</a><button type="button" class="ge-close" aria-label="Close">×</button></div>${chart}`;
    box.hidden = false;
    const tip = box.querySelector('.ge-tip');
    box.querySelectorAll('.ge-hit').forEach(r => {
      r.addEventListener('mouseenter', () => { tip.textContent = r.dataset.tip; tip.hidden = false; });
      r.addEventListener('mouseleave', () => { tip.hidden = true; });
    });
    box.querySelector('.ge-close').addEventListener('click', () => { box.hidden = true; });
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function pricesPage(page) {
    const status = document.getElementById('ge-status'), search = document.getElementById('ge-search'), all = document.getElementById('ge-all');
    const rows = [...page.querySelectorAll('tbody tr[data-id]')];
    let data = null, sort = { key: 'week', dir: -1 };
    const value = (tr, key) => {
      const e = data.items[tr.dataset.id];
      if (key === 'name') return tr.dataset.name;
      if (!e) return null;
      return key === 'change' ? change(e) : e[key];
    };
    function filter() {
      const q = search.value.trim().toLowerCase();
      for (const tr of rows) tr.hidden = !data?.open || !(all.checked || data.items[tr.dataset.id]?.price) || (q && !tr.dataset.name.includes(q));
    }
    function order() {
      const body = rows[0]?.parentNode;
      rows.sort((a, b) => {
        const x = value(a, sort.key), y = value(b, sort.key);
        if (x == null || y == null) return (x == null) - (y == null) || a.dataset.name.localeCompare(b.dataset.name);
        return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sort.dir || a.dataset.name.localeCompare(b.dataset.name);
      }).forEach(tr => body.appendChild(tr));
      page.querySelectorAll('.ge-sort').forEach(b => b.dataset.dir = b.dataset.sort === sort.key ? (sort.dir > 0 ? 'up' : 'down') : '');
    }
    function fill() {
      for (const tr of rows) {
        const e = data.items[tr.dataset.id], cell = k => tr.querySelector(`[data-k="${k}"]`);
        if (!e) continue;
        const c = change(e);
        cell('price').textContent = e.price ? num(e.price) : '–';
        cell('change').textContent = c == null ? '–' : `${c > 0 ? '+' : ''}${(c * 100).toFixed(1)}%`;
        cell('change').className = `num ${c > 0 ? 'ge-up' : c < 0 ? 'ge-down' : ''}`;
        cell('day').textContent = num(e.day);
        cell('week').textContent = num(e.week);
        cell('buy').textContent = e.buy ? num(e.buy) : '–';
        cell('sell').textContent = e.sell ? num(e.sell) : '–';
        cell('lastAt').textContent = e.lastAt ? ago(e.lastAt) : '–';
        cell('spark').innerHTML = spark(e);
      }
    }
    function load() {
      get().then(d => {
        data = d;
        showNav(d.open);
        if (!d.open) { status.textContent = 'The Grand Market is not open yet.'; filter(); return; }
        const traded = Object.values(d.items).filter(e => e.price).length;
        status.textContent = `${num(traded)} items traded · updated ${new Date(d.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
        fill(); order(); filter();
      }).catch(() => { status.textContent = "Couldn't reach the game's server. Try again in a moment."; });
    }
    search.addEventListener('input', filter);
    all.addEventListener('change', filter);
    page.querySelectorAll('.ge-sort').forEach(b => b.addEventListener('click', () => {
      if (!data?.open) return;
      sort = { key: b.dataset.sort, dir: sort.key === b.dataset.sort ? -sort.dir : b.dataset.sort === 'name' ? 1 : -1 };
      order();
    }));
    page.querySelector('tbody').addEventListener('click', ev => {
      const tr = ev.target.closest('tr[data-id]');
      if (!tr || ev.target.closest('a') || !data?.open) return;
      detail(tr.dataset.id, data.items[tr.dataset.id] || { price: null, history: [] }, tr.querySelector('.item-link')?.textContent.trim() || tr.dataset.id);
    });
    load();
    setInterval(() => { if (!document.hidden) load(); }, 6e4);
  }

  const page = document.getElementById('ge');
  if (page) { pricesPage(page); return; }
  const cell = document.querySelector('[data-market-item]');
  if (cell) {
    get(`?item=${encodeURIComponent(cell.dataset.marketItem)}`).then(d => {
      showNav(d.open);
      const e = d.open && d.items[cell.dataset.marketItem];
      if (!d.open) return;
      cell.innerHTML = e && e.price
        ? `${num(e.price)} coins on the Grand Market${e.week ? ` · ${num(e.week)} traded this week` : ''} · <a href="${root}/prices.html">all prices</a>`
        : `No trades yet on the Grand Market · <a href="${root}/prices.html">all prices</a>`;
    }).catch(() => {});
    return;
  }
  // Other pages: the nav link from the last answer (an hour), asking again after that.
  let known = null;
  try { known = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
  if (known) showNav(known.open);
  if (!known || Date.now() - known.at > 36e5) get('?item=_').then(d => showNav(d.open)).catch(() => {});
})();

// XP table: XP needed from a level (or an exact XP) to a target level, and how many of each way to train a skill that takes.
(function () {
  const box = document.getElementById('xp-calc');
  if (!box) return;
  const T = box.dataset.xp.split(',').map(Number), rate = Number(box.dataset.rate) || 1, tickMs = Number(box.dataset.tick) || 600;
  const $ = id => document.getElementById(id);
  const from = $('xp-from'), have = $('xp-have'), to = $('xp-to'), out = $('xp-need'), sub = $('xp-sub'), skill = $('xp-skill'), sort = $('xp-sort'), ea = $('xp-ea'), later = $('xp-later'), list = $('xp-methods');
  const methods = JSON.parse($('xp-methods-data').textContent);
  const rows = [...document.querySelectorAll('.xp-table tbody tr')];
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const levelOf = xp => { let l = 1; while (l < 99 && T[l + 1] <= xp) l++; return l; };
  const qty = (m, n) => m.map(i => `${i.h} ×${fmt(i.q * n)}`).join('<br>') || '–';
  const dur = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${Math.max(1, m)} min` : m < 60 * 48 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d ${Math.floor(m % 1440 / 60)}h`; };
  const show = () => {
    have.value = have.value.replace(/\D/g, '');
    const xp = have.value ? Math.min(Number(have.value), T[99]) : T[Number(from.value)];
    const now = levelOf(xp), goal = Number(to.value), target = T[goal], need = target - xp;
    out.innerHTML = need <= 0 ? `You already have level ${goal}.` : `<b>${fmt(need)} XP</b> from level ${now} to level ${goal}`;
    sub.textContent = now >= 99 ? '' : `Next level (${now + 1}) in ${fmt(T[now + 1] - xp)} XP${now + 1 < 99 ? ` · 99 in ${fmt(T[99] - xp)} XP` : ''}.`;
    for (const r of rows) { const l = Number(r.dataset.l); r.classList.toggle('xp-range', l > now && l <= goal); r.classList.toggle('xp-here', l === now); }
    const sk = skill.value;
    if (!sk || need <= 0) { list.hidden = true; list.innerHTML = ''; return; }
    const mult = ea?.checked ? rate : 1;
    const plan = methods.filter(m => m.s === sk && m.l <= (later.checked ? goal : now)).map(m => {
      const n = Math.ceil(need / (m.x * mult));
      return { m, n, ms: n * (m.t || 0) * tickMs };
    });
    const by = { level: (a, b) => b.m.l - a.m.l || a.n - b.n, actions: (a, b) => a.n - b.n, time: (a, b) => a.ms - b.ms }[sort.value];
    plan.sort(by);
    list.hidden = false;
    list.innerHTML = plan.length ? `<div class="wiki-scroll"><table class="wiki-table xp-plan"><thead><tr><th>Method</th><th class="num">Level</th><th class="num">XP each</th><th class="num">Actions</th><th class="num">Time</th><th>Needs</th><th>Gets</th></tr></thead><tbody>${plan.map(({ m, n, ms }) =>
      `<tr${m.l > now ? ' class="xp-later"' : ''}><td>${m.n}${m.p ? ` <span class="wiki-muted">(prestige ${m.p})</span>` : ''}</td><td class="num">${m.l}</td><td class="num">${(Math.round(m.x * mult * 10) / 10).toLocaleString('en-US')}</td><td class="num"><b>${fmt(n)}</b></td><td class="num">${ms ? dur(ms) : '–'}</td><td>${m.needs ? qty(m.needs, n) : '–'}</td><td>${qty(m.gets || [], n)}</td></tr>`).join('')}</tbody></table></div>
      <p class="wiki-muted">Time is at base speed, before tools, boosts and missed actions. ${later.checked ? 'Faded rows unlock on the way; their counts are as if you trained the whole way with them.' : ''}</p>`
      : `<p class="wiki-muted">Nothing trains this skill at level ${now} yet.</p>`;
  };
  from.addEventListener('change', () => { have.value = ''; if (Number(to.value) <= Number(from.value)) to.value = String(Math.min(99, Number(from.value) + 1)); show(); });
  for (const b of box.querySelectorAll('[data-goal]')) b.addEventListener('click', () => {
    const now = levelOf(have.value ? Number(have.value) : T[Number(from.value)]), g = b.dataset.goal;
    to.value = String(g === '99' ? 99 : Math.min(99, now + (g === 'next' ? 1 : Number(g))));
    show();
  });
  for (const r of rows) r.addEventListener('click', () => { to.value = r.dataset.l; show(); box.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  [have, to, skill, sort, ea, later].forEach(el => { el?.addEventListener('input', show); el?.addEventListener('change', show); });
  show();
})();
