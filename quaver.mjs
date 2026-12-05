// Quaver dans Dancing! : lit les replays .qr et les maps .qua, puis réutilise le moteur mania (mania.mjs, web/mania.js).
// Formats lus d'après Quaver.API (Replays/Replay.cs, Maps/Qua.cs) :
//   .qr  = chaînes C# (longueur 7 bits) : version, md5 de la map, md5, joueur, date, Int64 date (ms depuis 1970), Int32 mode,
//          mods (Int32 en version None/0.0.1, Int64 sinon), score, précision (float), combo, Marv, Perf, Great, Good, Okay, Miss,
//          [mines en ≥ 0.0.3], pauses, [graine aléatoire en ≥ 0.0.1], puis frames LZMA « temps|touches, » (temps absolu, bit i = colonne i).
//   .qua = YAML : AudioFile, BackgroundFile, Mode (Keys4 = 4 colonnes…), HasScratchKey, TimingPoints, HitObjects (StartTime, Lane 1.., EndTime).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { lzmaDecode } from './lzma.mjs';
import { simulate } from './mania.mjs';

// Fenêtres de Quaver (ms, ±) dans l'ordre du moteur : [miss, okay, good, great, perf, marv].
export const QUAVER_WINDOWS = [164, 127, 106, 76, 43, 18];
const SPEEDS = { 1: 0.5, 2: 0.6, 3: 0.7, 4: 0.8, 5: 0.9, 6: 1.1, 7: 1.2, 8: 1.3, 9: 1.4, 10: 1.5, 11: 1.6, 12: 1.7, 13: 1.8, 14: 1.9, 15: 2.0,
  24: 0.55, 25: 0.65, 26: 0.75, 27: 0.85, 28: 0.95, 33: 1.05, 34: 1.15, 35: 1.25, 36: 1.35, 37: 1.45, 38: 1.55, 39: 1.65, 40: 1.75, 41: 1.85, 42: 1.95 };
const MOD_NAMES = { 0: 'NSV', 16: 'Strict', 17: 'Chill', 19: 'Auto', 21: 'NF', 22: 'NLN', 23: 'Random', 29: 'Inverse', 30: 'FLN', 31: 'MR', 44: 'NoMiss', 45: 'NoMines' };
// Mode Quaver -> nombre de colonnes (Keys4 = 1, Keys7 = 2, Keys1 = 3, Keys2… Keys10)
const KEYS = { 1: 4, 2: 7, 3: 1, 4: 2, 5: 3, 6: 5, 7: 6, 8: 8, 9: 9, 10: 10 };
const modeKeys = (mode, scratch) => (KEYS[mode] || 4) + (scratch ? 1 : 0);
const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };

export function quaverMods(bits) {
  const names = [], rateBit = Object.keys(SPEEDS).find(b => bits & (1n << BigInt(b)));
  const rate = rateBit ? SPEEDS[rateBit] : 1;
  for (const [b, n] of Object.entries(MOD_NAMES)) if (bits & (1n << BigInt(b))) names.push(n);
  if (rate !== 1) names.unshift(rate + 'x');
  return { names, rate };
}

export function readQr(buf, { frames = true } = {}) {
  let o = 0;
  const str = () => { let len = 0, sh = 0, x; do { x = buf[o++]; len |= (x & 127) << sh; sh += 7; } while (x & 128); const v = buf.toString('utf8', o, o + len); o += len; return v; };
  const i32 = () => { const v = buf.readInt32LE(o); o += 4; return v; };
  const version = str(); if (version !== 'None' && !/^\d+\.\d+\.\d+$/.test(version)) throw Error('Ce fichier n’est pas un replay Quaver.');
  const mapMd5 = str(); str(); const player = str(); str();
  const time = Number(buf.readBigInt64LE(o)); o += 8;
  const mode = i32();
  let bits;
  if (version === 'None' || version === '0.0.1') { const m = i32(); bits = m === -1 ? 0n : m < 0 ? (1n << 31n) | BigInt(m & 0x7fffffff) : BigInt(m); }
  else { bits = buf.readBigInt64LE(o); o += 8; }
  const score = i32(), acc = buf.readFloatLE(o); o += 4;
  const combo = i32(), marv = i32(), perf = i32(), great = i32(), good = i32(), okay = i32(), miss = i32();
  if (version !== 'None' && cmpVer(version, '0.0.3') >= 0) i32();     // mines touchées
  i32();                                                              // pauses
  if (version !== 'None' && cmpVer(version, '0.0.1') >= 0) i32();     // graine du mod Randomize
  const { names, rate } = quaverMods(bits);
  const out = { game: 'quaver', version, mapMd5, player, date: new Date(time), mode, modBits: bits, mods: names, rate, score, acc, combo,
    counts: { max: marv, n300: perf, n200: great, n100: good, n50: okay, miss } };
  if (frames) {
    out.frames = [];
    for (const s of lzmaDecode(buf.subarray(o)).toString('latin1').split(',')) {
      const [t, k] = s.split('|'); if (k === undefined) continue;
      const tt = parseInt(t, 10), kk = parseInt(k, 10); if (Number.isFinite(tt) && Number.isFinite(kk)) out.frames.push([tt, kk]);
    }
  }
  return out;
}

// YAML de Quaver, juste ce qu'il faut : clés de premier niveau et listes TimingPoints / HitObjects.
export function parseQua(text) {
  const top = {}, lists = { TimingPoints: [], HitObjects: [] };
  let list = null, item = null, lead = -1;
  const val = v => { v = v.trim(); if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'"); if (/^".*"$/.test(v)) return v.slice(1, -1); return v; };
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
    const ind = raw.length - raw.trimStart().length, line = raw.trim();
    if (ind === 0 && !line.startsWith('-')) {
      const m = line.match(/^(\w+):\s*(.*)$/); if (!m) continue;
      list = lists[m[1]] || null; item = null; lead = -1;
      if (!list) top[m[1]] = val(m[2]);
      continue;
    }
    if (!list) continue;
    // un objet commence par « - » à l'indentation de la liste ; ses champs sont 2 espaces plus loin ;
    // tout ce qui est plus indenté (KeySounds…) est ignoré
    let body;
    if (line.startsWith('-') && (lead < 0 || ind === lead)) { lead = ind; item = {}; list.push(item); body = line.slice(1).trim(); }
    else if (item && ind === lead + 2 && !line.startsWith('-')) body = line;
    else continue;
    const m = body.match(/^(\w+):\s*(.*)$/); if (m && m[2] !== '' && m[2] !== '[]') item[m[1]] = val(m[2]);
  }
  const scratch = String(top.HasScratchKey).toLowerCase() === 'true';
  const modeNum = /^\d+$/.test(top.Mode) ? +top.Mode : { Keys4: 1, Keys7: 2, Keys1: 3, Keys2: 4, Keys3: 5, Keys5: 6, Keys6: 7, Keys8: 8, Keys9: 9, Keys10: 10 }[top.Mode] || 1;
  const keys = modeKeys(modeNum, scratch);
  const notes = lists.HitObjects.filter(h => h.Type !== 'Mine' && h.Type !== '1').map(h => {
    const t = +(h.StartTime || 0), lane = +(h.Lane || 1), end = +(h.EndTime || 0);
    return [t, Math.max(0, Math.min(keys - 1, lane - 1)), end > t ? end : 0];
  }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const tp = lists.TimingPoints.find(p => +p.Bpm > 0);
  return { notes, keys, od: 0, bpm: tp ? Math.round(+tp.Bpm) : 0, title: top.Title || '', artist: top.Artist || '', version: top.DifficultyName || '',
    creator: top.Creator || '', audioFilename: top.AudioFile || '', bg: top.BackgroundFile || '', mapId: +top.MapId || -1 };
}

// ---------- dossiers de Quaver ----------
// Quaver est sur Steam : bibliothèque par défaut puis celles de libraryfolders.vdf ; quaver.cfg peut déplacer Songs et les replays.
export function quaverDirs(custom) {
  const roots = [];
  if (custom) roots.push(custom);
  const steams = [process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Steam'), process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Steam')].filter(Boolean);
  for (const s of steams) {
    roots.push(path.join(s, 'steamapps', 'common', 'Quaver'));
    try { for (const m of fs.readFileSync(path.join(s, 'steamapps', 'libraryfolders.vdf'), 'utf8').matchAll(/"path"\s+"([^"]+)"/g)) roots.push(path.join(m[1].replace(/\\\\/g, '\\'), 'steamapps', 'common', 'Quaver')); } catch { }
  }
  const dir = roots.find(d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } });
  if (!dir) return null;
  const cfg = {}; try { for (const m of fs.readFileSync(path.join(dir, 'quaver.cfg'), 'utf8').matchAll(/^\s*(\w+)\s*=\s*(.*?)\s*$/gm)) cfg[m[1]] = m[2]; } catch { }
  const abs = (v, d) => v ? (path.isAbsolute(v) ? v : path.join(dir, v)) : path.join(dir, d);
  const data = abs(cfg.DataDirectory, 'Data');
  return { root: dir, songs: abs(cfg.SongDirectory, 'Songs'), replays: [path.join(data, 'r'), abs(cfg.ReplayDirectory, 'Replays')] };
}

// Index md5 -> .qua (titre, diff) mis en cache, comme pour osu!mania.
export async function quaIndex(songs, cacheFile) {
  let idx = {}; try { idx = JSON.parse(await fsp.readFile(cacheFile, 'utf8')); } catch { }
  let dirty = false, dirs = [];
  try { dirs = await fsp.readdir(songs, { withFileTypes: true }); } catch { return idx; }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    let files = []; try { files = await fsp.readdir(path.join(songs, d.name)); } catch { continue; }
    for (const f of files) {
      if (!f.toLowerCase().endsWith('.qua')) continue;
      const rel = path.join(d.name, f); let st; try { st = await fsp.stat(path.join(songs, rel)); } catch { continue; }
      const c = idx[rel]; if (c && c[0] === st.mtimeMs && c[1] === st.size) continue;
      const buf = await fsp.readFile(path.join(songs, rel)); dirty = true;
      const head = buf.toString('utf8', 0, 4096), get = k => (head.match(new RegExp(`^${k}:\\s*'?(.*?)'?\\s*$`, 'm')) || [])[1] || '';
      idx[rel] = [st.mtimeMs, st.size, createHash('md5').update(buf).digest('hex'), get('Artist'), get('Title'), get('DifficultyName')];
    }
  }
  if (dirty) await fsp.writeFile(cacheFile, JSON.stringify(idx)).catch(() => {});
  return idx;
}
export async function findQua(md5, songs, cacheFile) {
  const idx = await quaIndex(songs, cacheFile);
  for (const [rel, v] of Object.entries(idx)) if (v[2] === md5 && fs.existsSync(path.join(songs, rel))) return { file: path.join(songs, rel), artist: v[3], title: v[4], diff: v[5] };
  return null;
}

export const quaverAcc = c => { const n = c[0] + c[1] + c[2] + c[3] + c[4] + c[5]; return n ? Math.max(0, (-50 * c[0] - 100 * c[1] + 25 * c[2] + 65 * c[3] + 98.25 * c[4] + 100 * c[5]) / n) : 100; };
export const quaverGrade = acc => acc >= 100 ? 'X' : acc >= 99 ? 'SS' : acc >= 95 ? 'S' : acc >= 90 ? 'A' : acc >= 80 ? 'B' : acc >= 70 ? 'C' : 'D';

// Même forme que maniaData (mania.mjs) : le moteur mania dessine et exporte le replay Quaver tel quel.
export async function quaverData(qrFile, songs, cacheDir) {
  const qr = readQr(await fsp.readFile(qrFile));
  const found = await findQua(qr.mapMd5, songs, path.join(cacheDir, 'quaver-maps.json'));
  if (!found) throw Error('Map introuvable dans le dossier Songs de Quaver. Télécharge la map dans Quaver, puis réessaie.');
  const map = parseQua(await fsp.readFile(found.file, 'utf8'));
  const windows = QUAVER_WINDOWS.map(w => w * qr.rate);
  const sim = simulate(map, qr.frames, qr.mods, windows);
  const c = qr.counts, acc = qr.acc || quaverAcc([c.miss, c.n50, c.n100, c.n200, c.n300, c.max]);
  const first = map.notes[0]?.[0] ?? 0, last = Math.max(...map.notes.map(n => n[2] || n[0]), first);
  return {
    meta: { game: 'quaver', title: map.title, artist: map.artist, version: map.version, creator: map.creator, keys: map.keys, od: 0, bpm: map.bpm,
      player: qr.player, mods: qr.mods, rate: qr.rate, score: qr.score, combo: qr.combo, counts: c, acc, grade: quaverGrade(acc), md5: qr.mapMd5,
      playedAt: qr.date.toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }),
      start: first, end: last, windows: sim.windows, dir: path.dirname(found.file), bg: map.bg, audio: map.audioFilename },
    notes: sim.notes, judg: sim.judg, press: sim.press,
  };
}

// Un replay dessiné par Dancing! (osu!mania .osr, Quaver .qr, osu!taiko / osu!catch .osr) -> données du moteur.
export async function replayData(file, songs, cacheDir) {
  if (file.toLowerCase().endsWith('.qr')) return quaverData(file, songs, cacheDir);
  const fd = await fsp.open(file, 'r'), head = Buffer.alloc(1); await fd.read(head, 0, 1, 0); await fd.close();
  if (head[0] === 1 || head[0] === 2) { const { rulesetData } = await import('./rulesets.mjs'); return rulesetData(file, songs, cacheDir); }
  const { maniaData } = await import('./mania.mjs');
  return maniaData(file, songs, cacheDir);
}
