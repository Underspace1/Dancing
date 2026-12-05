// Mode VS : choisir plusieurs replays d'une même map, voir qui mène et quand il se fait doubler, puis rendre le VS
// (knockout danser : tous les curseurs sur la map, classement en direct).
const mmss = ms => { const s = Math.max(0, ms) / 1000; return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
const nf = n => Math.round(n).toLocaleString('fr-FR');

export function createVsView({ el, icon, api, toast, modal, state, upload, saveVs, onRender }) {
  let picked = new Set(), result = null, view = 'ranks', box;

  const sameMap = base => state().replays.filter(r => r.md5 === base.md5 && r.mode === 0 && r.game !== 'quaver');

  function open(base) {
    if (!base) return toast('Choisis d’abord un replay osu!standard dans la bibliothèque.', true);
    if (base.mode !== 0 || base.game === 'quaver') return toast('Le mode VS est réservé aux replays osu!standard.', true);
    picked = new Set(sameMap(base).slice(0, 4).map(r => r.id)); picked.add(base.id); result = null;
    box = el('div', { class: 'vs' }); modal('Mode VS', box); draw(base);
  }

  function draw(base) {
    const list = sameMap(base);
    const rows = list.map(r => {
      const cb = el('input', { type: 'checkbox', checked: picked.has(r.id), onchange: e => { e.target.checked ? picked.add(r.id) : picked.delete(r.id); result = null; draw(base); } });
      return el('label', { class: 'vs-rep' + (picked.has(r.id) ? ' on' : '') }, cb, el('b', {}, r.player), el('span', { class: 'muted' }, (r.mods || []).join('') || 'NM'),
        el('span', {}, nf(r.score)), el('span', {}, (+r.acc).toFixed(2) + '%'), el('span', { class: r.miss ? 'bad' : 'good' }, r.miss + '×'), el('small', { class: 'muted' }, new Date(r.date).toLocaleDateString('fr-FR')));
    });
    const file = el('input', { type: 'file', accept: '.osr', multiple: true, hidden: true, onchange: async e => {
      for (const f of e.target.files) { const id = await upload(f); if (id) picked.add(id); }
      result = null; draw(base);
    } });
    const vs = state().app.vs || {};
    const set = (k, v) => { state().app.vs = { ...vs, [k]: v }; saveVs(); };
    const opt = (k, val, items) => el('select', { onchange: e => set(k, e.target.value) }, items.map(([v, t]) => { const o = el('option', { value: v }, t); if (String(val) === v) o.selected = true; return o; }));
    const n = picked.size;
    box.replaceChildren(...[
      el('div', { class: 'vs-head' }, el('div', {}, el('div', { class: 'vs-map' }, base.song), el('div', { class: 'muted' }, `[${base.diff}] · ${list.length} replay${list.length > 1 ? 's' : ''} sur cette map`)),
        el('button', { class: 'btn ghost sm', onclick: () => file.click() }, icon('upload'), 'Ajouter des replays (.osr)'), file),
      list.length < 2 ? el('p', { class: 'vs-tip' }, 'Un VS se fait à partir d’au moins 2 replays de la même difficulté. Ajoute ceux de tes amis ou télécharge des replays du classement sur osu.ppy.sh (bouton « Replay »), puis glisse-les ici.') : null,
      el('div', { class: 'vs-reps' }, rows),
      el('div', { class: 'vs-bar' },
        el('button', { class: 'btn primary', disabled: n < 2, onclick: () => compare(base) }, icon('target'), `Comparer ${n} joueurs`),
        el('span', { class: 'muted' }, n < 2 ? 'Coche au moins 2 replays.' : n > 10 ? '10 joueurs au maximum.' : '')),
      result ? results() : null,
      el('div', { class: 'grp vs-set' }, el('h3', {}, 'Rendu du VS'),
        el('div', { class: 'vs-grid' },
          el('label', { class: 'field' }, el('span', {}, 'Mode'), opt('mode', vs.mode || 'auto', [['auto', 'Automatique (1v1 à deux, vitrine au-delà)'], ['1v1', '1v1 : jugements de chacun sur la map'], ['showcase', 'Vitrine : tout le monde joue jusqu’au bout'], ['elimination', 'Élimination au premier combo cassé'], ['maxcombo', 'Élimination après le combo max'], ['ssorquit', 'SS ou rien']])),
          el('label', { class: 'field' }, el('span', {}, 'Classement par'), opt('sortBy', vs.sortBy || 'Score', [['Score', 'Score'], ['PP', 'PP'], ['Accuracy', 'Précision']])),
          el('label', { class: 'field check' }, el('input', { type: 'checkbox', checked: vs.liveSort !== false, onchange: e => set('liveSort', e.target.checked) }), el('span', {}, 'Classement trié en direct')),
          el('label', { class: 'field check' }, el('input', { type: 'checkbox', checked: !!vs.hideOnBreaks, onchange: e => set('hideOnBreaks', e.target.checked) }), el('span', {}, 'Cacher le classement pendant les pauses'))),
        el('p', { class: 'muted' }, 'Tous les curseurs jouent sur la même map, chacun avec sa couleur, et le classement bouge en direct. Skin, fond, qualité et début / fin du rendu reprennent tes réglages.'),
        el('div', { class: 'vs-bar' },
          el('button', { class: 'btn ghost', disabled: n < 2 || n > 10, onclick: () => render('preview') }, icon('play'), 'Aperçu 12 s'),
          el('button', { class: 'btn primary', disabled: n < 2 || n > 10, onclick: () => render('full') }, icon('film'), 'Rendre le VS')))].filter(Boolean));
  }

  async function compare(base) {
    const btn = box.querySelector('.vs-bar .btn.primary'); if (btn) { btn.disabled = true; btn.lastChild.textContent = 'Analyse des replays…'; }
    try { result = await api('/api/vs/compare', { replays: [...picked] }); } catch (e) { toast(e.message, true); result = null; }
    draw(base);
  }

  async function render(mode) {
    try { await api('/api/vs/render', { replays: [...picked], mode }); onRender(); toast(mode === 'preview' ? 'Aperçu du VS lancé' : 'Rendu du VS lancé'); }
    catch (e) { toast(e.message, true); }
  }

  function results() {
    const R = result, P = R.players, order = P.map((p, i) => i).sort((a, b) => P[a].rank - P[b].rank);
    const lead = R.leadTime.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0])[0];
    const podium = el('div', { class: 'vs-podium' }, order.map(i => { const p = P[i]; return el('div', { class: 'vs-card' + (p.rank === 1 ? ' win' : ''), style: `--c:${p.color}` },
      el('div', { class: 'vs-rank' }, p.rank === 1 ? '👑' : '#' + p.rank), el('b', {}, p.name), el('small', { class: 'muted' }, (p.mods || []).join('') || 'NM'),
      el('div', { class: 'vs-score' }, nf(p.score)),
      el('div', { class: 'vs-line' }, el('span', {}, p.acc.toFixed(2) + '%'), el('span', {}, p.combo + '×'), el('span', { class: p.miss ? 'bad' : 'good' }, p.miss ? p.miss + ' miss' : 'FC')),
      el('div', { class: 'vs-lead' }, el('i', { style: `width:${Math.round(R.leadTime[i] * 100)}%` }), el('small', {}, `en tête ${Math.round(R.leadTime[i] * 100)} % du temps`))); }));
    const cv = el('canvas', { class: 'vs-chart', width: 900, height: 280 });
    const tip = el('div', { class: 'vs-tipbox', hidden: true });
    const tabs = el('div', { class: 'seg' }, [['ranks', 'Classement'], ['score', 'Score'], ['acc', 'Précision'], ['combo', 'Combo']].map(([k, t]) => el('button', { class: view === k ? 'on' : '', onclick: () => { view = k; tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.textContent === t)); chart(cv); } }, t)));
    const evs = R.events.filter(e => e.over.length).slice(-40).reverse();
    const story = el('div', { class: 'vs-events' }, evs.length ? evs.map(e => el('div', { class: 'vs-ev' }, el('span', { class: 'muted' }, mmss(e.t)),
      el('b', { style: `color:${P[e.who].color}` }, P[e.who].name), el('span', {}, ' passe devant '), ...e.over.flatMap((j, k) => [k ? ', ' : '', el('b', { style: `color:${P[j].color}` }, P[j].name)]), el('span', { class: 'muted' }, ` → ${e.rank === 1 ? '1er' : e.rank + 'e'}`)))
      : el('p', { class: 'muted' }, 'Aucun dépassement : le classement n’a pas bougé de toute la map.'));
    cv.addEventListener('mousemove', e => {
      const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, k = Math.max(0, Math.min(R.times.length - 1, Math.round((x * cv.width - 44) / (cv.width - 60) * (R.times.length - 1))));
      const rows = P.map((p, i) => [i, R.ranks[i][k]]).sort((a, b) => a[1] - b[1]);
      tip.hidden = false; tip.style.left = Math.min(r.width - 200, Math.max(0, e.clientX - r.left + 12)) + 'px';
      tip.replaceChildren(el('div', { class: 'muted' }, mmss(R.times[k])), ...rows.map(([i, rk]) => el('div', {}, el('i', { style: `background:${P[i].color}` }), `${rk}. ${P[i].name} · ${nf(R.score[i][k])} · ${R.acc[i][k].toFixed(2)}% · ${R.combo[i][k]}×`)));
    });
    cv.addEventListener('mouseleave', () => { tip.hidden = true; });
    requestAnimationFrame(() => chart(cv));
    return el('div', { class: 'vs-res' },
      el('div', { class: 'vs-sum' }, `${P[order[0]].name} gagne`, lead && lead[1] !== order[0] ? el('span', { class: 'muted' }, ` · ${P[lead[1]].name} a mené le plus longtemps`) : null, el('span', { class: 'muted' }, ` · ${R.events.length} dépassement${R.events.length > 1 ? 's' : ''}`)),
      podium, el('div', { class: 'vs-chartbox' }, tabs, el('div', { class: 'vs-cwrap' }, cv, tip)), el('h3', {}, 'Le film du VS'), story,
      el('p', { class: 'muted vs-note' }, 'Courbes recalculées objet par objet à partir des replays (le score final est le vrai score, l’évolution est estimée).'));
  }

  function chart(cv) {
    const R = result, P = R.players, g = cv.getContext('2d'), W = cv.width = cv.clientWidth * devicePixelRatio || 900, H = cv.height = 280 * devicePixelRatio;
    const d = devicePixelRatio, L = 44 * d, Rr = 16 * d, T = 14 * d, B = 26 * d, n = R.times.length;
    const css = getComputedStyle(document.documentElement), tx = css.getPropertyValue('--tx2').trim() || '#8a8f98', line = css.getPropertyValue('--line').trim() || 'rgba(255,255,255,.08)';
    g.clearRect(0, 0, W, H); g.font = `${11 * d}px Nunito, sans-serif`; g.fillStyle = tx; g.strokeStyle = line; g.lineWidth = d;
    const series = view === 'ranks' ? R.ranks : view === 'score' ? R.score : view === 'acc' ? R.acc : R.combo;
    let lo = Math.min(...series.flat()), hi = Math.max(...series.flat());
    if (view === 'ranks') { lo = 1; hi = Math.max(2, P.length); } else if (view === 'acc') { lo = Math.max(0, Math.min(lo, 100) - 0.5); hi = 100; } else lo = 0;
    if (hi === lo) hi = lo + 1;
    const X = i => L + (W - L - Rr) * i / (n - 1), Y = v => view === 'ranks' ? T + (H - T - B) * (v - 1) / (hi - 1) : T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    const ticks = view === 'ranks' ? Array.from({ length: hi }, (_, i) => i + 1) : [0, .25, .5, .75, 1].map(f => lo + (hi - lo) * f);
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const v of ticks) { const y = Y(v); g.beginPath(); g.moveTo(L, y); g.lineTo(W - Rr, y); g.stroke(); g.fillText(view === 'ranks' ? '#' + v : view === 'acc' ? v.toFixed(1) + '%' : v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'k' : Math.round(v), L - 6 * d, y); }
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (let k = 0; k <= 4; k++) { const i = Math.round((n - 1) * k / 4); g.fillText(mmss(R.times[i]), X(i), H - B + 7 * d); }
    P.forEach((p, i) => {
      g.strokeStyle = p.color; g.lineWidth = (P[i].rank === 1 ? 3 : 2) * d; g.lineJoin = 'round'; g.beginPath();
      series[i].forEach((v, k) => { const x = X(k), y = Y(v) + (view === 'ranks' ? (i - (P.length - 1) / 2) * 1.5 * d : 0); if (!k) g.moveTo(x, y); else if (view === 'ranks') { g.lineTo(x, Y(series[i][k - 1]) + (i - (P.length - 1) / 2) * 1.5 * d); g.lineTo(x, y); } else g.lineTo(x, y); });
      g.stroke();
    });
    if (view === 'ranks') for (const e of R.events) {
      const k = Math.max(0, Math.min(n - 1, Math.round((e.t - R.start) / Math.max(1, R.end - R.start) * (n - 1))));
      g.fillStyle = P[e.who].color; g.beginPath(); g.arc(X(k), Y(e.rank), 3.2 * d, 0, 7); g.fill();
    }
  }

  return { open };
}
