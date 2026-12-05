// osu!taiko et osu!catch côté serveur : lit le .osr, retrouve la map (native ou convertie depuis le standard),
// construit les objets du mode et rejoue les jugements. danser ne rend que le standard : le dessin est fait
// par Dancing! (web/rulesets.js), avec le même pipeline d'export que mania (mania-render.mjs).
// ponytail: règles simplifiées (pas de conversion des sliders courts en notes en taiko, pas de décalage
// aléatoire HR en catch) ; les compteurs live peuvent différer un peu du .osr, l'écran de résultats utilise le .osr.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { lzmaDecode } from './lzma.mjs';
import { readOsrFull } from './mania.mjs';
import { sliderPath, pathAt } from './analyzer.mjs';
import { taikoAcc, catchAcc, taikoGrade, catchGrade } from './web/rulesets.js';

// ---------- map ----------
export function parseBeatmap(text) {
  const m = { cs: 5, od: 5, ar: null, hp: 5, sm: 1.4, tickRate: 1, mode: 0, tps: [], objects: [], title: '', artist: '', version: '', creator: '', bg: '', audio: '' };
  let sec = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line || line.startsWith('//')) continue;
    if (line[0] === '[') { sec = line.slice(1, -1); continue; }
    if (sec === 'HitObjects') {
      const p = line.split(','), type = +p[3];
      const o = { x: +p[0], y: +p[1], t: +p[2], hs: +p[4] || 0, nc: !!(type & 4), skip: (type >> 4) & 7, kind: type & 2 ? 's' : type & 8 ? 'sp' : type & 128 ? 'h' : 'c' };
      if (o.kind === 's') { const [k, ...pts] = p[5].split('|'); o.curve = k; o.pts = [[o.x, o.y], ...pts.map(s => s.split(':').map(Number))]; o.slides = +p[6] || 1; o.len = +p[7] || 0; }
      if (o.kind === 'sp') o.end = +p[5];
      if (o.kind === 'h') o.end = parseInt(p[5]) || o.t;
      m.objects.push(o);
    } else if (sec === 'TimingPoints') {
      const p = line.split(','); if (p.length >= 2) m.tps.push({ t: +p[0], bl: +p[1], red: p[6] === undefined ? true : p[6] === '1' });
    } else if (sec === 'Events') {
      const ev = line.match(/^0\s*,\s*0\s*,\s*"([^"]+)"/); if (ev && !m.bg) m.bg = ev[1];
    } else {
      const kv = line.match(/^(\w+)\s*:\s*(.*)$/); if (!kv) continue;
      const [, k, v] = kv;
      if (k === 'CircleSize') m.cs = +v; else if (k === 'OverallDifficulty') m.od = +v; else if (k === 'ApproachRate') m.ar = +v; else if (k === 'HPDrainRate') m.hp = +v;
      else if (k === 'SliderMultiplier') m.sm = +v; else if (k === 'SliderTickRate') m.tickRate = +v || 1; else if (k === 'Mode') m.mode = +v;
      else if (k === 'Title') m.title = v; else if (k === 'Artist') m.artist = v; else if (k === 'Version') m.version = v; else if (k === 'Creator') m.creator = v;
      else if (k === 'AudioFilename') m.audio = v;
    }
  }
  if (m.ar == null) m.ar = m.od;
  m.objects.sort((a, b) => a.t - b.t);
  m.tps.sort((a, b) => a.t - b.t || (b.red ? 1 : 0) - (a.red ? 1 : 0));
  return m;
}
// Durée d'un temps et vitesse des sliders à l'instant t (points rouges = tempo, verts = multiplicateur).
export function timingAt(m, t) {
  let bl = 500, sv = 1, bpm = 0;
  for (const p of m.tps) {
    if (p.t > t + 1) break;
    if (p.red && p.bl > 0) { bl = p.bl; sv = 1; } else if (!p.red && p.bl < 0) sv = Math.min(10, Math.max(0.1, -100 / p.bl));
  }
  const first = m.tps.find(p => p.red && p.bl > 0); if (first && t < first.t) bl = first.bl;
  bpm = Math.round(60000 / bl);
  return { bl, sv, bpm };
}
const sliderDur = (m, o) => { const { bl, sv } = timingAt(m, o.t); return o.len * o.slides / (m.sm * 100 * sv) * bl; };
const range = (d, min, mid, max) => d > 5 ? mid + (max - mid) * (d - 5) / 5 : d < 5 ? mid - (mid - min) * (5 - d) / 5 : mid;
const adjust = (v, mods, hr = 1.4) => mods.includes('HR') ? Math.min(10, v * hr) : mods.includes('EZ') ? v * 0.5 : v;
const rateOf = mods => mods.some(x => x === 'DT' || x === 'NC') ? 1.5 : mods.includes('HT') ? 0.75 : 1;

// ---------- frames : [t, x, y, touches] (touches brutes : 1 M1, 2 M2, 4 K1, 8 K2) ----------
export function rawFrames(data) {
  let t = 0; const out = [];
  for (const s of lzmaDecode(data).toString('latin1').split(',')) {
    const [w, x, y, z] = s.split('|'); if (z === undefined || w === '-12345') continue;
    t += Number(w); out.push([t, +(+x).toFixed(1), +(+y).toFixed(1), Number(z) | 0]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

// ---------- osu!taiko ----------
// Notes : [t, type, gros, fin, résultat, frappé à]   type : 0 don (centre), 1 kat (bord), 2 roulement, 3 swell (fin et coups requis)
export function taikoObjects(m) {
  const out = [];
  for (const o of m.objects) {
    const big = o.hs & 4 ? 1 : 0;
    if (o.kind === 's') out.push({ t: o.t, type: 2, big, end: o.t + sliderDur(m, o), tick: timingAt(m, o.t).bl / (m.tickRate === 3 ? 3 : 4) });
    else if (o.kind === 'sp' || o.kind === 'h') { const dur = Math.max(1, o.end - o.t); out.push({ t: o.t, type: 3, big: 0, end: o.end, need: Math.max(1, Math.floor(dur / 1000 * range(m.od, 3, 5, 7.5) * 1.65)) }); }
    else out.push({ t: o.t, type: o.hs & 10 ? 1 : 0, big });
  }
  return out;
}
export function taikoWindows(od) { return [range(od, 135, 95, 70), range(od, 120, 80, 50), range(od, 50, 35, 20)]; }   // [miss, ok, great]

export function simulateTaiko(notes, frames, od) {
  const [missW, okW, greatW] = taikoWindows(od);
  const presses = [], keys = []; let prev = 0;
  for (const [t, , , z] of frames) {
    const k = z & 15;
    for (const [bit, rim] of [[1, 0], [4, 0], [2, 1], [8, 1]]) if (k & bit && !(prev & bit)) presses.push([t, rim]);
    if (k !== prev) keys.push([t, k]);
    prev = k;
  }
  const judg = [], hits = notes.map((n, i) => i).filter(i => notes[i].type < 2);
  let h = 0, lastBig = null;
  const judge = (i, t, r, off) => { const n = notes[i]; n.res = r; n.at = t; judg.push([r ? t : t, r, off, i]); };
  for (const [t, rim] of presses) {
    while (h < hits.length && notes[hits[h]].t + okW < t) { const n = notes[hits[h]]; judge(hits[h], n.t + okW, 0, null); h++; }
    const roll = notes.find(n => n.type >= 2 && t >= n.t && t <= n.end);
    if (roll) { roll.hits = (roll.hits || 0) + 1; (roll.taps ||= []).push(t); continue; }
    if (lastBig && t - lastBig.at < 30 && rim === lastBig.rim) continue;   // deuxième main sur une grosse note
    if (h >= hits.length) continue;
    const n = notes[hits[h]], off = t - n.t;
    if (Math.abs(off) > missW) continue;
    let r = 0;
    if (off >= -okW && rim === n.type) r = Math.abs(off) <= greatW ? 2 : Math.abs(off) <= okW ? 1 : 0;
    judge(hits[h], t, r, r ? Math.round(off) : null); if (n.big && r) lastBig = { at: t, rim };
    h++;
  }
  for (; h < hits.length; h++) judge(hits[h], notes[hits[h]].t + okW, 0, null);
  judg.sort((a, b) => a[0] - b[0]);
  return { judg, keys, presses };
}

// ---------- osu!catch ----------
// Rand de stable (xorshift), graine 1337 : décalages des gouttelettes et position des bananes.
function legacyRandom(seed) {
  let x = seed >>> 0, y = 842502087, z = 3579807591, w = 273326509;
  const u = () => { const t = (x ^ (x << 11)) >>> 0; x = y; y = z; z = w; w = (w ^ (w >>> 19) ^ t ^ (t >>> 8)) >>> 0; return w; };
  const dbl = () => (u() & 0x7fffffff) / 2147483648;
  return { next: (lo, hi) => lo === undefined ? u() & 0x7fffffff : Math.floor(lo + dbl() * (hi - lo)), dbl };
}
export const catchScale = cs => 1 - 0.7 * (cs - 5) / 5;
export const catchWidth = cs => 106.75 * Math.abs(catchScale(cs)) * 0.8;

// Objets : [t, x, type, couleur, hyper]   type : 0 fruit, 1 goutte, 2 gouttelette, 3 banane
export function catchObjects(m, cs) {
  const out = [], rng = legacyRandom(1337); let col = 0, first = true;
  for (const o of m.objects) {
    if (o.nc || first) { col = (col + 1 + (o.kind === 'sp' ? 0 : o.skip)) % 4; first = false; }
    if (o.kind === 'c' || o.kind === 'h') out.push({ t: o.t, x: o.x, type: 0, col });
    else if (o.kind === 'sp') {
      let sp = o.end - o.t; while (sp > 100) sp /= 2;
      if (sp > 0) for (let t = o.t; t <= o.end; t += sp) { out.push({ t: Math.round(t), x: rng.dbl() * 512, type: 3, col }); rng.next(); rng.next(); rng.next(); }
    } else if (o.kind === 's') {
      const { bl, sv } = timingAt(m, o.t), velocity = m.sm * 100 * sv / bl, spanLen = o.len, spanDur = spanLen / velocity;
      const tickDist = m.sm * 100 * sv / m.tickRate, minEnd = velocity * 10, pts = sliderPath({ kind: o.curve, pts: o.pts, len: o.len });
      const xAt = time => { const p = (time - o.t) / spanDur, sp = Math.min(o.slides - 1, Math.floor(p)), f = p - sp; return Math.max(0, Math.min(512, pathAt(pts, sp % 2 ? 1 - f : f)[0])); };
      const ev = [{ t: o.t, type: 0 }];
      for (let s = 0; s < o.slides; s++) {
        const base = o.t + s * spanDur, ticks = [];
        if (tickDist > 0) for (let d = tickDist; d <= spanLen - minEnd; d += tickDist) ticks.push(d / velocity);
        if (s % 2) ticks.reverse().forEach((v, i, a) => { a[i] = spanDur - v; });
        for (const v of ticks) ev.push({ t: base + v, type: 1 });
        ev.push({ t: base + spanDur, type: 0 });
      }
      let last = null;
      for (const e of ev) {
        if (last) {
          const since = e.t - last.t;
          if (since > 80) { let step = since; while (step > 100) step /= 2; for (let t = step; t < since; t += step) { const x = xAt(last.t + t); out.push({ t: last.t + t, x: Math.max(0, Math.min(512, x + rng.next(-20, 20))), type: 2, col }); } }
        }
        if (e.type === 1) rng.next();
        out.push({ t: e.t, x: xAt(e.t), type: e.type, col });
        last = e;
      }
    }
  }
  out.sort((a, b) => a.t - b.t);
  // hyperdash (CatchBeatmapProcessor de lazer) : objet trop loin pour être rattrapé en courant
  const half = catchWidth(cs) / 2, palp = out.filter(o => o.type < 2);
  let lastDir = 0, lastExcess = half;
  for (let i = 0; i < palp.length - 1; i++) {
    const a = palp[i], b = palp[i + 1], dir = b.x > a.x ? 1 : -1;
    const time = b.t - a.t - 1000 / 60 / 4, dist = Math.abs(b.x - a.x) - (lastDir === dir ? lastExcess : half), toHyper = time - dist;
    if (toHyper < 0) { a.hyper = 1; lastExcess = half; } else lastExcess = Math.max(0, Math.min(half, toHyper));
    lastDir = dir;
  }
  return out;
}

export function simulateCatch(objs, frames, cs) {
  const half = catchWidth(cs) / 2, cursor = [];
  for (const [t, x, , z] of frames) {
    const d = z & 1 ? 1 : 0, l = cursor.at(-1), l2 = cursor.at(-2);
    if (l && l[0] === t) { l[1] = x; l[2] = d; continue; }
    if (l && l2 && l[1] === x && l2[1] === x && l[2] === d && l2[2] === d) { l[0] = t; continue; }   // immobile : on prolonge le dernier point
    cursor.push([t, x, d]);
  }
  const xAt = t => {
    let lo = 0, hi = cursor.length - 1; if (hi < 0) return 256;
    while (lo < hi) { const k = (lo + hi + 1) >> 1; if (cursor[k][0] <= t) lo = k; else hi = k - 1; }
    const a = cursor[lo], b = cursor[lo + 1]; if (!b || t <= a[0]) return a[1];
    return a[1] + (b[1] - a[1]) * (t - a[0]) / Math.max(1, b[0] - a[0]);
  };
  const judg = [];
  objs.forEach((o, i) => {
    const cx = xAt(o.t), off = o.x - cx, ok = Math.abs(off) <= half;
    o.res = ok ? 1 : 0;
    if (o.type === 3) return;   // bananes : bonus, hors précision
    const r = o.type === 0 ? (ok ? 4 : 0) : o.type === 1 ? (ok ? 3 : 0) : ok ? 2 : 1;
    judg.push([o.t, r, Math.round(off), i]);
  });
  return { judg, cursor };
}

// ---------- index md5 -> .osu (toutes les maps, converties comprises) ----------
export async function findAnyMap(md5, songs, cacheFile) {
  let idx = {}; try { idx = JSON.parse(await fsp.readFile(cacheFile, 'utf8')); } catch { }
  for (const [rel, v] of Object.entries(idx)) if (v[2] === md5 && fs.existsSync(path.join(songs, rel))) return path.join(songs, rel);
  let found = null, dirty = false, dirs = [];
  try { dirs = await fsp.readdir(songs, { withFileTypes: true }); } catch { throw Error('Dossier Songs introuvable : ' + songs); }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    let files = []; try { files = await fsp.readdir(path.join(songs, d.name)); } catch { continue; }
    for (const f of files) {
      if (!f.toLowerCase().endsWith('.osu')) continue;
      const rel = path.join(d.name, f), full = path.join(songs, rel);
      let st; try { st = await fsp.stat(full); } catch { continue; }
      const c = idx[rel];
      if (c && c[0] === st.mtimeMs && c[1] === st.size) { if (c[2] === md5) found = full; continue; }
      const hash = createHash('md5').update(await fsp.readFile(full)).digest('hex'); dirty = true;
      idx[rel] = [st.mtimeMs, st.size, hash];
      if (hash === md5) found = full;
    }
  }
  if (dirty) await fsp.writeFile(cacheFile, JSON.stringify(idx)).catch(() => {});
  return found;
}

// Tout ce qu'il faut pour dessiner un replay taiko ou catch (aperçu et export).
export async function rulesetData(osrFile, songs, cacheDir) {
  const osr = readOsrFull(await fsp.readFile(osrFile));
  if (osr.mode !== 1 && osr.mode !== 2) throw Error("Ce replay n'est ni osu!taiko ni osu!catch.");
  const file = await findAnyMap(osr.md5, songs, path.join(cacheDir, 'all-maps.json'));
  if (!file) throw Error('Map introuvable dans Songs : installe la map de ce replay.');
  const map = parseBeatmap(await fsp.readFile(file, 'utf8')), frames = rawFrames(osr.data), mods = osr.mods, c = osr.counts;
  const base = {
    title: map.title, artist: map.artist, version: map.version, creator: map.creator, bpm: timingAt(map, map.objects[0]?.t || 0).bpm, converted: map.mode !== osr.mode,
    player: osr.player, mods, rate: rateOf(mods), score: osr.score, combo: osr.combo, counts: c, md5: osr.md5,
    playedAt: osr.date.toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }), dir: path.dirname(file), bg: map.bg, audio: map.audio,
  };
  if (osr.mode === 1) {
    const od = adjust(map.od, mods), notes = taikoObjects(map), sim = simulateTaiko(notes, frames, od);
    const acc = taikoAcc([c.miss, c.n100, c.n300]);
    const first = notes[0]?.t ?? 0, last = Math.max(first, ...notes.map(n => n.end || n.t));
    return {
      meta: { ...base, mode: 1, ruleset: 'taiko', od, acc, grade: taikoGrade(acc, c.miss), start: first, end: last, windows: taikoWindows(od) },
      notes: notes.map(n => [Math.round(n.t), n.type, n.big, n.end ? Math.round(n.end) : 0, n.res ?? -1, n.at ? Math.round(n.at) : 0, n.need || n.hits || 0, n.type === 2 ? Math.round(n.tick) : 0]),
      judg: sim.judg, keys: sim.keys, taps: notes.filter(n => n.type >= 2).flatMap(n => (n.taps || []).map(t => Math.round(t))),
    };
  }
  const cs = adjust(map.cs, mods, 1.3), ar = adjust(map.ar, mods), objs = catchObjects(map, cs), sim = simulateCatch(objs, frames, cs);
  const acc = catchAcc([c.miss, c.n200, c.n50, c.n100, c.n300]);
  const first = objs[0]?.t ?? 0, last = Math.max(first, ...objs.map(o => o.t));
  return {
    meta: { ...base, mode: 2, ruleset: 'catch', cs, ar, preempt: range(ar, 1800, 1200, 450), width: catchWidth(cs), scale: catchScale(cs), acc, grade: catchGrade(acc), start: first, end: last },
    objs: objs.map(o => [Math.round(o.t), Math.round(o.x * 10) / 10, o.type, o.col, o.hyper ? 1 : 0, o.res]),
    judg: sim.judg, cursor: sim.cursor,
  };
}
