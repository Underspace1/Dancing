// Replay Analyzer / Miss Analyzer : rejoue un replay sur sa map et explique chaque miss.
//   osu!standard : position du curseur à chaque frame, jugement des cercles et sliders (règles de stable simplifiées :
//                  notelock, fenêtres 300/100/50, suivi des sliders aux allers-retours et à la fin), raison de chaque miss.
//   osu!mania / Quaver : jugements du moteur mania (mania.mjs / quaver.mjs), colonnes et appuis autour de chaque miss.
// Les chiffres officiels du replay (.osr / .qr) restent affichés à côté : la simulation peut différer de quelques unités.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { lzmaDecode } from './lzma.mjs';
import { readOsrFull } from './mania.mjs';
import { replayData } from './quaver.mjs';

// ---------- map osu!standard ----------
export function parseOsuStd(text) {
  const m = { cs: 5, od: 5, ar: null, hp: 5, sm: 1.4, stack: 0.7, objects: [], tps: [], title: '', artist: '', version: '', creator: '', bg: '' };
  let sec = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line || line.startsWith('//')) continue;
    if (line[0] === '[') { sec = line.slice(1, -1); continue; }
    if (sec === 'HitObjects') {
      const p = line.split(','), type = +p[3], o = { x: +p[0], y: +p[1], t: +p[2], type: type & 1 ? 'c' : type & 2 ? 's' : type & 8 ? 'sp' : 'c', nc: !!(type & 4) };
      if (o.type === 's') { const [kind, ...pts] = p[5].split('|'); o.kind = kind; o.pts = [[o.x, o.y], ...pts.map(s => s.split(':').map(Number))]; o.slides = +p[6] || 1; o.len = +p[7] || 0; }
      if (o.type === 'sp') o.end = +p[5];
      m.objects.push(o);
    } else if (sec === 'TimingPoints') {
      const p = line.split(','); if (p.length >= 2) m.tps.push({ t: +p[0], bl: +p[1], on: p[6] === undefined ? true : p[6] === '1' });
    } else if (sec === 'Events') {
      const ev = line.match(/^0\s*,\s*0\s*,\s*"([^"]+)"/); if (ev && !m.bg) m.bg = ev[1];
    } else {
      const kv = line.match(/^(\w+)\s*:\s*(.*)$/); if (!kv) continue;
      const [, k, v] = kv;
      if (k === 'CircleSize') m.cs = +v; else if (k === 'OverallDifficulty') m.od = +v; else if (k === 'ApproachRate') m.ar = +v;
      else if (k === 'SliderMultiplier') m.sm = +v; else if (k === 'StackLeniency') m.stack = +v; else if (k === 'Mode') m.mode = +v;
      else if (k === 'Title') m.title = v; else if (k === 'Artist') m.artist = v; else if (k === 'Version') m.version = v; else if (k === 'Creator') m.creator = v;
    }
  }
  if (m.ar == null) m.ar = m.od;
  m.objects.sort((a, b) => a.t - b.t);
  return m;
}

// Chemin d'un slider (L linéaire, P arc de cercle, B Bézier, C traité en linéaire), coupé à sa longueur en pixels.
export function sliderPath(o) {
  const pts = o.pts, out = [];
  const bez = cp => { const n = Math.max(8, Math.min(60, Math.round(cp.reduce((s, p, i) => i ? s + Math.hypot(p[0] - cp[i - 1][0], p[1] - cp[i - 1][1]) : 0, 0) / 6)));
    for (let k = 0; k <= n; k++) { const t = k / n, q = cp.map(p => [...p]); for (let r = q.length - 1; r > 0; r--) for (let i = 0; i < r; i++) q[i] = [q[i][0] + (q[i + 1][0] - q[i][0]) * t, q[i][1] + (q[i + 1][1] - q[i][1]) * t]; out.push(q[0]); } };
  if (o.kind === 'P' && pts.length === 3) {
    const [a, b, c] = pts, d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
    if (Math.abs(d) > 1e-3) {
      const sq = p => p[0] * p[0] + p[1] * p[1];
      const cx = (sq(a) * (b[1] - c[1]) + sq(b) * (c[1] - a[1]) + sq(c) * (a[1] - b[1])) / d, cy = (sq(a) * (c[0] - b[0]) + sq(b) * (a[0] - c[0]) + sq(c) * (b[0] - a[0])) / d;
      const r = Math.hypot(a[0] - cx, a[1] - cy), a0 = Math.atan2(a[1] - cy, a[0] - cx);
      let a2 = Math.atan2(c[1] - cy, c[0] - cx); const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cross > 0) { while (a2 < a0) a2 += 2 * Math.PI; } else { while (a2 > a0) a2 -= 2 * Math.PI; }
      const span = o.len / r * Math.sign(a2 - a0 || 1), n = Math.max(8, Math.ceil(Math.abs(span) * r / 6));
      for (let k = 0; k <= n; k++) { const t = a0 + span * k / n; out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); }
      return cut(out, o.len);
    }
  }
  if (o.kind === 'B') { let seg = [pts[0]]; for (let i = 1; i < pts.length; i++) { seg.push(pts[i]); if (i + 1 < pts.length && pts[i][0] === pts[i + 1][0] && pts[i][1] === pts[i + 1][1]) { bez(seg); seg = []; } } if (seg.length > 1) bez(seg); }
  else out.push(...pts);
  return cut(out, o.len);
}
function cut(pts, len) {
  const out = [pts[0]]; let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = out.at(-1), [x1, y1] = pts[i], d = Math.hypot(x1 - x0, y1 - y0); if (d < 1e-6) continue;
    if (acc + d >= len) { const k = (len - acc) / d; out.push([x0 + (x1 - x0) * k, y0 + (y1 - y0) * k]); return out; }
    acc += d; out.push([x1, y1]);
  }
  // trop court : prolongé en ligne droite dans la dernière direction
  if (out.length > 1 && acc < len) { const [a, b] = out.slice(-2), d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; out.push([b[0] + (b[0] - a[0]) / d * (len - acc), b[1] + (b[1] - a[1]) / d * (len - acc)]); }
  return out;
}
export function pathAt(pts, f) {
  let total = 0; const seg = []; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); total += d; }
  let want = Math.max(0, Math.min(1, f)) * total;
  for (let i = 0; i < seg.length; i++) { if (want <= seg[i] || i === seg.length - 1) { const k = seg[i] ? want / seg[i] : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]; } want -= seg[i]; }
  return pts[0];
}

// ---------- frames osu!standard : [t, x, y, touches] ; touches : 1 = M1/K1, 2 = M2/K2 ----------
export function stdFrames(data) {
  let t = 0; const out = [];
  for (const s of lzmaDecode(data).toString('latin1').split(',')) {
    const [w, x, y, z] = s.split('|'); if (z === undefined || w === '-12345') continue;
    t += Number(w); const k = Number(z) | 0;
    out.push([t, +(+x).toFixed(1), +(+y).toFixed(1), (k & 5 ? 1 : 0) | (k & 10 ? 2 : 0)]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

const bsearch = (frames, t) => { let lo = 0, hi = frames.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (frames[m][0] <= t) lo = m; else hi = m - 1; } return lo; };
export function cursorAt(frames, t) {
  if (!frames.length) return [256, 192];
  const i = bsearch(frames, t), a = frames[i], b = frames[i + 1];
  if (!b || t <= a[0]) return [a[1], a[2]];
  const k = (t - a[0]) / Math.max(1, b[0] - a[0]); return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function analyzeStd(map, frames, mods = []) {
  const hr = mods.includes('HR'), ez = mods.includes('EZ');
  const adj = v => hr ? Math.min(10, v * 1.4) : ez ? v / 2 : v;
  const cs = hr ? Math.min(10, map.cs * 1.3) : ez ? map.cs / 2 : map.cs, od = adj(map.od), ar = adj(map.ar);
  const r = 54.4 - 4.48 * cs, w = [200 - 10 * od, 140 - 8 * od, 80 - 6 * od];          // fenêtres 50 / 100 / 300 (±ms)
  const preempt = ar < 5 ? 1200 + 600 * (5 - ar) / 5 : 1200 - 750 * (ar - 5) / 5;
  const tps = map.tps, beat = t => { let b = 500; for (const p of tps) { if (p.t > t + 1) break; if (p.on && p.bl > 0) b = p.bl; } return b; };
  const sv = t => { let s = 1; for (const p of tps) { if (p.t > t + 1) break; s = p.on && p.bl > 0 ? 1 : p.bl < 0 ? Math.max(0.1, Math.min(10, -100 / p.bl)) : s; } return s; };
  // objets : position (HR = retourné), pile (objets superposés décalés comme dans osu!), fin des sliders
  const scale = (1 - 0.7 * (cs - 5) / 5) / 2;
  const objs = map.objects.filter(o => o.type !== 'sp').map(o => {
    const y = hr ? 384 - o.y : o.y, q = { t: o.t, x: o.x, y, type: o.type, nc: o.nc, stack: 0 };
    if (o.type === 's') {
      const pts = sliderPath(o).map(([px, py]) => [px, hr ? 384 - py : py]);
      q.span = o.len / (map.sm * 100 * sv(o.t)) * beat(o.t); q.slides = o.slides; q.end = o.t + q.span * o.slides; q.path = pts;
    }
    return q;
  });
  for (let i = objs.length - 1; i > 0; i--) {
    const a = objs[i]; if (a.stack) continue;
    for (let j = i - 1, n = 0; j >= 0; j--) {
      const b = objs[j]; if (a.t - (b.end || b.t) > preempt * map.stack) break;
      if (Math.hypot(a.x - b.x, a.y - b.y) < 3) { b.stack = ++n; a.stack ||= 0; }
    }
  }
  for (const o of objs) { const off = o.stack * scale * -6.4; o.x += off; o.y += off; if (o.path) o.path = o.path.map(([px, py]) => [px + off, py + off]); }
  const posAt = (o, t) => { if (!o.path) return [o.x, o.y]; const p = Math.max(0, Math.min(o.slides, (t - o.t) / o.span)), s = Math.floor(p), f = p - s; return pathAt(o.path, s % 2 ? 1 - f : f); };

  // appuis : passage de « rien » à une touche (M1/K1 ou M2/K2)
  // Relax : le jeu clique tout seul dès que le curseur est sur l'objet (appuis du replay absents ou sans valeur) ;
  // Autopilot : le jeu place le curseur, seuls les appuis comptent.
  const rx = mods.includes('RX'), ap = mods.includes('AP');
  const presses = []; let prev = 0;
  if (rx) for (const o of objs) {
    const inside = t => { const [cx, cy] = cursorAt(frames, t); return Math.hypot(cx - o.x, cy - o.y) <= r; };
    let hit = inside(o.t) ? o.t : null;
    if (hit === null) for (let t = o.t - w[2]; t <= o.t + w[0]; t += 4) if (inside(t)) { hit = t; break; }
    if (hit !== null) { const [cx, cy] = cursorAt(frames, hit); presses.push([hit, cx, cy]); }
  }
  else for (const [t, x, y, k] of frames) { const nw = k & ~prev; if (nw) presses.push([t, x, y]); prev = k; }
  presses.sort((a, b) => a[0] - b[0]);
  const held = t => { if (rx) return true; const f = frames[bsearch(frames, t)]; return f && f[3] !== 0; };

  const res = objs.map(() => ({ r: null, off: null }));
  let next = 0;
  const settle = t => { while (next < objs.length && objs[next].t + w[0] < t) { if (res[next].r === null) res[next].r = 0; next++; } };
  for (const [t, x, y] of presses) {
    settle(t);
    // notelock : seul l'objet non jugé le plus ancien peut être touché
    let i = next; while (i < objs.length && res[i].r !== null) i++;
    if (i >= objs.length) continue;
    const o = objs[i], off = t - o.t, inside = ap || Math.hypot(x - o.x, y - o.y) <= r;
    if (inside && Math.abs(off) <= w[0]) { res[i].r = Math.abs(off) <= w[2] ? 3 : Math.abs(off) <= w[1] ? 2 : 1; res[i].off = off; res[i].press = [t, x, y]; if (i === next) next++; }
    else if (!inside) {
      // clic sur un objet suivant pendant que celui-ci attend : bloqué (notelock)
      for (let j = i + 1; j < objs.length && objs[j].t - preempt < t; j++) if (res[j].r === null && Math.hypot(x - objs[j].x, y - objs[j].y) <= r) { res[i].lock = res[i].lock || [t, x, y, j]; break; }
    }
  }
  settle(Infinity);
  // sliders : suivi (touche tenue, curseur dans le cercle de suivi) aux allers-retours et juste avant la fin
  const follow = 2.4 * r;
  objs.forEach((o, i) => {
    if (o.type !== 's') return;
    const checks = []; for (let s = 1; s <= o.slides; s++) checks.push(s === o.slides ? Math.max(o.t + (o.end - o.t) / 2, o.end - 36) : o.t + o.span * s);
    const ok = checks.map(t => { const [cx, cy] = cursorAt(frames, t), [px, py] = posAt(o, t); return held(t) && Math.hypot(cx - px, cy - py) <= follow; });
    res[i].follow = ok;
    const head = res[i].r;
    res[i].sliderbreak = head === 0 || ok.includes(false);
    if (head === 0 && ok.some(Boolean)) res[i].r = 1;            // tête ratée mais slider suivi : 50/100, pas un miss
  });

  // raisons des miss
  const misses = [], errors = [];
  objs.forEach((o, i) => {
    const q = res[i];
    if (q.off !== null && !rx) errors.push(q.off);         // en Relax, le timing est celui du jeu, pas du joueur
    if (q.r !== 0 && !(o.type === 's' && q.sliderbreak)) return;
    const kind = q.r === 0 ? 'miss' : 'sliderbreak';
    const at = q.r === 0 ? o.t : (q.follow ? o.t + o.span * (q.follow.indexOf(false) + 1) : o.t);
    const [cx, cy] = cursorAt(frames, kind === 'miss' ? o.t : Math.min(at, o.end - 36)), [tx, ty] = kind === 'miss' ? [o.x, o.y] : posAt(o, Math.min(at, o.end - 36));
    const dist = Math.hypot(cx - tx, cy - ty) / r;
    let reason, detail = null;
    if (kind === 'sliderbreak') { reason = q.r !== null && res[i].press ? 'slider lâché' : 'tête du slider ratée'; if (res[i].press && q.follow?.includes(false)) reason = held(Math.min(at, o.end - 36)) ? 'sorti du slider' : 'touche relâchée trop tôt'; }
    else {
      const near = presses.filter(p => p[0] >= o.t - 400 && p[0] <= o.t + w[0]);
      const inCircle = near.filter(p => Math.hypot(p[1] - o.x, p[2] - o.y) <= r), timed = near.filter(p => Math.abs(p[0] - o.t) <= w[0]);
      if (rx) reason = dist <= 1 ? 'curseur arrivé trop tard (Relax)' : 'curseur hors du cercle (Relax)';
      else if (q.lock) { reason = 'notelock'; detail = { press: q.lock }; }
      else if (inCircle.length) { const p = inCircle.reduce((a, b) => Math.abs(b[0] - o.t) < Math.abs(a[0] - o.t) ? b : a); reason = p[0] < o.t ? 'trop tôt' : 'trop tard'; detail = { off: Math.round(p[0] - o.t), press: p }; }
      else if (timed.length) { const p = timed.reduce((a, b) => Math.hypot(b[1] - o.x, b[2] - o.y) < Math.hypot(a[1] - o.x, a[2] - o.y) ? b : a); reason = 'clic à côté'; detail = { off: Math.round(p[0] - o.t), px: Math.round(Math.hypot(p[1] - o.x, p[2] - o.y) - r), press: p }; }
      else reason = dist <= 1 ? 'pas de clic (curseur dessus)' : 'pas de clic';
    }
    misses.push({ i, t: Math.round(at), kind, reason, cursor: [+cx.toFixed(1), +cy.toFixed(1)], dist: +dist.toFixed(2), ...detail });
  });
  return { r, w, preempt, objs: objs.map((o, i) => ({ t: o.t, x: +o.x.toFixed(1), y: +o.y.toFixed(1), type: o.type, nc: o.nc, end: o.end, path: o.path?.filter((_, k, a) => k % 2 === 0 || k === a.length - 1).map(p => [+p[0].toFixed(1), +p[1].toFixed(1)]), r: res[i].r, off: res[i].off })), misses, errors };
}

export function errorStats(errors) {
  if (!errors.length) return { mean: 0, ur: 0, early: 0, late: 0, hist: [] };
  const mean = errors.reduce((a, b) => a + b, 0) / errors.length, sd = Math.sqrt(errors.reduce((a, b) => a + (b - mean) ** 2, 0) / errors.length);
  const hist = new Array(41).fill(0); for (const e of errors) hist[Math.max(0, Math.min(40, Math.round(e / 5) + 20))]++;
  return { mean: +mean.toFixed(2), ur: +(sd * 10).toFixed(2), early: errors.filter(e => e < 0).length, late: errors.filter(e => e > 0).length, hist };
}

// .osu d'un md5 : danser.db d'abord (instantané), sinon Songs parcouru une fois et mis en cache.
export async function findOsu(md5, songs, dbFile, cacheFile) {
  try {
    const db = new DatabaseSync(dbFile, { readOnly: true });
    try { const r = db.prepare('SELECT dir, file FROM beatmaps WHERE md5 = ?').get(md5); if (r) { const f = path.join(songs, r.dir, r.file); if (fs.existsSync(f)) return f; } } finally { db.close(); }
  } catch { }
  let idx = {}; try { idx = JSON.parse(await fsp.readFile(cacheFile, 'utf8')); } catch { }
  for (const [rel, v] of Object.entries(idx)) if (v[2] === md5 && fs.existsSync(path.join(songs, rel))) return path.join(songs, rel);
  let found = null, dirty = false, dirs = [];
  try { dirs = await fsp.readdir(songs, { withFileTypes: true }); } catch { return null; }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    let files = []; try { files = await fsp.readdir(path.join(songs, d.name)); } catch { continue; }
    for (const f of files) {
      if (!f.toLowerCase().endsWith('.osu')) continue;
      const rel = path.join(d.name, f); let st; try { st = await fsp.stat(path.join(songs, rel)); } catch { continue; }
      const c = idx[rel]; if (c && c[0] === st.mtimeMs && c[1] === st.size) { if (c[2] === md5) found = path.join(songs, rel); continue; }
      const h = createHash('md5').update(await fsp.readFile(path.join(songs, rel))).digest('hex'); idx[rel] = [st.mtimeMs, st.size, h]; dirty = true;
      if (h === md5) found = path.join(songs, rel);
    }
  }
  if (dirty) await fsp.writeFile(cacheFile, JSON.stringify(idx)).catch(() => {});
  return found;
}

export async function analyzeReplay(file, { songs, dbFile, cacheDir }) {
  if (/\.qr$/i.test(file)) return analyzeMania(await replayData(file, songs, cacheDir));
  const osr = readOsrFull(await fsp.readFile(file));
  if (osr.mode === 3) return analyzeMania(await replayData(file, songs, cacheDir));
  if (osr.mode !== 0) throw Error('Analyse disponible pour osu!standard, osu!mania et Quaver (pas encore pour taiko et catch).');
  const mapFile = await findOsu(osr.md5, songs, dbFile, path.join(cacheDir, 'std-maps.json'));
  if (!mapFile) throw Error('Map introuvable dans Songs : installe la version de la map jouée dans ce replay.');
  const map = parseOsuStd(await fsp.readFile(mapFile, 'utf8')), frames = stdFrames(osr.data), a = analyzeStd(map, frames, osr.mods);
  const first = a.objs[0]?.t ?? 0, last = a.objs.length ? Math.max(...a.objs.map(o => o.end || o.t)) : 0;
  return {
    game: 'osu', mode: 0,
    meta: { title: map.title, artist: map.artist, version: map.version, creator: map.creator, player: osr.player, mods: osr.mods, score: osr.score, combo: osr.combo,
      counts: osr.counts, start: first, end: last, radius: a.r, windows: a.w, preempt: a.preempt, hr: osr.mods.includes('HR'), bg: map.bg, dir: path.dirname(mapFile) },
    objs: a.objs, frames: frames.filter((f, i, arr) => i === 0 || f[0] !== arr[i - 1][0]), misses: a.misses, stats: errorStats(a.errors),
    sim: { miss: a.misses.filter(m => m.kind === 'miss').length, sliderbreak: a.misses.filter(m => m.kind === 'sliderbreak').length },
  };
}

// mania / Quaver : un miss = note (tête ou queue) jugée 0 ; raison d'après les appuis de la colonne.
export function analyzeMania(M) {
  const win = M.meta.windows, misses = [], errors = [];
  for (const [, r, off] of M.judg) if (r && off !== null) errors.push(off);
  // notes : [t, colonne, fin, appui, relâche, résultat tête, résultat queue]
  for (const [t, col, end, down, up, head, tail] of M.notes) {
    if (head !== 0 && tail !== 0) continue;
    if (head === 0) {
      const near = M.press.filter(p => p[0] === col && p[1] >= t - win[0] - 300 && p[1] <= t + win[0] + 150);
      let reason = 'pas d’appui', off = null;
      if (down != null) { off = Math.round(down - t); reason = off < 0 ? 'trop tôt' : 'trop tard'; }
      else if (near.length) { const p = near.reduce((a, b) => Math.abs(b[1] - t) < Math.abs(a[1] - t) ? b : a); off = Math.round(p[1] - t); reason = off < 0 ? 'appui trop tôt' : 'appui trop tard'; }
      misses.push({ t, col, kind: 'miss', reason, off });
    } else misses.push({ t: end, col, kind: 'miss', reason: up != null && up < end ? 'note longue relâchée trop tôt' : 'queue ratée', off: up != null ? Math.round(up - end) : null });
  }
  misses.sort((a, b) => a.t - b.t);
  return { game: M.meta.game || 'osu', mode: 3, meta: M.meta, notes: M.notes, press: M.press, misses, stats: errorStats(errors), sim: { miss: misses.length, sliderbreak: 0 } };
}

// GET /api/analyze?replay=<id>
export function createAnalyzer({ replayPath, songsFor, dbFile, cacheDir, send, serveFile }) {
  const cache = new Map();
  const get = id => {
    const file = replayPath(id);
    if (!cache.has(file)) { cache.set(file, analyzeReplay(file, { songs: songsFor(file), dbFile: dbFile(), cacheDir }).catch(e => { cache.delete(file); throw e; })); if (cache.size > 6) cache.delete(cache.keys().next().value); }
    return cache.get(file);
  };
  return {
    async handle(req, res, p, url) {
      if (p === '/api/analyze') { send(res, 200, await get(url.searchParams.get('replay'))); return true; }
      if (p === '/api/analyze/bg') { const a = await get(url.searchParams.get('replay')); if (a.meta.bg) serveFile(req, res, path.join(a.meta.dir, a.meta.bg)); else send(res, 404, {}); return true; }
      return false;
    },
  };
}
