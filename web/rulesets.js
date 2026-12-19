// osu!taiko et osu!catch dans Dancing! : chronologie d'un replay jugé et dessin du jeu (1920 × 1080).
// Partagé par l'aperçu (navigateur) et l'export (Node + @napi-rs/canvas), comme web/mania.js.
// Données M (produites par rulesets.mjs) :
//   taiko : notes [t, type (0 don, 1 kat, 2 roulement, 3 swell), gros, fin, résultat, frappé à, coups requis, intervalle des ticks]
//           judg [t, résultat 0 miss / 1 ok / 2 great, écart ms, note], keys [t, touches (1 centre G, 4 centre D, 2 bord G, 8 bord D)], taps
//   catch : objs [t, x (0..512), type (0 fruit, 1 goutte, 2 gouttelette, 3 banane), couleur, hyper, attrapé]
//           judg [t, résultat 0 miss / 1 gouttelette ratée / 2 gouttelette / 3 goutte / 4 fruit, écart px, objet], cursor [t, x, dash]

import { sprite } from './osu-skin.js';
export const JUDGES = {
  taiko: [{ n: 'MISS', c: '#ff5d6a', w: 0 }, { n: 'OK', c: '#8fe3ff', w: 150 }, { n: 'GREAT', c: '#ffd45e', w: 300 }],
  catch: [{ n: 'MISS', c: '#ff5d6a', w: 0 }, { n: 'GOUTTELETTE RATÉE', c: '#ff9aa3', w: 0, soft: 1 }, { n: 'GOUTTELETTE', c: '#c7f0ff', w: 10, soft: 1 },
    { n: 'GOUTTE', c: '#9be38c', w: 100 }, { n: 'FRUIT', c: '#ffd45e', w: 300 }],
};
export const rulesetDefaults = { accent: '#ff66ab', scroll: 1250, dim: 0.8, errorBar: true };
export const taikoAcc = c => { const n = c[0] + c[1] + c[2]; return n ? (c[2] + c[1] / 2) / n * 100 : 100; };
export const catchAcc = c => { const n = c[0] + c[1] + c[2] + c[3] + c[4]; return n ? (c[2] + c[3] + c[4]) / n * 100 : 100; };
export const taikoGrade = (acc, miss = 0) => acc >= 100 ? 'SS' : acc >= 95 && !miss ? 'S' : acc >= 90 ? 'A' : acc >= 80 ? 'B' : acc >= 70 ? 'C' : 'D';
export const catchGrade = acc => acc >= 100 ? 'SS' : acc > 98 ? 'S' : acc > 94 ? 'A' : acc > 90 ? 'B' : acc > 85 ? 'C' : 'D';
export const RULESET_NAME = { taiko: 'osu!taiko', catch: 'osu!catch' };
export const isRuleset = M => M?.meta?.ruleset === 'taiko' || M?.meta?.ruleset === 'catch';

const W = 1920, H = 1080;
const idx = (arr, t) => { let lo = 0, hi = arr.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m] <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; };

export class RulesetTimeline {
  constructor(M) {
    this.M = M; const kind = M.meta.ruleset, J = this.J = JUDGES[kind], j = M.judg, n = j.length;
    this.times = j.map(x => x[0]); this.cnt = []; this.combo = new Int32Array(n); this.maxc = new Int32Array(n); this.wsum = new Float64Array(n); this.hp = new Float32Array(n);
    this.offN = new Int32Array(n); this.offS = new Float64Array(n); this.offS2 = new Float64Array(n);
    const c = J.map(() => 0); let combo = 0, maxc = 0, w = 0, hp = 1, on = 0, os = 0, os2 = 0;
    j.forEach(([, r, off], i) => {
      c[r]++; w += J[r].w;
      if (!J[r].soft) { combo = r ? combo + 1 : 0; maxc = Math.max(maxc, combo); hp = Math.min(1, Math.max(0, hp + (r ? 0.012 : -0.07))); }
      else if (r === 1) hp = Math.max(0, hp - 0.01);
      if (kind === 'taiko' && r && off !== null) { on++; os += off; os2 += off * off; }
      this.cnt.push([...c]); this.combo[i] = combo; this.maxc[i] = maxc; this.wsum[i] = w; this.hp[i] = hp; this.offN[i] = on; this.offS[i] = os; this.offS2[i] = os2;
    });
    this.total = w;
    this.offTimes = []; this.offVals = [];
    if (kind === 'taiko') {
      for (const [t, r, off] of j) if (r && off !== null) { this.offTimes.push(t); this.offVals.push(off); }
      this.keyT = M.keys.map(k => k[0]); this.taps = M.taps || [];
      this.downs = []; let prev = 0; for (const [t, k] of M.keys) { if (k & ~prev) this.downs.push(t); prev = k; }
    } else {
      this.curT = M.cursor.map(c => c[0]);
      // traînée rouge : après un fruit hyper attrapé, jusqu'au fruit suivant
      const palp = M.objs.filter(o => o[2] < 2); this.hyper = [];
      palp.forEach((o, i) => { if (o[4] && o[5] && palp[i + 1]) this.hyper.push([o[0], palp[i + 1][0]]); });
      this.caughtT = []; this.caught = [];
      for (const [t, r, off, i] of j) if (r === 4 || r === 3) { this.caughtT.push(t); this.caught.push([t, off, M.objs[i][3], M.objs[i][2]]); }
      const ms = j.filter(x => x[1] === 0); this.missT = ms.map(x => x[0]); this.missX = ms.map(x => M.objs[x[3]][1]);
    }
  }
  catcher(t) {
    const C = this.M.cursor; if (!C.length) return { x: 256, dash: 0 };
    const i = Math.max(0, idx(this.curT, t)), a = C[i], b = C[i + 1];
    if (!b || t <= a[0]) return { x: a[1], dash: a[2] };
    return { x: a[1] + (b[1] - a[1]) * (t - a[0]) / Math.max(1, b[0] - a[0]), dash: a[2] };
  }
  at(t) {
    const i = idx(this.times, t), M = this.M, kind = M.meta.ruleset;
    const counts = i >= 0 ? this.cnt[i] : this.J.map(() => 0), acc = kind === 'taiko' ? taikoAcc(counts) : catchAcc(counts);
    const on = i >= 0 ? this.offN[i] : 0, mean = on ? this.offS[i] / on : 0;
    const e = idx(this.offTimes, t), errors = [];
    for (let k = e; k >= 0 && k > e - 40; k--) errors.push({ off: this.offVals[k], age: t - this.offTimes[k] });
    const st = {
      t, counts, acc, grade: kind === 'taiko' ? taikoGrade(acc, counts[0]) : catchGrade(acc), combo: i >= 0 ? this.combo[i] : 0, maxCombo: i >= 0 ? this.maxc[i] : 0,
      score: this.total ? Math.round((M.meta.score || 1e6) * (i >= 0 ? this.wsum[i] : 0) / this.total) : 0, hp: i >= 0 ? this.hp[i] : 1,
      ur: on > 1 ? Math.sqrt(Math.max(0, this.offS2[i] / on - mean * mean)) * 10 : 0, last: i >= 0 ? M.judg[i] : null, lastIdx: i, errors,
      progress: Math.min(1, Math.max(0, (t - M.meta.start) / Math.max(1, M.meta.end - M.meta.start))),
    };
    if (kind === 'taiko') { const k = idx(this.keyT, t); st.keys = k >= 0 ? M.keys[k][1] : 0; st.kps = idx(this.downs, t) - idx(this.downs, t - 1000); }
    else { Object.assign(st, this.catcher(t)); st.hyper = this.hyper.some(([a, b]) => t >= a && t < b); }
    return st;
  }
}

// État au format de l'émulateur tosu (web/tosu-emu.js) : les widgets tosu marchent aussi en taiko et catch.
export function rulesetTosu(st, M) {
  const c = st.counts, taiko = M.meta.ruleset === 'taiko', keys = {};
  if (taiko) [1, 4, 2, 8].forEach((b, i) => { keys['k' + (i + 1)] = { down: !!(st.keys & b), count: 0 }; });
  else keys.k1 = { down: !!st.dash, count: 0 };
  return {
    st: { t: st.t, hp: st.hp, nmiss: c[0], n50: taiko ? 0 : c[2], n100: taiko ? c[1] : c[3], n300: taiko ? c[2] : c[4], nsb: 0, keys, errors: st.errors.map(e => ({ e: e.off })), strains: {}, stars: 0, bpm: M.meta.bpm || 0,
      player: M.meta.player, acc: st.acc, score: st.score, combo: st.combo, maxCombo: st.maxCombo, grade: st.grade, pp: 0, fc: 0, ur: st.ur, board: [] },
    meta: { ...M.meta, maxCombo: taiko ? M.notes.filter(n => n[1] < 2).length : M.objs.filter(o => o[2] < 2).length },
  };
}

// ---------------------------------------------------------------- dessin commun
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
const font = (px, w = 800) => `${w} ${px}px Nunito, "Segoe UI", sans-serif`;
const fmtInt = n => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
function glass(g, x, y, w, h, r = 18) {
  g.save(); rr(g, x, y, w, h, r); g.fillStyle = 'rgba(14,14,20,.55)'; g.fill();
  const gr = g.createLinearGradient(x, y, x + w * .6, y + h); gr.addColorStop(0, 'rgba(255,255,255,.14)'); gr.addColorStop(.55, 'rgba(255,255,255,.03)'); gr.addColorStop(1, 'rgba(255,255,255,.06)');
  g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 1.5; g.stroke(); g.restore();
}
function clipText(g, s, x, y, w, f, c) {
  g.font = f; g.fillStyle = c; s = String(s || '');
  if (g.measureText(s).width > w) { while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1); s += '…'; }
  g.fillText(s, x, y);
}
function backdrop(g, assets) { if (assets.backdrop) g.drawImage(assets.backdrop, 0, 0, W, H); else { g.fillStyle = '#07070a'; g.fillRect(0, 0, W, H); } }
const modsTxt = m => m.mods.length ? '  +' + m.mods.join('') : '';

function hud(g, M, st, cfg, cw = 660) {
  const m = M.meta;
  g.save(); g.textBaseline = 'alphabetic'; g.textAlign = 'right';
  g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 12;
  g.fillStyle = '#fff'; g.font = font(70, 900); g.fillText(fmtInt(st.score).padStart(8, '0'), W - 48, 96);
  g.font = font(40, 900); g.fillText(st.acc.toFixed(2) + '%', W - 48, 146);
  const aw = g.measureText(st.acc.toFixed(2) + '%').width; g.fillStyle = cfg.accent; g.fillText(st.grade, W - 48 - aw - 18, 146);
  g.shadowBlur = 0;
  rr(g, W - 408, 166, 360, 8, 4); g.fillStyle = 'rgba(255,255,255,.18)'; g.fill();
  rr(g, W - 408, 166, Math.max(8, 360 * st.progress), 8, 4); g.fillStyle = cfg.accent; g.fill();
  // vie
  rr(g, 48, 40, 560, 16, 8); g.fillStyle = 'rgba(0,0,0,.45)'; g.fill();
  const gr = g.createLinearGradient(48, 0, 608, 0); gr.addColorStop(0, cfg.accent); gr.addColorStop(1, '#ffffff');
  rr(g, 48, 40, Math.max(16, 560 * st.hp), 16, 8); g.fillStyle = gr; g.fill();
  // fiche
  glass(g, 40, 80, cw, 76, 18);
  g.textAlign = 'left';
  clipText(g, `${m.title} [${m.version}]`, 64, 112, cw - 48, font(24, 900), '#fff');
  clipText(g, `${m.player}${modsTxt(m)}  ·  ${RULESET_NAME[m.ruleset]}${m.converted ? ' (convertie)' : ''}`, 64, 142, cw - 48, font(19, 700), 'rgba(255,255,255,.7)');
  g.restore();
}

// ---------------------------------------------------------------- osu!taiko
const DON = '#eb452b', KAT = '#448ac8', ROLL = '#fcb806', SWELL = '#f08c1e';
let TSK = null, CSK = null;   // skin osu! choisi (taiko, catch)
function note(g, x, y, r, col, a = 1) {
  if (TSK && (col === DON || col === KAT)) { sprite(g, r > 60 ? (col === DON ? TSK.bigDon : TSK.bigKat) : (col === DON ? TSK.don : TSK.kat), x, y, r * 2.15, a); return; }
  g.save(); g.globalAlpha *= a;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  const gr = g.createRadialGradient(x - r * .3, y - r * .35, r * .1, x, y, r * .9); gr.addColorStop(0, '#ffffff55'); gr.addColorStop(.25, col); gr.addColorStop(1, col);
  g.beginPath(); g.arc(x, y, r * .84, 0, Math.PI * 2); g.fillStyle = gr; g.fill();
  g.beginPath(); g.arc(x, y, r * .84, 0, Math.PI * 2); g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = r * .06; g.stroke();
  g.restore();
}
function drum(g, x, y, r, keys, accent) {
  const parts = [[2, Math.PI / 2, Math.PI * 1.5, 1], [8, -Math.PI / 2, Math.PI / 2, 1], [1, Math.PI / 2, Math.PI * 1.5, 0], [4, -Math.PI / 2, Math.PI / 2, 0]];
  g.save();
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = '#26262f'; g.fill();
  for (const [bit, a0, a1, rim] of parts) {
    if (!(keys & bit)) continue;
    g.beginPath();
    if (rim) { g.arc(x, y, r, a0, a1); g.arc(x, y, r * .64, a1, a0, true); g.fillStyle = KAT; }
    else { g.moveTo(x, y); g.arc(x, y, r * .64, a0, a1); g.fillStyle = DON; }
    g.closePath(); g.shadowColor = g.fillStyle; g.shadowBlur = 24; g.fill(); g.shadowBlur = 0;
  }
  g.beginPath(); g.arc(x, y, r * .64, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 3; g.stroke();
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.strokeStyle = accent; g.lineWidth = 5; g.stroke();
  g.beginPath(); g.moveTo(x, y - r); g.lineTo(x, y + r); g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 2; g.stroke();
  g.restore();
}

export function drawTaiko(g, M, tl, t, cfg = {}, assets = {}) {
  cfg = { ...rulesetDefaults, ...cfg }; TSK = cfg.skin !== false ? assets.skin?.taiko || null : null;
  const st = tl.at(t), m = M.meta, N = M.notes, J = JUDGES.taiko;
  const LY = 380, LH = 250, cy = LY + LH / 2, TX = 480, sp = (W - TX + 120) / Math.max(400, cfg.scroll);
  backdrop(g, assets);
  // piste
  g.fillStyle = 'rgba(6,6,10,.78)'; g.fillRect(0, LY, W, LH);
  g.fillStyle = cfg.accent; g.globalAlpha = .7; g.fillRect(0, LY - 4, W, 4); g.fillRect(0, LY + LH, W, 4); g.globalAlpha = 1;
  g.fillStyle = 'rgba(22,22,30,.96)'; g.fillRect(0, LY, 320, LH); g.fillStyle = cfg.accent; g.fillRect(320, LY, 5, LH);
  // cible et éclat du dernier coup
  const L = st.last, age = L ? t - L[0] : 1e9;
  if (L && L[1] && age < 220) { const k = age / 220; g.save(); g.globalAlpha = (1 - k) * .8; g.beginPath(); g.arc(TX, cy, 70 + k * 60, 0, Math.PI * 2); g.fillStyle = J[L[1]].c; g.shadowColor = J[L[1]].c; g.shadowBlur = 40; g.fill(); g.restore(); }
  g.beginPath(); g.arc(TX, cy, 84, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 3; g.stroke();
  g.beginPath(); g.arc(TX, cy, 56, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,.07)'; g.fill(); g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 5; g.stroke();
  // notes (les plus lointaines d'abord)
  const times = tl.noteT ||= N.map(n => n[0]);
  const hi = idx(times, t + cfg.scroll + 200), lo = Math.max(0, idx(times, t - 4000));
  const swells = [];
  g.save(); g.beginPath(); g.rect(325, 0, W, H); g.clip();
  for (let i = hi; i >= lo; i--) {
    const [nt, type, big, end, res, at, need, tick] = N[i];
    const x = TX + (nt - t) * sp;
    if (type === 2) {
      const x2 = TX + (end - t) * sp, r = big ? 68 : 46; if (x2 < -r) continue;
      g.save(); rr(g, x, cy - r, Math.max(0, x2 - x), r * 2, r); g.fillStyle = '#fff'; g.fill();
      rr(g, x + r * .16, cy - r * .84, Math.max(0, x2 - x - r * .32), r * 1.68, r * .84); g.fillStyle = ROLL; g.fill();
      g.fillStyle = 'rgba(255,255,255,.7)';
      if (tick > 0) for (let tt = nt + tick; tt < end - 1; tt += tick) { const tx = TX + (tt - t) * sp; if (tx > -10 && tx < W + 10) { g.beginPath(); g.arc(tx, cy, r * .16, 0, Math.PI * 2); g.fill(); } }
      g.restore(); note(g, Math.max(x, Math.min(TX, x2)), cy, r, ROLL);
    } else if (type === 3) {
      if (t >= nt && t <= end + 400) swells.push(N[i]);
      else if (t < nt) { note(g, x, cy, 60, SWELL); g.save(); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 5; g.beginPath(); for (let a = 0; a < 14; a += .2) g.lineTo(x + Math.cos(a) * a * 2.6, cy + Math.sin(a) * a * 2.6); g.stroke(); g.restore(); }
    } else {
      const r = big ? 76 : 50, col = type ? KAT : DON;
      if (res > 0 && at <= t) {
        const k = (t - at) / 280; if (k > 1) continue;
        note(g, TX + k * 140, cy - Math.sin(k * Math.PI / 2) * 200, r * (1 - k * .3), col, 1 - k);
      } else {
        if (x > W + r || x < -r) continue;
        const a = res === 0 && t > nt ? Math.max(0, 1 - (t - nt) / 500) : 1;
        if (a > 0) note(g, x, cy, r, col, a);
      }
    }
  }
  g.restore();
  for (const [nt, , , end, , , need] of swells) {
    const tp = tl.taps, n = idx(tp, Math.min(t, end)) - idx(tp, nt - 1), left = Math.max(0, need - n), a = t > end ? 1 - (t - end) / 400 : 1;
    g.save(); g.globalAlpha = a;
    g.beginPath(); g.arc(TX, cy, 120 + 30 * Math.min(1, n / need), 0, Math.PI * 2); g.fillStyle = 'rgba(240,140,30,.25)'; g.fill(); g.strokeStyle = SWELL; g.lineWidth = 8; g.stroke();
    note(g, TX, cy, 60, SWELL);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font(54, 900); g.fillText(left ? String(left) : '✓', TX, cy - 190);
    g.restore();
  }
  drum(g, 165, cy, 96, st.keys, cfg.accent);
  if (st.combo > 0) {
    g.save(); g.textAlign = 'center'; g.textBaseline = 'middle'; const pop = L && age < 120 ? 1 + (1 - age / 120) * .12 : 1;
    g.translate(165, cy); g.scale(pop, pop); g.font = font(st.combo >= 1000 ? 50 : 62, 900); g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(st.combo, 0, 4); g.fillStyle = '#fff'; g.fillText(st.combo, 0, 4); g.restore();
  }
  // jugement
  if (L && age < 450) {
    const k = age / 450; g.save(); g.globalAlpha = 1 - k * k; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = font(48, 900); g.fillStyle = J[L[1]].c; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 10; g.fillText(J[L[1]].n, TX, LY - 30 - k * 26); g.restore();
  }
  if (cfg.errorBar) errorBar(g, st, m.windows, 1010);
  hud(g, M, st, cfg);
}
function errorBar(g, st, win, y) {
  if (!win) return;
  const [, ok, great] = win, half = 260, k = half / ok, x = W / 2;
  g.save();
  rr(g, x - half, y - 5, half * 2, 10, 5); g.fillStyle = 'rgba(143,227,255,.35)'; g.fill();
  rr(g, x - great * k, y - 5, great * 2 * k, 10, 5); g.fillStyle = 'rgba(255,212,94,.6)'; g.fill();
  g.fillStyle = '#fff'; g.fillRect(x - 1.5, y - 16, 3, 32);
  for (const e of st.errors) { const a = Math.max(0, 1 - e.age / 4000); if (!a) continue; g.globalAlpha = a; g.fillStyle = Math.abs(e.off) <= great ? '#ffd45e' : '#8fe3ff'; g.fillRect(x + Math.max(-half, Math.min(half, e.off * k)) - 2, y - 14, 4, 28); }
  g.restore();
}

// ---------------------------------------------------------------- osu!catch
const FRUIT = ['#ff5d6a', '#ffcf4a', '#6be09a', '#5ab8ff'];
function fruit(g, x, y, r, col, hyper, a = 1) {
  const sf = CSK && CSK.fruits[Math.max(0, FRUIT.indexOf(col)) % CSK.fruits.length];
  if (sf) { if (hyper) { g.save(); g.globalAlpha *= a; g.shadowColor = '#ff2d55'; g.shadowBlur = r; sprite(g, sf, x, y, r * 2.3); g.restore(); } else sprite(g, sf, x, y, r * 2.3, a); return; }
  g.save(); g.globalAlpha *= a;
  if (hyper) { g.shadowColor = '#ff2d55'; g.shadowBlur = r * .9; g.beginPath(); g.arc(x, y, r * 1.12, 0, Math.PI * 2); g.strokeStyle = '#ff2d55'; g.lineWidth = r * .14; g.stroke(); g.shadowBlur = 0; }
  const gr = g.createRadialGradient(x - r * .35, y - r * .4, r * .1, x, y, r); gr.addColorStop(0, '#ffffff'); gr.addColorStop(.3, col); gr.addColorStop(1, col);
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = gr; g.fill();
  g.lineWidth = r * .1; g.strokeStyle = 'rgba(255,255,255,.85)'; g.stroke();
  g.beginPath(); g.moveTo(x, y - r * .95); g.quadraticCurveTo(x + r * .25, y - r * 1.35, x + r * .5, y - r * 1.25); g.strokeStyle = '#3d8b3d'; g.lineWidth = r * .14; g.lineCap = 'round'; g.stroke();
  g.restore();
}
function droplet(g, x, y, r, col, a = 1) {
  if (CSK?.drops) { sprite(g, CSK.drops[Math.max(0, FRUIT.indexOf(col)) % CSK.drops.length], x, y, r * 2.6, a); return; }
  g.save(); g.globalAlpha *= a; g.beginPath(); g.moveTo(x, y - r * 1.5); g.bezierCurveTo(x + r * 1.1, y - r * .2, x + r, y + r, x, y + r); g.bezierCurveTo(x - r, y + r, x - r * 1.1, y - r * .2, x, y - r * 1.5);
  g.fillStyle = col; g.fill(); g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = Math.max(1.5, r * .14); g.stroke(); g.restore();
}
function banana(g, x, y, r, a = 1) {
  if (CSK?.banana) { sprite(g, CSK.banana, x, y, r * 2.4, a); return; }
  g.save(); g.globalAlpha *= a; g.translate(x, y); g.rotate(-.5);
  g.beginPath(); g.arc(0, -r * .4, r, Math.PI * .15, Math.PI * .85); g.arc(0, -r * 1.1, r * 1.25, Math.PI * .78, Math.PI * .22, true); g.closePath();
  g.fillStyle = '#ffe04a'; g.fill(); g.strokeStyle = '#8a6a00'; g.lineWidth = r * .1; g.stroke(); g.restore();
}

export function drawCatch(g, M, tl, t, cfg = {}, assets = {}) {
  cfg = { ...rulesetDefaults, ...cfg }; CSK = cfg.skin !== false ? assets.skin?.catch || null : null;
  const st = tl.at(t), m = M.meta, O = M.objs, S = 2, x0 = (W - 512 * S) / 2, plateY = 930, topY = 30, pre = m.preempt;
  const R = 32 * m.scale * S * .9, X = x => x0 + x * S, Y = dt => plateY - dt / pre * (plateY - topY);
  backdrop(g, assets);
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(0,0,0,.15)'); gr.addColorStop(1, 'rgba(0,0,0,.45)');
  g.fillStyle = gr; g.fillRect(x0 - 24, 0, 512 * S + 48, H);
  g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x0 - 26, 0, 2, H); g.fillRect(x0 + 512 * S + 24, 0, 2, H);
  // objets
  const times = tl.objT ||= O.map(o => o[0]);
  const hi = idx(times, t + pre), lo = Math.max(0, idx(times, t - 600));
  for (let i = hi; i >= lo; i--) {
    const [ot, ox, type, col, hyper, res] = O[i], dt = ot - t;
    if (dt < 0 && res) continue;                               // attrapé
    const a = dt < 0 ? Math.max(0, 1 - -dt / 350) : Math.min(1, (pre - dt) / 160);
    const x = X(ox), y = Y(dt); if (a <= 0) continue;
    if (type === 0) fruit(g, x, y, R, FRUIT[col], hyper, a);
    else if (type === 1) droplet(g, x, y, R * .5, FRUIT[col], a);
    else if (type === 2) { g.globalAlpha = a; g.beginPath(); g.arc(x, y, R * .26, 0, Math.PI * 2); g.fillStyle = FRUIT[col]; g.fill(); g.globalAlpha = 1; }
    else banana(g, x, y, R * .8, a);
  }
  // attrapeur : traînée en dash (rouge en hyperdash), fruits empilés sur le plateau
  const pw = 106.75 * m.scale * S, ph = 30;
  const L = st.last, age = L ? t - L[0] : 1e9, bounce = L && L[1] >= 3 && age < 140 ? Math.sin(age / 140 * Math.PI) * 7 : 0;
  if (st.dash || st.hyper) for (let k = 3; k >= 1; k--) {
    const p = tl.catcher(t - k * 35); g.save(); g.globalAlpha = .22 / k * 1.5; rr(g, X(p.x) - pw / 2, plateY, pw, ph, ph / 2); g.fillStyle = st.hyper ? '#ff2d55' : cfg.accent; g.fill(); g.restore();
  }
  const px = X(st.x), py = plateY + bounce;
  const ci = idx(tl.caughtT, t), lastMiss = tl.missT[idx(tl.missT, t)] ?? -1e9;
  g.save(); g.beginPath(); g.rect(px - pw / 2 - R, py - R * 3, pw + 2 * R, R * 3); g.clip();
  for (let k = ci, n = 0; k >= 0 && n < 10; k--) {
    const [ct, off, col, type] = tl.caught[k]; if (ct <= lastMiss) break; if (type) continue;
    fruit(g, px + Math.max(-pw / 2, Math.min(pw / 2, off * S)) * .9, py - R * .55 - (n % 3) * R * .4, R * .62, FRUIT[col], 0, n === 0 ? Math.min(1, (t - ct) / 60) : 1); n++;
  }
  g.restore();
  if (CSK?.catcher) {   // attrapeur du skin, plateau au niveau du nôtre
    const cw = pw * 1.15, ch = cw * CSK.catcher.height / CSK.catcher.width;
    g.save(); if (st.dash || st.hyper) { g.shadowColor = st.hyper ? '#ff2d55' : '#fff'; g.shadowBlur = 24; } g.drawImage(CSK.catcher, px - cw / 2, py - ch * .06, cw, ch); g.restore();
  } else {
  g.save(); g.shadowColor = st.hyper ? '#ff2d55' : cfg.accent; g.shadowBlur = st.dash ? 28 : 14;
  const pg = g.createLinearGradient(0, py, 0, py + ph); pg.addColorStop(0, '#ffffff'); pg.addColorStop(.35, st.hyper ? '#ff6b81' : cfg.accent); pg.addColorStop(1, '#3a3a48');
  rr(g, px - pw / 2, py, pw, ph, ph / 2); g.fillStyle = pg; g.fill(); g.restore();
  rr(g, px - pw / 2, py, pw, ph, ph / 2); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2.5; g.stroke();
  }
  g.beginPath(); g.ellipse(px, plateY + ph + 26, pw * .45, 8, 0, 0, Math.PI * 2); g.fillStyle = 'rgba(0,0,0,.35)'; g.fill();
  // ratés récents
  for (let k = idx(tl.missT, t); k >= 0 && t - tl.missT[k] < 600; k--) {
    const a = 1 - (t - tl.missT[k]) / 600; g.save(); g.globalAlpha = a; g.strokeStyle = '#ff5d6a'; g.lineWidth = 7; g.lineCap = 'round';
    const mx = X(tl.missX[k]), my = plateY + 70, s = 16; g.beginPath(); g.moveTo(mx - s, my - s); g.lineTo(mx + s, my + s); g.moveTo(mx + s, my - s); g.lineTo(mx - s, my + s); g.stroke(); g.restore();
  }
  // combo
  if (st.combo > 0) {
    g.save(); g.textAlign = 'right'; g.textBaseline = 'alphabetic'; const pop = L && L[1] >= 3 && age < 120 ? 1 + (1 - age / 120) * .1 : 1;
    g.translate(x0 - 60, plateY + 10); g.scale(pop, pop); g.font = font(96, 900); g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,.6)'; g.strokeText(st.combo + '×', 0, 0);
    g.fillStyle = '#fff'; g.fillText(st.combo + '×', 0, 0); g.restore();
  }
  hud(g, M, st, cfg, 360);
}

export const drawRuleset = (g, M, tl, t, cfg, assets) => (M.meta.ruleset === 'taiko' ? drawTaiko : drawCatch)(g, M, tl, t, cfg, assets);

// ---------------------------------------------------------------- intro et résultats (export)
export function drawRulesetIntro(g, M, p, cfg, assets) {
  cfg = { ...rulesetDefaults, ...cfg }; const m = M.meta, W2 = W / 2;
  backdrop(g, assets);
  const a = Math.min(1, p * 4) * Math.min(1, (1 - p) * 5), y = 470 - (1 - Math.min(1, p * 3)) ** 3 * 40;
  g.save(); g.globalAlpha = a; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = cfg.accent; g.font = font(22); g.fillText(RULESET_NAME[m.ruleset] + (m.converted ? ' · map convertie' : ''), W2, y - 70);
  g.fillStyle = '#fff'; g.font = font(72, 900); g.fillText(m.title, W2, y);
  g.fillStyle = 'rgba(255,255,255,.7)'; g.font = font(30, 700); g.fillText(m.artist, W2, y + 50);
  g.fillStyle = cfg.accent; g.font = font(26, 800); g.fillText(`[${m.version}]  ·  mappée par ${m.creator}`, W2, y + 96);
  g.fillStyle = '#fff'; g.font = font(28, 900); g.fillText(m.player + modsTxt(m), W2, y + 190);
  g.restore();
}
export function drawRulesetResults(g, M, p, cfg, assets) {
  cfg = { ...rulesetDefaults, ...cfg }; const m = M.meta, c = m.counts;
  backdrop(g, assets);
  const e = t => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3, a = e(p * 4);
  g.save(); g.globalAlpha = a; glass(g, 360, 170 + (1 - a) * 30, 1200, 740, 28);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  clipText(g, m.title, 420, 250, 900, font(44, 900), '#fff');
  clipText(g, `${m.artist} · [${m.version}] · ${RULESET_NAME[m.ruleset]}`, 420, 292, 1080, font(22, 700), 'rgba(255,255,255,.7)');
  g.fillStyle = cfg.accent; g.font = font(220, 900); g.textAlign = 'center'; g.globalAlpha = e(p * 3 - .3);
  g.fillText(m.grade, 620, 600); g.globalAlpha = a;
  g.textAlign = 'left'; g.fillStyle = 'rgba(255,255,255,.6)'; g.font = font(18); g.fillText('PRÉCISION', 860, 380); g.fillText('SCORE', 860, 470); g.fillText('COMBO MAX', 1200, 470);
  g.fillStyle = '#fff'; g.font = font(58, 900); g.fillText(m.acc.toFixed(2) + '%', 856, 440);
  g.font = font(40, 900); g.fillText(fmtInt(m.score * e(p * 2)), 856, 520); g.fillText(m.combo + '×', 1196, 520);
  const rows = m.ruleset === 'taiko'
    ? [['GREAT', '#ffd45e', c.n300], ['OK', '#8fe3ff', c.n100], ['MISS', '#ff5d6a', c.miss]]
    : [['FRUITS', '#ffd45e', c.n300], ['GOUTTES', '#9be38c', c.n100], ['GOUTTELETTES', '#c7f0ff', c.n50], ['RATÉS', '#ff5d6a', c.miss + c.n200]];
  rows.forEach(([n, col, v], i) => {
    const x = 860 + (i % 2) * 330, y = 600 + Math.floor(i / 2) * 70;
    rr(g, x, y, 300, 54, 14); g.fillStyle = 'rgba(255,255,255,.06)'; g.fill();
    g.fillStyle = col; g.font = font(20, 900); g.fillText(n, x + 18, y + 35);
    g.textAlign = 'right'; g.fillStyle = '#fff'; g.font = font(30, 900); g.fillText(fmtInt(Math.round(v * e(p * 2.5))), x + 282, y + 38); g.textAlign = 'left';
  });
  g.fillStyle = 'rgba(255,255,255,.7)'; g.font = font(22, 800); g.fillText(m.player + modsTxt(m) + '  ·  ' + m.playedAt, 420, 860);
  g.restore();
}
