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
// Market price row and price chart on item pages, and the prices page with the same chart for the item picked.
(function () {
  const server = window.WIKI_SERVER, root = window.WIKI_ROOT || '.';
  if (!server) return;
  const HOUR = 36e5, DAY = 864e5, KEY = 'idlebound_wiki_market_open', RANGE_KEY = 'idlebound_wiki_market_range';
  const num = n => Number(n).toLocaleString('en-US');
  const short = n => n >= 1e6 ? `${+(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}M` : n >= 1e4 ? `${+(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k` : num(Math.round(n));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const get = q => fetch(`${server}/market/public${q || ''}`).then(r => r.ok ? r.json() : Promise.reject(r.status));
  // A price under 100 keeps up to two decimals, as the server sends it; the rest are whole coins, written by `big`.
  const coins = (n, big = v => num(Math.round(v))) => n < 100 && !Number.isInteger(n) ? String(+n.toFixed(2)) : big(n);
  const ago = t => { const m = Math.max(0, (Date.now() - t) / 6e4); return m < 60 ? `${Math.round(m)}m ago` : m < 2880 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
  const showNav = open => {
    document.querySelectorAll('[data-market-nav]').forEach(a => { if (!a.classList.contains('active')) a.hidden = !open; });
    try { localStorage.setItem(KEY, JSON.stringify({ open, at: Date.now() })); } catch {}
  };
  // The change column: the latest day's average, from the past week, against the one 7 or more days before it. Never the
  // market price against an average: it moves only part of the way with each trade, so it can point the wrong way.
  const change = e => {
    const last = e.history[e.history.length - 1];
    if (!last || last[0] <= Math.floor(Date.now() / DAY) - 7) return null;
    const old = e.history.filter(([d]) => d <= last[0] - 7).pop();
    return old ? (last[1] - old[1]) / old[1] : null;
  };

  // A little line of the last 30 days' average price.
  function spark(e) {
    const from = Math.floor(Date.now() / DAY) - 29, pts = e.history.filter(([d]) => d >= from);
    if (pts.length < 2) return '';
    const ys = pts.map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys);
    const line = pts.map(([d, p]) => `${((d - from) / 29 * 78 + 1).toFixed(1)},${(hi === lo ? 11 : 20 - (p - lo) / (hi - lo) * 18).toFixed(1)}`).join(' ');
    return `<svg class="ge-spark" viewBox="0 0 80 22" width="80" height="22" aria-hidden="true"><polyline points="${line}"/></svg>`;
  }

  // ── The price chart: one item's average price an hour (1D, 1W) or a day (1M, 3M) with the amount traded below,
  // green when the price is up over the range and red when down, a crosshair to read any point, kept live every minute.
  const RANGES = {
    '1D': { span: 24, unit: HOUR, key: 'hours', label: 'past day' },
    '1W': { span: 168, unit: HOUR, key: 'hours', label: 'past week' },
    '1M': { span: 30, unit: DAY, key: 'history', label: 'past month' },
    '3M': { span: 90, unit: DAY, key: 'history', label: 'past 3 months' }
  };
  // Days are the server's (UTC) days; hours are shown in the reader's own time.
  const dayText = (t, utc) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(utc ? { timeZone: 'UTC' } : {}) });
  const hourText = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric' });
  // Round steps (1, 2, 5 × 10ⁿ) for the price axis.
  const ticks = (lo, hi, n) => {
    const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw || 1)), steps = [10, 5, 2, 1, 0.5, 0.2, 0.1].map(s => s * mag);
    const least = hi < 100 ? 0.01 : 1;
    let out = [];
    // The next smaller step when a step leaves a single mark, which gives no scale to read.
    for (let i = Math.max(0, steps.findLastIndex(s => s >= raw)); out.length < 2 && i < steps.length; i++) {
      const step = Math.max(least, steps[i]);
      out = [];
      for (let k = Math.ceil(lo / step); k * step <= hi; k++) out.push(+(k * step).toFixed(2));
      if (step === least) break;
    }
    return out;
  };
  // What the chart shows for one answer from the server, a range and a width: the header (price and change, from the
  // line's first point to its last), whether it's up or down, and the plot (or a message when the market is closed or nothing traded in the range).
  function chartView(data, id, range, W, gid) {
    const r = RANGES[range] || RANGES['1M'];
    if (!data?.open) return { head: '', dir: 'flat', pts: [], view: null, html: '<p class="ge-stock-empty">The Grand Market is not open yet.</p>' };
    const e = data.items?.[id] || null, end = Math.floor(data.at / r.unit), from = end - r.span + 1;
    const pts = (e?.[r.key] || []).filter(([b]) => b >= from && b <= end).map(([b, p, q]) => ({ t: b * r.unit, p, q }));
    const price = e?.price ?? pts[pts.length - 1]?.p ?? null, base = pts[0]?.p, diff = pts.length > 1 ? pts[pts.length - 1].p - base : null;
    const dir = !diff ? 'flat' : diff > 0 ? 'up' : 'down', sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
    const head = !price ? '<b>No price yet</b>' : `<b>${coins(price)}</b> <span class="ge-coins">coins</span>${diff == null ? ''
      : `<span class="ge-chg ${dir}">${sign}${coins(Math.abs(diff))} (${sign}${Math.abs(diff / base * 100).toFixed(1)}%)</span><span class="ge-range-name">${r.label}</span>`}`;
    if (!pts.length) return { head, dir, pts, view: null, html: `<p class="ge-stock-empty">${e?.price || e?.history?.length ? `No trades in the ${r.label}. Try a longer range.` : 'No trades yet. The chart starts with the first one.'}</p>` };
    const H = 190, VH = 46, GAP = 10, XH = 22, phone = W < 480;
    const ys = pts.map(p => p.p);
    let lo = Math.min(...ys), hi = Math.max(...ys);
    if (hi - lo < hi * 0.02) { const mid = (hi + lo) / 2; lo = mid * 0.97; hi = mid * 1.03; }
    const padY = (hi - lo) * 0.12;
    lo = Math.max(0, lo - padY); hi += padY;
    const marks = ticks(lo, hi, phone ? 3 : 4), R = Math.max(6, ...marks.map(v => coins(v, short).length)) * 7 + 14, L = 4, PW = W - L - R;
    const t0 = from * r.unit, t1 = (end + 1) * r.unit, slot = PW / r.span;
    const x = t => L + (t + r.unit / 2 - t0) / (t1 - t0) * PW, y = p => 8 + (1 - (p - lo) / (hi - lo)) * (H - 16);
    const vmax = Math.max(...pts.map(p => p.q)), bw = Math.max(1.5, Math.min(14, slot * 0.7)), vy = H + GAP;
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.p).toFixed(1)}`).join('');
    const area = pts.length > 1 ? `${line}L${x(pts[pts.length - 1].t).toFixed(1)},${H}L${x(pts[0].t).toFixed(1)},${H}Z` : '';
    // Time marks: every 6 hours (1D), each midnight (1W), every week or three (1M, 3M), counted back from today.
    const xMarks = [];
    for (let b = 0; b < r.span; b++) {
      const t = (from + b) * r.unit, local = new Date(t);
      if (r.unit === HOUR ? (r.span <= 24 ? local.getHours() % (phone ? 8 : 6) === 0 : local.getHours() === 0 && (!phone || local.getDate() % 2 === 0))
        : (end - from - b) % (r.span <= 30 ? (phone ? 10 : 7) : (phone ? 30 : 21)) === 0)
        xMarks.push({ x: L + (b + (r.unit === HOUR ? 0 : 0.5)) * slot, text: r.unit === HOUR && r.span <= 24 ? hourText(t) : dayText(t, r.unit === DAY) });
    }
    const last = pts[pts.length - 1];
    const html = `<svg width="${W}" height="${H + GAP + VH + XH}" viewBox="0 0 ${W} ${H + GAP + VH + XH}" role="img" aria-label="Average price and amount traded, ${r.label}">
<defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" class="ge-stop-top"/><stop offset="1" class="ge-stop-end"/></linearGradient></defs>
${marks.map(v => `<line class="ge-grid" x1="${L}" x2="${L + PW}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="ge-axis" x="${W - 4}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${coins(v, short)}</text>`).join('')}
<line class="ge-base" x1="${L}" x2="${L + PW}" y1="${H}" y2="${H}"/>
${area ? `<path class="ge-area" d="${area}" fill="url(#${gid})"/>` : ''}<path class="ge-line" d="${line}"/>
<circle class="ge-last" cx="${x(last.t).toFixed(1)}" cy="${y(last.p).toFixed(1)}" r="3.5"/>
${pts.map(p => { const h = Math.max(2, p.q / vmax * VH); return `<rect class="ge-bar" x="${(x(p.t) - bw / 2).toFixed(1)}" y="${(vy + VH - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1"/>`; }).join('')}
<text class="ge-axis" x="${W - 4}" y="${vy + 9}" text-anchor="end">${short(vmax)}</text><text class="ge-axis ge-axis-name" x="${W - 4}" y="${vy + 24}" text-anchor="end">traded</text>
${xMarks.map(m => `<line class="ge-tick" x1="${m.x.toFixed(1)}" x2="${m.x.toFixed(1)}" y1="${H + GAP + VH}" y2="${H + GAP + VH + 4}"/><text class="ge-axis" x="${m.x.toFixed(1)}" y="${H + GAP + VH + 17}" text-anchor="${m.x < L + 26 ? 'start' : m.x > L + PW - 26 ? 'end' : 'middle'}">${m.text}</text>`).join('')}
<g class="ge-cross" visibility="hidden"><line class="ge-cross-x" y1="0" y2="${H + GAP + VH}"/><line class="ge-cross-y" x1="${L}" x2="${L + PW}"/><circle r="4.5"/></g>
<rect class="ge-touch" x="${L}" y="0" width="${PW}" height="${H + GAP + VH}"/>
</svg><div class="ge-stock-tip" hidden></div>`;
    return { head, dir, pts, W, html, view: { x, y, H, W, hourly: r.unit === HOUR } };
  }
  // For tools/tests/wiki.test.js.
  window.WIKI_MARKET = { chartView, RANGES, change };
  let charts = 0;

  function liveChart(box, id, onData) {
    const gid = `ge-fill-${++charts}`;
    let range = '', data = null, got = 0, tried = 0, failed = false, loading = false, stopped = false, pts = [], view = null, hover = -1, width = 0;
    try { range = localStorage.getItem(RANGE_KEY) || ''; } catch {}
    if (!RANGES[range]) range = '1M';
    box.classList.add('ge-stock');
    box.innerHTML = `<div class="ge-stock-head"><div class="ge-stock-now"></div><div class="ge-ranges" role="group" aria-label="Range">${
      Object.keys(RANGES).map(r => `<button type="button" data-r="${r}">${r}</button>`).join('')}</div></div>
<div class="ge-stock-live"><span class="ge-live-dot"></span><span class="ge-live-text">Loading…</span></div>
<div class="ge-stock-plot" tabindex="0"></div>`;
    const now = box.querySelector('.ge-stock-now'), plot = box.querySelector('.ge-stock-plot'), live = box.querySelector('.ge-stock-live'), liveText = box.querySelector('.ge-live-text');

    // When the numbers are from: the server's moment, or when they arrived if the computer's clock disagrees.
    const age = () => {
      if (!data) return 0;
      const a = Date.now() - data.at;
      return a >= 0 && a < 3 * 6e4 + (Date.now() - got) ? a : Date.now() - got;
    };
    function status() {
      live.hidden = !!data && !data.open;
      if (!data) { liveText.textContent = failed ? "Couldn't reach the game's server." : 'Loading…'; live.classList.toggle('off', failed); return; }
      const s = Math.round(age() / 1000);
      const when = s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : ago(Date.now() - s * 1000);
      liveText.textContent = failed ? `Couldn't refresh · updated ${when}` : `Live · updated ${when}`;
      live.classList.toggle('off', failed || document.hidden);
    }

    function draw() {
      if (!data) return;
      box.querySelectorAll('.ge-ranges button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.r === range)));
      const v = chartView(data, id, range, Math.max(260, plot.clientWidth || 600), gid);
      width = v.W || 0; pts = v.pts; view = v.view; hover = -1;
      now.innerHTML = v.head;
      plot.className = `ge-stock-plot ${v.dir}`;
      plot.innerHTML = v.html;
      const touch = plot.querySelector('.ge-touch');
      if (touch) {
        touch.addEventListener('pointerdown', point);
        touch.addEventListener('pointermove', point);
        touch.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse') pick(-1); });
      }
      status();
    }

    // The crosshair on the nearest point: its time, average price and amount traded.
    function pick(i) {
      hover = i;
      const cross = plot.querySelector('.ge-cross'), tip = plot.querySelector('.ge-stock-tip');
      plot.querySelectorAll('.ge-bar').forEach((b, j) => b.classList.toggle('on', j === i));
      if (!cross || !tip) return;
      if (i < 0 || !view) { cross.setAttribute('visibility', 'hidden'); tip.hidden = true; return; }
      const p = pts[i], cx = view.x(p.t), cy = view.y(p.p);
      cross.setAttribute('visibility', 'visible');
      cross.querySelector('.ge-cross-x').setAttribute('x1', cx); cross.querySelector('.ge-cross-x').setAttribute('x2', cx);
      cross.querySelector('.ge-cross-y').setAttribute('y1', cy); cross.querySelector('.ge-cross-y').setAttribute('y2', cy);
      cross.querySelector('circle').setAttribute('cx', cx); cross.querySelector('circle').setAttribute('cy', cy);
      const when = view.hourly ? `${dayText(p.t)}, ${hourText(p.t)} – ${hourText(p.t + HOUR)}` : new Date(p.t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
      tip.innerHTML = `<div class="ge-tip-when">${esc(when)}</div><div><b>${coins(p.p)}</b> coins on average</div><div>${num(p.q)} traded</div>`;
      tip.hidden = false;
      // Beside the point on a wide chart; on a narrow one, over the amounts below, clear of the line and a finger.
      const tw = tip.offsetWidth, narrow = view.W < 480;
      const left = narrow ? (cx > view.W / 2 ? 0 : view.W - tw) : cx + 14 + tw > view.W ? cx - 14 - tw : cx + 14;
      tip.style.left = `${Math.max(0, left)}px`;
      tip.style.top = `${narrow ? view.H + 4 : Math.max(0, Math.min(view.H - tip.offsetHeight, cy - tip.offsetHeight / 2))}px`;
    }
    function point(ev) {
      if (!view || !pts.length) return;
      const rect = ev.currentTarget.ownerSVGElement.getBoundingClientRect(), px = (ev.clientX - rect.left) * (view.W / rect.width);
      let best = 0;
      pts.forEach((p, i) => { if (Math.abs(view.x(p.t) - px) < Math.abs(view.x(pts[best].t) - px)) best = i; });
      if (best !== hover) pick(best);
    }
    plot.addEventListener('keydown', ev => {
      if (!pts.length || !['ArrowLeft', 'ArrowRight', 'Escape'].includes(ev.key)) return;
      ev.preventDefault();
      pick(ev.key === 'Escape' ? -1 : hover < 0 ? pts.length - 1 : Math.max(0, Math.min(pts.length - 1, hover + (ev.key === 'ArrowLeft' ? -1 : 1))));
    });
    plot.addEventListener('blur', () => pick(-1));
    const away = ev => { if (hover >= 0 && !plot.contains(ev.target)) pick(-1); };
    document.addEventListener('pointerdown', away);

    box.querySelectorAll('.ge-ranges button').forEach(b => b.addEventListener('click', () => {
      range = b.dataset.r;
      try { localStorage.setItem(RANGE_KEY, range); } catch {}
      draw();
    }));

    function load() {
      if (loading || stopped) return;
      loading = true;
      tried = Date.now();
      get(`?item=${encodeURIComponent(id)}`).then(d => {
        data = d; got = Date.now(); failed = false;
        onData?.(d);
        draw();
      }).catch(() => { failed = true; status(); }).finally(() => { loading = false; });
    }
    // Every minute while the page is on screen (the server's answer is kept for a minute anyway); nothing while hidden.
    const tick = () => {
      if (stopped) return;
      status();
      if (!document.hidden && Date.now() - tried >= 6e4 && !(data && !data.open)) load();
    };
    const timer = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    const resize = typeof ResizeObserver === 'function' && new ResizeObserver(() => { if (data && Math.abs((plot.clientWidth || 0) - width) > 4) draw(); });
    resize && resize.observe(plot);
    load();
    return {
      stop() {
        stopped = true;
        clearInterval(timer);
        document.removeEventListener('visibilitychange', tick);
        document.removeEventListener('pointerdown', away);
        resize && resize.disconnect();
      }
    };
  }

  // One item on the prices page: the same chart, with the item's name and a link to its page.
  let open = null;
  function detail(id, name) {
    const box = document.getElementById('ge-detail');
    open?.stop();
    box.innerHTML = `<div class="ge-detail-head"><b>${esc(name)}</b><a href="${root}/items/${id}.html">Item page</a><button type="button" class="ge-close" aria-label="Close">×</button></div><div class="ge-detail-chart"></div>`;
    box.hidden = false;
    open = liveChart(box.querySelector('.ge-detail-chart'), id);
    box.querySelector('.ge-close').addEventListener('click', () => { open?.stop(); open = null; box.hidden = true; });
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
      detail(tr.dataset.id, tr.querySelector('.item-link')?.textContent.trim() || tr.dataset.id);
    });
    load();
    setInterval(() => { if (!document.hidden) load(); }, 6e4);
  }

  const page = document.getElementById('ge');
  if (page) { pricesPage(page); return; }
  const cell = document.querySelector('[data-market-item]'), chart = document.querySelector('[data-market-chart]');
  if (cell || chart) {
    const id = (cell || chart).dataset.marketItem || chart.dataset.marketChart;
    // The row's price and the nav link follow each answer; the chart stays hidden while the market is closed, like the
    // nav link, so the Town Project stays a surprise.
    const fillRow = d => {
      showNav(d.open);
      if (chart) chart.hidden = !d.open;
      const e = d.open && d.items[id];
      if (!d.open || !cell) return;
      cell.innerHTML = e && e.price
        ? `${num(e.price)} coins on the Grand Market${e.week ? ` · ${num(e.week)} traded this week` : ''} · <a href="${root}/prices.html">all prices</a>`
        : `No trades yet on the Grand Market · <a href="${root}/prices.html">all prices</a>`;
    };
    if (chart) liveChart(chart.querySelector('.ge-stock-box'), id, fillRow);
    else get(`?item=${encodeURIComponent(id)}`).then(fillRow).catch(() => {});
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
