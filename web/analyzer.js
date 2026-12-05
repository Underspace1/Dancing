// Replay Analyzer / Miss Analyzer : vue plein écran. Données de /api/analyze (analyzer.mjs).
//   osu!standard : terrain 512 × 384 avec objets, cercles d'approche, traînée du curseur et appuis, autour de chaque miss.
//   osu!mania / Quaver : colonnes défilantes, appuis tenus, note ratée en rouge.
export function createAnalyzerView({ el, icon, api, toast }) {
  const A = { d: null, t: 0, playing: false, speed: 0.5, sel: -1, stopAt: null, raf: 0, last: 0, filter: 'all' };
  const COL = { 3: '#5ab8ff', 2: '#6fe39a', 1: '#ffd84b', 0: '#ff4d64' };
  const fmtT = ms => { const s = Math.max(0, ms) / 1000; return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
  const box = () => document.getElementById('analyzer');

  async function open(replay) {
    if (!replay) return toast('Choisis d’abord un replay dans la bibliothèque.', true);
    const b = box(); b.hidden = false;
    b.replaceChildren(el('div', { class: 'ig-win az-win' }, el('div', { class: 'az-loading' }, el('i', { class: 'spinner' }), el('p', {}, 'Analyse du replay…'), el('small', { class: 'muted' }, 'La première fois, Dancing! cherche la map dans Songs : ça peut prendre un moment.'))));
    try { A.d = await api('/api/analyze?replay=' + encodeURIComponent(replay.id)); }
    catch (e) { b.hidden = true; return toast(e.message, true); }
    A.replay = replay; A.sel = -1; A.playing = false; A.t = A.d.meta.start - 500; A.stopAt = null;
    if (A.d.mode === 0) prepStd(A.d);
    render(); document.addEventListener('keydown', onKey);
    if (A.d.misses.length) pick(0, false);
  }
  function close() { cancelAnimationFrame(A.raf); A.playing = false; document.removeEventListener('keydown', onKey); const b = box(); b.hidden = true; b.replaceChildren(); A.d = null; }
  function onKey(e) {
    if (!A.d || e.target.closest('input, select, textarea')) return;
    if (e.key === 'Escape') close();
    else if (e.key === ' ') { e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowRight' || e.key === 'n') step(1);
    else if (e.key === 'ArrowLeft' || e.key === 'p') step(-1);
  }
  // numéros de combo et index de frames pour la traînée
  function prepStd(d) { let n = 0; for (const o of d.objs) { n = o.nc || !n ? 1 : n + 1; o.n = n; } d.ft = d.frames.map(f => f[0]); }
  const bs = (arr, t) => { let lo = 0, hi = arr.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (arr[m] <= t) lo = m; else hi = m - 1; } return lo; };
  function cursorAt(t) { const f = A.d.frames, i = bs(A.d.ft, t), a = f[i], b = f[i + 1]; if (!a) return [256, 192, 0]; if (!b || t <= a[0]) return [a[1], a[2], a[3]]; const k = (t - a[0]) / Math.max(1, b[0] - a[0]); return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3]]; }

  const visibleMisses = () => A.d.misses.map((m, i) => ({ m, i })).filter(({ m }) => A.filter === 'all' || m.kind === A.filter);
  function render() {
    const d = A.d, m = d.meta, b = box(), off = d.meta.counts?.miss ?? 0;
    const game = d.game === 'quaver' ? 'Quaver' : d.mode === 3 ? 'osu!mania' : 'osu!standard';
    const stat = (v, l, tone) => el('div', { class: 'az-stat' + (tone ? ' ' + tone : '') }, el('b', {}, String(v)), el('span', {}, l));
    const s = d.stats;
    const list = el('div', { class: 'az-list', id: 'azList' });
    const filters = el('div', { class: 'az-filters' }, ...[['all', 'Tout'], ['miss', 'Miss'], ...(d.mode === 0 ? [['sliderbreak', 'Slider breaks']] : [])].map(([k, l]) =>
      el('button', { class: 'btn ghost sm' + (A.filter === k ? ' on' : ''), onclick: () => { A.filter = k; render(); } }, l)));
    const hist = el('canvas', { class: 'az-hist', width: 560, height: 120 });
    const tl = el('canvas', { class: 'az-timeline', id: 'azTl', width: 1600, height: 56, onpointerdown: e => { const r = e.currentTarget.getBoundingClientRect(), k = (e.clientX - r.left) / r.width; A.t = m.start + k * (m.end - m.start); A.stopAt = null; draw(); } });
    const field = el('canvas', { class: 'az-field', id: 'azField' });
    const play = el('button', { class: 'icon-btn', id: 'azPlay', 'aria-label': 'Lecture', onclick: toggle }, icon(A.playing ? 'pause' : 'play'));
    const speed = el('select', { 'aria-label': 'Vitesse', onchange: e => { A.speed = +e.target.value; } }, ...[0.1, 0.25, 0.5, 1].map(v => el('option', { value: v }, v === 1 ? 'Vitesse réelle' : `Ralenti ×${v}`)));
    speed.value = String(A.speed);
    const info = el('div', { class: 'az-info', id: 'azInfo' });
    b.replaceChildren(el('div', { class: 'ig-win az-win' },
      el('header', { class: 'ig-head' },
        el('div', { class: 'ig-title' }, icon('target'), el('div', {}, el('h2', {}, 'Replay Analyzer'), el('p', { class: 'muted' }, `${m.artist} - ${m.title} [${m.version}] · ${m.player} · ${game}${m.mods?.length ? ' · +' + m.mods.join('') : ''}`))),
        el('button', { class: 'icon-btn', 'aria-label': 'Fermer', onclick: close }, icon('x'))),
      el('div', { class: 'az-body' },
        el('aside', { class: 'az-side' },
          el('div', { class: 'az-stats' },
            stat(off, 'miss (replay)', off ? 'bad' : 'good'), stat(d.sim.miss, 'miss retrouvés'),
            d.mode === 0 ? stat(d.sim.sliderbreak, 'slider breaks', d.sim.sliderbreak ? 'warn' : '') : stat(d.meta.keys + 'K', 'colonnes'),
            stat(s.ur.toFixed(1), d.mode === 0 ? 'UR' : 'UR (×10 ms)'), stat((s.mean > 0 ? '+' : '') + s.mean.toFixed(1) + ' ms', 'écart moyen'),
            stat(`${s.early} / ${s.late}`, 'tôt / tard')),
          el('div', { class: 'az-sub' }, el('b', {}, 'Écart de frappe'), el('small', { class: 'muted' }, s.mean < -3 ? 'Tu tapes en avance.' : s.mean > 3 ? 'Tu tapes en retard.' : 'Bien centré.')), hist,
          el('div', { class: 'az-sub' }, el('b', {}, 'Miss et erreurs'), filters), list,
          d.sim.miss !== off ? el('p', { class: 'az-note muted' }, icon('info'), 'Le rejeu de Dancing! suit les règles d’osu! de près, sans les reproduire au pixel près : quelques écarts avec le replay sont possibles.') : null),
        el('section', { class: 'az-main' }, tl, el('div', { class: 'az-field-wrap' }, field, info),
          el('div', { class: 'az-ctrl' },
            el('button', { class: 'btn ghost sm', onclick: () => step(-1) }, icon('chev'), 'Précédent'), play, speed,
            el('button', { class: 'btn ghost sm', onclick: () => step(1) }, 'Suivant', icon('chev')),
            el('span', { class: 'az-time', id: 'azTime' }),
            el('span', { class: 'muted az-keys' }, el('kbd', {}, '←'), el('kbd', {}, '→'), ' miss · ', el('kbd', {}, 'Espace'), ' lecture'))))));
    drawList(list); drawHist(hist);
    new ResizeObserver(() => sizeField()).observe(field.parentElement);
    sizeField();
  }
  function drawList(list) {
    const items = visibleMisses();
    list.replaceChildren(...(items.length ? items.map(({ m, i }, k) => el('button', { class: 'az-miss' + (i === A.sel ? ' on' : '') + ' ' + m.kind, onclick: () => pick(i) },
      el('span', { class: 'az-n' }, String(k + 1)),
      el('div', {}, el('b', {}, m.kind === 'miss' ? 'Miss' : 'Slider break', el('em', {}, ' · ' + fmtT(m.t - A.d.meta.start))),
        el('small', {}, m.reason + detail(m))))) : [el('p', { class: 'muted az-empty' }, A.d.misses.length ? 'Rien dans ce filtre.' : 'Aucun miss : full combo !')]));
  }
  const detail = m => {
    const out = [];
    if (m.off != null && m.reason !== 'notelock') out.push(`${m.off > 0 ? '+' : ''}${m.off} ms`);
    if (m.px != null) out.push(`${m.px} px à côté`);
    if (A.d.mode === 0 && m.kind === 'miss' && m.reason.startsWith('pas de clic') && m.dist > 1) out.push(`curseur à ${m.dist.toFixed(1)} rayons`);
    if (A.d.mode === 3) out.push(`colonne ${m.col + 1}`);
    return out.length ? ' · ' + out.join(' · ') : '';
  };
  function drawHist(cv) {
    const g = cv.getContext('2d'), h = A.d.stats.hist, W = cv.width, H = cv.height, max = Math.max(1, ...h), bw = W / h.length;
    g.clearRect(0, 0, W, H);
    h.forEach((v, i) => { const x = i * bw, bh = (v / max) * (H - 22); g.fillStyle = i < 20 ? '#5ab8ff' : i > 20 ? '#ff9f5a' : '#fff'; g.globalAlpha = .85; g.fillRect(x + 1, H - 16 - bh, bw - 2, bh); });
    g.globalAlpha = 1; g.fillStyle = 'rgba(255,255,255,.5)'; g.font = '600 18px Nunito'; g.textAlign = 'left'; g.fillText('-100 ms', 2, H - 1); g.textAlign = 'right'; g.fillText('+100 ms', W - 2, H - 1);
    g.textAlign = 'center'; g.fillText('0', W / 2, H - 1);
  }
  function sizeField() {
    const cv = document.getElementById('azField'); if (!cv) return;
    const r = cv.parentElement.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.max(10, r.width * dpr); cv.height = Math.max(10, r.height * dpr); cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px';
    draw();
  }
  function pick(i, play = true) {
    const m = A.d.misses[i]; if (!m) return;
    A.sel = i; A.t = m.t - (A.d.mode === 0 ? 800 : 900); A.stopAt = m.t + 450; A.playing = play;
    const list = document.getElementById('azList'); if (list) { drawList(list); list.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }
    syncPlay(); loop();
  }
  function step(dir) {
    const items = visibleMisses(); if (!items.length) return;
    const k = items.findIndex(x => x.i === A.sel), next = items[(k < 0 ? (dir > 0 ? 0 : items.length - 1) : (k + dir + items.length) % items.length)];
    pick(next.i);
  }
  function toggle() { A.playing = !A.playing; if (A.playing && A.stopAt != null && A.t >= A.stopAt) A.stopAt = null; syncPlay(); loop(); }
  function syncPlay() { const b = document.getElementById('azPlay'); if (b) b.replaceChildren(icon(A.playing ? 'pause' : 'play')); }
  function loop() {
    cancelAnimationFrame(A.raf); A.last = performance.now();
    const tick = now => {
      if (!A.d) return;
      const dt = Math.min(100, now - A.last); A.last = now;
      if (A.playing) {
        A.t += dt * A.speed;
        if (A.stopAt != null && A.t >= A.stopAt) { A.t = A.stopAt; A.playing = false; A.stopAt = null; syncPlay(); }
        if (A.t > A.d.meta.end + 1500) { A.playing = false; syncPlay(); }
      }
      draw();
      if (A.playing) A.raf = requestAnimationFrame(tick);
    };
    A.raf = requestAnimationFrame(tick);
  }

  function draw() {
    if (!A.d) return;
    drawTimeline();
    const cv = document.getElementById('azField'); if (!cv) return;
    const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    if (A.d.mode === 0) drawStd(g, cv.width, cv.height); else drawLanes(g, cv.width, cv.height);
    const tt = document.getElementById('azTime'); if (tt) tt.textContent = fmtT(A.t - A.d.meta.start);
  }
  function drawTimeline() {
    const cv = document.getElementById('azTl'); if (!cv) return;
    const g = cv.getContext('2d'), W = cv.width, H = cv.height, m = A.d.meta, x = t => (t - m.start) / Math.max(1, m.end - m.start) * W;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(0, H / 2 - 3, W, 6);
    // densité des objets
    const objs = A.d.mode === 0 ? A.d.objs.map(o => o.t) : A.d.notes.map(n => n[0]), bins = new Array(200).fill(0);
    for (const t of objs) bins[Math.max(0, Math.min(199, Math.floor((t - m.start) / Math.max(1, m.end - m.start) * 200)))]++;
    const bm = Math.max(1, ...bins); g.fillStyle = 'rgba(255,255,255,.14)';
    bins.forEach((v, i) => { const h = v / bm * (H - 16); g.fillRect(i * W / 200, H - 4 - h, W / 200 - 1, h); });
    A.d.misses.forEach((mm, i) => { g.fillStyle = mm.kind === 'miss' ? '#ff4d64' : '#ff9f5a'; g.globalAlpha = i === A.sel ? 1 : .8; g.fillRect(x(mm.t) - (i === A.sel ? 3 : 2), 2, i === A.sel ? 6 : 4, H - 4); });
    g.globalAlpha = 1; g.fillStyle = '#fff'; g.fillRect(x(A.t) - 1.5, 0, 3, H);
  }

  // ---- osu!standard
  function drawStd(g, W, H) {
    const d = A.d, m = d.meta, t = A.t, r = m.radius, pad = 40, s = Math.min(W / (512 + pad * 2), H / (384 + pad * 2));
    const ox = (W - 512 * s) / 2, oy = (H - 384 * s) / 2, X = v => ox + v * s, Y = v => oy + v * s;
    g.fillStyle = '#0c0c11'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1; g.strokeRect(X(0), Y(0), 512 * s, 384 * s);
    const sel = d.misses[A.sel], selObj = sel ? d.objs[sel.i] : null;
    const vis = []; for (let i = 0; i < d.objs.length; i++) { const o = d.objs[i]; if (o.t - m.preempt > t) break; if ((o.end || o.t) + (o.r === 0 ? 900 : 260) >= t) vis.push(o); }
    for (const o of vis.reverse()) {
      const a = o.t > t ? Math.min(1, (t - (o.t - m.preempt)) / Math.min(400, m.preempt * .66)) : Math.max(o.r === 0 ? .25 : 0, 1 - (t - (o.end || o.t)) / (o.r === 0 ? 900 : 260));
      const done = t >= o.t, c = done && o.r !== null ? COL[o.r] : '#e8e8f0';
      g.globalAlpha = Math.max(0, a);
      if (o.path) {
        g.lineCap = g.lineJoin = 'round'; g.beginPath(); o.path.forEach(([px, py], k) => k ? g.lineTo(X(px), Y(py)) : g.moveTo(X(px), Y(py)));
        g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = r * 2 * s; g.stroke(); g.strokeStyle = '#1b1b26'; g.lineWidth = r * 2 * s - 5 * s; g.stroke();
        const e = o.path.at(-1); g.beginPath(); g.arc(X(e[0]), Y(e[1]), r * s * .92, 0, 7); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; g.stroke();
      }
      g.beginPath(); g.arc(X(o.x), Y(o.y), r * s, 0, 7); g.fillStyle = done ? c + '55' : 'rgba(40,40,58,.92)'; g.fill(); g.strokeStyle = c; g.lineWidth = Math.max(2, 4 * s); g.stroke();
      g.fillStyle = '#fff'; g.font = `800 ${Math.round(r * s * .8)}px Nunito`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(o.n), X(o.x), Y(o.y) + 1);
      if (o.t > t) { const k = 1 + 3 * (o.t - t) / m.preempt; g.beginPath(); g.arc(X(o.x), Y(o.y), r * s * k, 0, 7); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2; g.stroke(); }
      if (done && o.r !== null && t - o.t < 600) { g.font = `900 ${Math.round(14 * s + 6)}px Nunito`; g.fillStyle = COL[o.r]; g.fillText(['✕', '50', '100', '300'][o.r], X(o.x), Y(o.y) - r * s - 12); }
    }
    g.globalAlpha = 1;
    // miss sélectionné : cercle rouge pointillé + ligne curseur -> objet à l'instant du miss
    if (selObj && Math.abs(t - sel.t) < 1500) {
      g.setLineDash([6, 5]); g.strokeStyle = sel.kind === 'miss' ? '#ff4d64' : '#ff9f5a'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(X(selObj.x), Y(selObj.y), r * s * 1.35, 0, 7); g.stroke(); g.setLineDash([]);
      if (t >= sel.t - 40) {
        const [cx, cy] = sel.cursor; g.beginPath(); g.moveTo(X(cx), Y(cy)); g.lineTo(X(selObj.x), Y(selObj.y)); g.strokeStyle = 'rgba(255,77,100,.8)'; g.lineWidth = 1.5; g.stroke();
        g.beginPath(); g.arc(X(cx), Y(cy), 7, 0, 7); g.fillStyle = '#ff4d64'; g.fill();
        if (sel.press) { g.beginPath(); g.arc(X(sel.press[1]), Y(sel.press[2]), 6, 0, 7); g.strokeStyle = '#ffd84b'; g.lineWidth = 2.5; g.stroke(); }
      }
    }
    // traînée du curseur (500 ms) et appuis
    const f = d.frames, i1 = bs(d.ft, t), i0 = bs(d.ft, t - 500);
    for (let i = i0 + 1; i <= i1; i++) {
      const a = f[i - 1], b = f[i], k = 1 - (t - b[0]) / 500;
      g.strokeStyle = `rgba(255,102,171,${Math.max(0, k) * .9})`; g.lineWidth = 1 + k * 3; g.beginPath(); g.moveTo(X(a[1]), Y(a[2])); g.lineTo(X(b[1]), Y(b[2])); g.stroke();
      if (b[3] & ~a[3]) { g.beginPath(); g.arc(X(b[1]), Y(b[2]), 4 + k * 3, 0, 7); g.fillStyle = b[3] & 1 ? `rgba(255,216,75,${k})` : `rgba(90,184,255,${k})`; g.fill(); }
    }
    const [cx, cy, k] = cursorAt(t);
    g.beginPath(); g.arc(X(cx), Y(cy), 9, 0, 7); g.fillStyle = '#ff66ab'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
    if (k) { g.beginPath(); g.arc(X(cx), Y(cy), 15, 0, 7); g.strokeStyle = k & 1 ? '#ffd84b' : '#5ab8ff'; g.lineWidth = 3; g.stroke(); }
    info(sel, t);
  }

  // ---- osu!mania / Quaver
  function drawLanes(g, W, H) {
    const d = A.d, m = d.meta, t = A.t, keys = m.keys, lw = Math.min(90 * (H / 900), W * .7 / keys), x0 = (W - lw * keys) / 2, hitY = H * .84, speed = H / 1100;
    g.fillStyle = '#0c0c11'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#14141d'; g.fillRect(x0, 0, lw * keys, H);
    for (let c = 0; c <= keys; c++) { g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(x0 + c * lw - 1, 0, 2, H); }
    const y = tt => hitY - (tt - t) * speed, sel = d.misses[A.sel];
    // appuis tenus
    for (const [col, a, b] of d.press) { if (b < t - 600 || a > t + 1200) continue; g.fillStyle = 'rgba(255,102,171,.22)'; g.fillRect(x0 + col * lw + 3, y(b), lw - 6, Math.max(3, y(a) - y(b))); }
    for (const n of d.notes) {
      const [nt, col, end, , , head, tail] = n; if ((end || nt) < t - 400 || nt > t + 1300) continue;
      const missed = head === 0 || tail === 0, isSel = sel && sel.col === col && (sel.t === nt || sel.t === end);
      const c = isSel ? '#ff4d64' : missed ? 'rgba(255,77,100,.75)' : t > nt ? 'rgba(255,255,255,.35)' : '#e8e8f0';
      if (end) { g.fillStyle = c; g.globalAlpha = .5; g.fillRect(x0 + col * lw + lw * .2, y(end), lw * .6, y(nt) - y(end)); g.globalAlpha = 1; }
      g.fillStyle = c; g.fillRect(x0 + col * lw + 4, y(nt) - 10, lw - 8, 20);
      if (isSel) { g.strokeStyle = '#ff4d64'; g.setLineDash([5, 4]); g.lineWidth = 2; g.strokeRect(x0 + col * lw, y(sel.t) - 18, lw, 36); g.setLineDash([]); }
    }
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(x0, hitY - 1.5, lw * keys, 3);
    // touches enfoncées maintenant
    for (const [col, a, b] of d.press) if (a <= t && b > t) { g.fillStyle = 'rgba(255,102,171,.6)'; g.fillRect(x0 + col * lw + 2, hitY + 6, lw - 4, 14); }
    info(sel, t);
  }
  function info(sel, t) {
    const n = document.getElementById('azInfo'); if (!n) return;
    if (!sel) { n.hidden = true; return; }
    n.hidden = false;
    n.replaceChildren(...[el('b', { class: sel.kind }, sel.kind === 'miss' ? 'Miss' : 'Slider break'), el('span', {}, sel.reason + detail(sel)),
      A.d.mode === 0 ? el('small', { class: 'muted' }, `Curseur à (${Math.round(sel.cursor[0])}, ${Math.round(sel.cursor[1])}) · ${sel.dist.toFixed(2)} rayon${sel.dist >= 2 ? 's' : ''} du centre`) : null,
      el('small', { class: 'muted' }, t < sel.t ? `dans ${Math.round(sel.t - t)} ms` : `il y a ${Math.round(t - sel.t)} ms`)].filter(Boolean));
  }
  return { open, close };
}
