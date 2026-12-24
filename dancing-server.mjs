// Serveur principal de Dancing! (chargé par server.mjs) : interface, réglages, replays et rendus.
// Un rendu osu! standard = danser enregistre la vidéo et exporte le HUD, puis compose.mjs dessine l'overlay par-dessus.
// Plan détaillé du projet : docs/ARCHITECTURE.md.
//
// Sommaire (chercher le titre de section) :
//   settings ............ réglages de l'appli (data/settings.json) et profil danser
//   replays ............. liste des replays (dossier osu!, replays déposés, lazer)
//   osu! API ............ avatar et classements du joueur
//   render job .......... rendu vidéo : danser, puis composition de l'overlay en tranches
//   Show You Osu, VS .... rendus particuliers
//   tosu overlay install  overlay tournoi copié dans tosu (complet et éléments séparés)
//   http ................ routes /api/… et fichiers statiques
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash } from 'node:crypto';
import { createExtras, unzip } from './extras.mjs';
import { createFfmpegResolver } from './ffmpeg-tool.mjs';
import { createIngame, TOURNEY_PARTS, PART_PREFIX } from './ingame.mjs';
import { BOX as HUD_BOX, PART_PAD } from './web/hud.js';
import { demoData } from './web/demo-data.js';
import { BUILTIN, dancingPresets } from './web/presets.js';
import { replayData } from './quaver.mjs';
import { readQr, quaverDirs, quaIndex } from './quaver.mjs';
import { createAnalyzer } from './analyzer.mjs';
import { vsCompare, knockoutSettings, VS_MAX } from './vs.mjs';
import { createShare, registerProtocol } from './share.mjs';
import { createPublisher } from './publish.mjs';
import { createSyo, webEncoder } from './syo.mjs';
import { createOsuAccount } from './osu-account.mjs';
import { detectOsuFolders, stableFrom, lazerFrom } from './osu-detect.mjs';
import { dancingWidget } from './web/dancing-widgets.js';
import { DatabaseSync } from 'node:sqlite';
import { clipArgs, drawClipCard, drawClipBackground, drawClipFrame, drawClipCaption, gameRect, CARD_IN, CARD_OUT } from './clips.mjs';
import os from 'node:os';

const root = path.dirname(fileURLToPath(import.meta.url));
// Modules lourds (moteur de dessin natif, composition, studio) chargés à la première utilisation :
// le démarrage n'attend plus leur lecture sur le disque ni leur analyse par l'antivirus.
const lazy = spec => { let p; return () => (p ||= import(spec)); };
const canvasMod = lazy('@napi-rs/canvas'), composeMod = lazy('./compose.mjs'), studioMod = lazy('./studio.mjs');
const runtime = path.join(root, 'runtime');
const PORT = Number(process.env.PORT || 24070);
const nativeToken = process.env.DANCING_NATIVE_TOKEN;
const token = nativeToken || randomBytes(16).toString('hex');
const dataDir = path.join(root, 'data');
const demo = demoData();
let gamePreview = null;
let nativePreviewSource;
const nativePreviews = new Map();
for (const d of ['data', 'data/replays', 'data/work', 'videos', 'cache']) fs.mkdirSync(path.join(root, d), { recursive: true });
const settingsFile = path.join(dataDir, 'settings.json');
// Une erreur imprévue ne doit pas fermer Dancing! : elle est notée dans data/crash.log et le serveur continue.
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, e => {
  try { fs.mkdirSync(dataDir, { recursive: true }); fs.appendFileSync(path.join(dataDir, 'crash.log'), `${new Date().toISOString()} ${ev}: ${e?.stack || e}\n`); } catch { }
  console.error(ev, e);
});

// ---------- settings ----------
const defaultsApp = {
  paths: { tools: path.join(process.env.USERPROFILE || '', 'Desktop', 'tool osu'), output: path.join(root, 'videos'), quaver: '' },
  // overrides on top of danser's default.json (same structure); these defaults match the reference video
  danser: { Gameplay: { HpBar: { Show: false }, Mods: { Show: false }, AimErrorMeter: { Show: false }, ScoreBoard: { ModsOnly: false } }, Playfield: { Background: { Dim: { Normal: 0.92 } }, SeizureWarning: { Enabled: false } } },
  hud: {},                          // overlay options (see web/hud.js defaults)
  ingamePerf: 'balanced',           // overlay en jeu : light (30 i/s, 75 %), balanced (60 i/s), smooth (120 i/s)
  render: { quickstart: true, overlayFps: 60, finalQuality: 18, keepIntermediate: false, clipStart: 0, clipEnd: 0 },
  game: '',                         // 'osu' ou 'quaver' (vide : édition choisie à l'installation, edition.json)
  preset: 'cpol', tosu: [], board: { exclude: [], custom: [], limit: 50 }, mania: {},
  scenes: { intro: true, introDur: 4.5, outro: true, outroDur: 8, music: true, volume: 0.6 },
  vs: { mode: 'auto', sortBy: 'Score', liveSort: true, hideOnBreaks: false, revive: true, minCursor: 3, maxCursor: 7, hideMods: '' },
};
let app = deepMerge(structuredClone(defaultsApp), readJSON(settingsFile) || {});
let mine = null;   // réglages du joueur, mis de côté pendant un rendu demandé par Show You Osu (voir renderForSite)
// ffmpeg complet (celui de danser s'il sait tout faire, sinon un ffmpeg téléchargé une fois dans data/tools)
const FF = createFfmpegResolver({ candidates: () => [path.join(danserDir(), 'ffmpeg', 'ffmpeg.exe')], installDir: path.join(root, 'data', 'tools') });
const toolsDir = () => fs.existsSync(path.join(runtime, 'danser-hud', 'danser-cli.exe')) ? runtime : app.paths.tools;
const danserDir = () => path.join(toolsDir(), 'danser-hud');
const tosuDir = () => path.join(toolsDir(), 'tosu');
const osuFolders = ['Songs', 'Skins', 'Replays'];
function directoryExists(folder) {
  try { return typeof folder === 'string' && path.isAbsolute(folder) && fs.statSync(folder).isDirectory(); }
  catch { return false; }
}
function detectOsu() {
  const general = readJSON(path.join(danserDir(), 'settings', 'default.json'))?.General || {};
  const roots = [process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
  return Object.fromEntries(osuFolders.map(name => {
    const candidates = [general['Osu' + name + 'Dir'], ...roots.map(root => path.join(root, 'osu!', name))];
    return [name, candidates.find(directoryExists) || ''];
  }));
}
const danserBase = () => {
  const profile = readJSON(path.join(danserDir(), 'settings', 'default.json')) || {};
  if (toolsDir() === runtime && profile.General) {
    for (const folder of ['Songs', 'Skins', 'Replays']) {
      profile.General['Osu' + folder + 'Dir'] ||= path.join(process.env.LOCALAPPDATA || root, 'osu!', folder);
    }
  }
  return profile;
};
// Édition installée : Dancing-Setup.exe (osu!) ou Dancing-Quaver.exe (Quaver) dépose edition.json.
const edition = readJSON(path.join(root, 'edition.json'))?.edition === 'quaver' ? 'quaver' : 'osu';
const game = () => app.game === 'quaver' || app.game === 'osu' ? app.game : edition;
const quaver = () => quaverDirs(app.paths?.quaver);
const isQr = f => String(f).toLowerCase().endsWith('.qr');
const songsFor = file => isQr(file) ? (quaver()?.songs || '') : (osuDir('Songs') || path.join(process.env.LOCALAPPDATA || '', 'osu!', 'Songs'));
const osuDir = name => app.danser?.General?.['Osu' + name + 'Dir'] || danserBase().General?.['Osu' + name + 'Dir'];
function readJSON(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } }
function deepMerge(a, b) { for (const [k, v] of Object.entries(b || {})) { if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) deepMerge(a[k], v); else a[k] = structuredClone(v); } return a; }
async function saveApp(settings = app) {
  const tmp = settingsFile + '.' + randomBytes(8).toString('hex') + '.tmp';
  try {
    await fsp.writeFile(tmp, JSON.stringify(settings, null, 2));
    await fsp.rename(tmp, settingsFile);
  } finally {
    await fsp.rm(tmp, { force: true });
  }
}

// What our overlay replaces: danser must not draw these itself.
function forcedPatch(profile) {
  const hud = app.hud || {};
  return {
    Gameplay: {
      HpBar: { Show: false },                       // the overlay's top tube is the health bar
      ...(app.scenes?.outro ? { ShowResultsScreen: false } : {}),  // our results scene replaces danser's
      Score: { Show: false }, ComboCounter: { Show: false }, PPCounter: { Show: false }, HitCounter: { Show: false },
      HitErrorMeter: { Show: false }, StrainGraph: { Show: false }, KeyOverlay: { Show: false },
      ScoreBoard: { Show: false, HideOthers: hud.showBoard === false, Compact: true },
      Underlay: { Path: '' }, Statistics: [],
    },
    Recording: { Container: 'mp4', OutputDir: path.join(root, 'data', 'work'), ...masterQuality(profile.Recording) },
  };
}
// The danser pass is an intermediate: encode it close to lossless, the final pass applies the chosen quality.
// It is thrown away after the overlay pass, so it is encoded as fast as possible: H.264 (x265 is several times
// slower to encode and to decode) with the fastest preset. Quality stays near lossless (CRF/CQ 12 at most).
const MASTER_ENCODER = { libx265: 'libx264', hevc_nvenc: 'h264_nvenc' };
function masterQuality(rec = {}) {
  const e = MASTER_ENCODER[rec.Encoder] && rec[MASTER_ENCODER[rec.Encoder]] ? MASTER_ENCODER[rec.Encoder] : rec.Encoder, o = {};
  if (e !== rec.Encoder) o.Encoder = e;
  if (rec[e]) {
    const p = { ...rec[e] };
    for (const k of ['CRF', 'CQ', 'Quality']) if (typeof p[k] === 'number') p[k] = Math.min(p[k], 12);
    if ('RateControl' in p && /cbr|vbr|abr/.test(p.RateControl)) p.RateControl = e.includes('nvenc') ? 'cq' : e.includes('qsv') ? 'icq' : 'crf';
    if (typeof p.Preset === 'string') p.Preset = /^libx26[45]$/.test(e) ? 'ultrafast' : /nvenc/.test(e) ? 'p1' : p.Preset;
    o[e] = p;
  }
  return o;
}
const buildProfileBase = () => deepMerge(danserBase(), app.danser);
function buildProfile() {
  const profile = buildProfileBase();
  return deepMerge(profile, forcedPatch(profile));
}

// ---------- replays ----------
function readOsr(buf) {
  let o = 0;
  const b = () => buf[o++], s16 = () => { const v = buf.readUInt16LE(o); o += 2; return v; }, s32 = () => { const v = buf.readInt32LE(o); o += 4; return v; };
  const str = () => { if (b() !== 0x0b) return ''; let len = 0, sh = 0, x; do { x = b(); len |= (x & 127) << sh; sh += 7; } while (x & 128); const v = buf.toString('utf8', o, o + len); o += len; return v; };
  const mode = b(), version = s32(), md5 = str(), player = str(); str();
  const n300 = s16(), n100 = s16(), n50 = s16(), geki = s16(), katu = s16(), miss = s16(), score = s32(), combo = s16(); b(); const mods = s32(); str();
  const ticks = buf.readBigInt64LE(o); const date = new Date(Number((ticks - 621355968000000000n) / 10000n));
  const total = n300 + n100 + n50 + miss;
  const mtotal = total + geki + katu, ctotal = n300 + n100 + n50 + katu + miss, ttotal = n300 + n100 + miss;
  const acc = mode === 3 ? (mtotal ? (300 * (n300 + geki) + 200 * katu + 100 * n100 + 50 * n50) / (3 * mtotal) : 0)
    : mode === 1 ? (ttotal ? (n300 + n100 / 2) / ttotal * 100 : 0) : mode === 2 ? (ctotal ? (n300 + n100 + n50) / ctotal * 100 : 0)
    : total ? (300 * n300 + 100 * n100 + 50 * n50) / (3 * total) : 0;
  // lazer écrit une version « dans 1000 ans » (30000000+) : danser le détecte aussi et simule alors les règles de lazer
  // (notelock, santé, réglages des mods Classic / Difficulty Adjust / vitesse).
  return { mode, md5, player, n300, n100, n50, miss, score, combo, mods: modString(mods), acc, date: date.toISOString(), lazer: version >= 30000000 };
}
const MODS = [[0, 'NF'], [1, 'EZ'], [3, 'HD'], [4, 'HR'], [5, 'SD'], [9, 'NC'], [6, 'DT'], [7, 'RX'], [8, 'HT'], [10, 'FL'], [12, 'SO'], [13, 'AP'], [14, 'PF']];
function modString(m) { const out = []; for (const [bit, n] of MODS) if (m & (1 << bit)) { if (n === 'DT' && out.includes('NC')) continue; if (n === 'SD' && m & (1 << 14)) continue; out.push(n); } return out; }
// stable : « Joueur - Artiste - Titre [Diff] (2026-07-04) Osu.osr » ; lazer : « Joueur playing Artiste - Titre (Mappeur) [Diff] (2026-07-04_23-13).osr »
function titleFromName(name) {
  const lz = name.match(/^.+? playing (.+) \([^()]*\) \[(.+)\] \(\d{4}-\d{2}-\d{2}_\d{2}-\d{2}\)/);
  if (lz) return { song: lz[1], diff: lz[2] };
  const m = name.match(/^(.+?) - (.+) \[(.+)\] \(\d{4}-\d{2}-\d{2}\)/); return m ? { song: m[2], diff: m[3] } : { song: name.replace(/\.osr$/i, ''), diff: '' };
}
// Le replay vise une version de la map qui n'est plus dans Songs (map mise à jour par son mappeur) : danser cherche par md5 et abandonne.
// On retrouve la version installée par « Artiste - Titre [Diff] » (nom du fichier .osr) dans danser.db, la plus récente si plusieurs.
function updatedMapMd5(dbFile, replayName) {
  const { song, diff } = titleFromName(replayName); if (!diff) return null;
  const norm = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const want = norm(song + diff);
  try {
    const db = new DatabaseSync(dbFile, { readOnly: true });
    try { return db.prepare('SELECT artist, title, version, md5, dir, file FROM beatmaps WHERE mode = 0 ORDER BY lastModified DESC').all().find(r => norm(`${r.artist} - ${r.title}${r.version}`) === want) || null; }
    finally { db.close(); }
  } catch { return null; }
}
// Replays exportés par osu! lazer : %APPDATA%\osu\exports, ou le dossier choisi dans lazer (storage.ini, FullPath = …).
function lazerExports() {
  const base = path.join(process.env.APPDATA || '', 'osu');
  try { const m = fs.readFileSync(path.join(base, 'storage.ini'), 'utf8').match(/^\s*FullPath\s*=\s*(.+?)\s*$/m); if (m) return path.join(m[1], 'exports'); } catch { }
  return path.join(base, 'exports');
}
// Replays Quaver (.qr) : Data\r (chaque partie jouée) et Replays (exportés) ; titre retrouvé dans l'index des maps.
async function listQuaver(dirs, seen) {
  const q = quaver(), out = [], files = [];
  for (const dir of dirs) {
    let names = []; try { names = await fsp.readdir(dir); } catch { continue; }
    for (const name of names) if (isQr(name)) { const file = path.join(dir, name); if (seen.has(file)) continue; seen.add(file); try { files.push({ file, name, dir, mtime: (await fsp.stat(file)).mtimeMs }); } catch { } }
  }
  files.sort((a, b) => b.mtime - a.mtime).splice(400);
  const idx = q ? await quaIndex(q.songs, path.join(root, 'cache', 'quaver-maps.json')).catch(() => ({})) : {};
  const byMd5 = new Map(Object.values(idx).map(v => [v[2], v]));
  for (const f of files) {
    try {
      const r = readQr(await fsp.readFile(f.file), { frames: false }), m = byMd5.get(r.mapMd5), c = r.counts;
      out.push({ id: Buffer.from(f.file).toString('base64url'), name: f.name, file: f.file, mtime: f.mtime, uploaded: f.dir.startsWith(root), game: 'quaver', mode: 3,
        song: m ? `${m[3]} - ${m[4]}` : 'Map Quaver inconnue', diff: m ? m[5] : '', md5: r.mapMd5, player: r.player, n300: c.n300 + c.max, n100: c.n200 + c.n100, n50: c.n50, miss: c.miss,
        score: r.score, combo: r.combo, mods: r.mods, acc: r.acc, date: r.date.toISOString(), lazer: false });
    } catch { }
  }
  return out;
}
// Index des en-têtes de replays (chemin -> date, taille, infos) : au démarrage, seuls les replays nouveaux sont lus.
const replayIndexFile = path.join(root, 'cache', 'replays-index.json');
let replayIdx = null;
async function replayIndex() { if (!replayIdx) { try { replayIdx = JSON.parse(await fsp.readFile(replayIndexFile, 'utf8')); } catch { replayIdx = {}; } } return replayIdx; }
function saveReplayIndex(v) { replayIdx = v; fsp.mkdir(path.dirname(replayIndexFile), { recursive: true }).then(() => fsp.writeFile(replayIndexFile, JSON.stringify(v))).catch(() => {}); }
// En-tête seulement : les 64 premiers Ko suffisent presque toujours (la courbe de vie peut être longue : sinon fichier entier)
async function readOsrHead(file) {
  const fd = await fsp.open(file, 'r');
  try { const b = Buffer.alloc(65536), { bytesRead } = await fd.read(b, 0, b.length, 0); try { return readOsr(b.subarray(0, bytesRead)); } catch { return readOsr(await fsp.readFile(file)); } }
  finally { await fd.close(); }
}
async function mapLimit(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); })); }
async function listReplays() {
  const own = path.join(root, 'data', 'replays');
  if (game() === 'quaver') {
    const seen = new Set(), q = quaver();
    return (await listQuaver([own, ...(q?.replays || [])], seen)).sort((a, b) => b.mtime - a.mtime);
  }
  const dirs = [own, osuDir('Replays') || path.join(process.env.LOCALAPPDATA || '', 'osu!', 'Replays'), lazerExports()];
  const seen = new Set(), out = [], todo = [], idx = await replayIndex(), fresh = {};
  for (const dir of dirs) {
    let ents = []; try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (!e.isFile() || !e.name.toLowerCase().endsWith('.osr')) continue;
      const file = path.join(dir, e.name); if (seen.has(file)) continue; seen.add(file);
      todo.push({ file, name: e.name, dir });
    }
  }
  // stat en parallèle ; l'en-tête n'est relu que pour les replays nouveaux ou modifiés (index dans cache/)
  let changed = false;
  await mapLimit(todo, 32, async r => {
    let st; try { st = await fsp.stat(r.file); } catch { return; }
    const k = r.file, c = idx[k];
    let info = c && c.m === st.mtimeMs && c.s === st.size ? c.i : null;
    if (!info) { try { info = await readOsrHead(r.file); } catch { return; } changed = true; }
    fresh[k] = { m: st.mtimeMs, s: st.size, i: info };
    if (info.mode > 3) return;
    out.push({ id: Buffer.from(r.file).toString('base64url'), name: r.name, file: r.file, mtime: st.mtimeMs, uploaded: r.dir.startsWith(root), ...titleFromName(r.name), ...info });
  });
  if (changed || Object.keys(idx).length !== Object.keys(fresh).length) saveReplayIndex(fresh);
  out.push(...await listQuaver([own], seen));
  return out.sort((a, b) => b.mtime - a.mtime);
}
const replayPath = id => { const p = Buffer.from(String(id), 'base64url').toString(); if (!/\.(osr|qr)$/i.test(p) || !fs.existsSync(p)) throw Error('Replay introuvable.'); return p; };

// Dossier du skin osu! choisi (null pour « default » : style intégré)
function skinDir(name) {
  const base = osuDir('Skins'); if (!name || name === 'default' || !base) return null;
  const d = path.resolve(base, name); return d.startsWith(path.resolve(base) + path.sep) && directoryExists(d) ? d : null;
}
function listSkins() { try { return ['default', ...fs.readdirSync(osuDir('Skins'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)]; } catch { return ['default']; } }
// Format vidéo lu dans l'en-tête MP4 (boîte stsd), au début ou à la fin du fichier : sert à savoir si l'appli peut l'afficher.
function sniffCodec(file, size) {
  let fd; try {
    fd = fs.openSync(file, 'r');
    const look = (pos, len) => { const b = Buffer.alloc(Math.min(len, size)); fs.readSync(fd, b, 0, b.length, Math.max(0, pos)); return b.toString('latin1'); };
    const txt = look(0, 1 << 20) + look(size - (4 << 20), 4 << 20);
    return /hvc1|hev1/.test(txt) ? 'hevc' : /av01/.test(txt) ? 'av1' : /avc1/.test(txt) ? 'h264' : '?';
  } catch { return '?'; } finally { if (fd != null) fs.closeSync(fd); }
}
// Copie d'aperçu en H.264 (cache/proxies) pour les vidéos que le moteur de l'appli (WebView2) ne sait pas afficher,
// comme le H.265 sans l'extension Windows. L'original n'est pas touché ; les clips sont toujours coupés dans l'original.
const proxies = new Map();
function proxyPath(src) { const st = fs.statSync(src); return path.join(root, 'cache', 'proxies', createHash('sha1').update(src + st.size + st.mtimeMs).digest('hex').slice(0, 16) + '.mp4'); }
function ensureProxy(src) {
  const out = proxyPath(src); if (fs.existsSync(out)) return Promise.resolve(out); if (proxies.has(out)) return proxies.get(out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tmp = out.replace(/\.mp4$/, '.part.mp4'), nv = /nvenc/.test(app.danser?.Recording?.Encoder || danserBase().Recording?.Encoder || '');
  const enc = nv ? ['-c:v', 'h264_nvenc', '-preset', 'p2', '-cq', '24', '-b:v', '0'] : ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24'];
  const p = FF.resolve().then(bin => new Promise((ok, ko) => execFile(bin, ['-hide_banner', '-y', '-i', src, '-vf', 'fps=60,scale=-2:720', ...enc, '-c:a', 'copy', '-movflags', '+faststart', tmp],
    { windowsHide: true, timeout: 1800000, maxBuffer: 1 << 24 }, e => { proxies.delete(out); if (e) { fs.rmSync(tmp, { force: true }); return ko(Error('Aperçu impossible à préparer.')); } fs.renameSync(tmp, out); ok(out); })));
  proxies.set(out, p); return p;
}
// Clip vertical, rendu dédié : danser rejoue le passage en 1080x1920, avec le fond de la map moins assombri (opacity =
// visibilité du fond, comme baisser le « background dim » d'osu!). Le temps de map vient de la table vt écrite à l'export.
async function renderVertical({ info, vt, start, end, tmp, opacity, onProgress, before = 0, after = 0 }) {
  const near = s => { const i = Math.max(0, Math.min(vt.map.length - 1, Math.round(s / vt.step))); for (let d = 0; d < vt.map.length; d++) for (const j of [i - d, i + d]) if (vt.map[j] != null) return vt.map[j] + (s - j * vt.step) * 1000; return null; };
  const m0 = near(start), m1 = near(end); if (m0 == null || m1 == null || m1 <= m0) throw Error('Passage introuvable dans le replay.');
  const dd = danserDir(), prof = buildProfile(), rec = prof.Recording || {}, mb = rec.MotionBlur || {}, fps0 = rec.FPS || 60, op = Math.max(0.05, Math.min(0.9, opacity));
  prof.Recording = { ...rec, FrameWidth: 1080, FrameHeight: 1920, FPS: 60, Encoder: /nvenc/.test(rec.Encoder || '') ? 'h264_nvenc' : 'libx264', OutputDir: tmp, Container: 'mp4',
    MotionBlur: mb.Enabled ? { ...mb, BlendFrames: Math.max(mb.OversampleMultiplier || 1, Math.round((mb.BlendFrames || 1) * 60 / fps0)) } : mb };
  const bg = prof.Playfield.Background;
  bg.Dim = { ...bg.Dim, Normal: 1 - op, Breaks: Math.min(bg.Dim?.Breaks ?? 0.5, 1 - op) };
  bg.Blur = { ...bg.Blur, Enabled: true, Values: { ...(bg.Blur?.Values || {}), Normal: 0.2, Breaks: 0.2 } };
  // pas de rectangle assombri autour du terrain (Boundaries), pas d'écran de résultats
  prof.Gameplay = { ...prof.Gameplay, ShowResultsScreen: false, Boundaries: { ...(prof.Gameplay?.Boundaries || {}), Enabled: false } };
  // danser démarre par un fondu au noir : on rend 1,2 s plus tôt, coupées ensuite (lead) ; plus les secondes qui passent
  // sous les cartes d'intro (before) et de fin (after), pour que l'image et la musique continuent derrière elles
  const lead = Math.min(1.2 + before, m0 / 1000);
  fs.writeFileSync(path.join(dd, 'settings', 'replay-hud-tiktok.json'), JSON.stringify(prof, null, 2));
  const out = 'tiktok-' + Date.now(), args = ['-settings=replay-hud-tiktok', `-replay=${info.replay}`, '-record', '-noupdatecheck', '-quickstart', `-start=${(m0 / 1000 - lead).toFixed(3)}`, `-end=${(m1 / 1000 + after).toFixed(3)}`, `-out=${out}`];
  let log = '';
  await new Promise((ok, ko) => {
    const pr = spawn(path.join(dd, 'danser-cli.exe'), args, { cwd: dd, windowsHide: true });
    const onData = d => { const s = String(d); log = (log + s).slice(-3000); const m = s.match(/Progress: (\d+)%/g); if (m) onProgress(+m.at(-1).replace(/\D/g, '') / 100); };
    pr.stdout.on('data', onData); pr.stderr.on('data', onData);
    pr.on('close', code => code ? ko(Error('danser : ' + (log.match(/Beatmap not found/) ? 'map introuvable pour ce replay' : 'rendu vertical impossible'))) : ok());
  });
  const f = path.join(tmp, out + '.mp4'); if (!fs.existsSync(f)) throw Error('danser n’a pas produit le rendu vertical.'); return { file: f, lead };
}
async function listVideos() {
  const dir = app.paths.output; let names = []; try { names = await fsp.readdir(dir); } catch { }
  const out = [];
  for (const n of names.filter(n => /\.(mp4|mkv|mov)$/i.test(n))) { const st = await fsp.stat(path.join(dir, n)); out.push({ name: n, size: st.size, mtime: st.mtimeMs, codec: sniffCodec(path.join(dir, n), st.size) }); }
  return out.sort((a, b) => b.mtime - a.mtime);
}

// ---------- osu! API (player avatar / ranks) using danser's own credentials ----------
let apiToken = null, clipJob = null;
// Sans clé configurée, on remplit credentials.json avec l'application osu! livrée avec Dancing! (assets/osu-client.json) :
// danser affiche alors le classement global de la map. Une clé entrée par l'utilisateur n'est jamais remplacée.
function ensureOsuClient() {
  const file = path.join(danserDir(), 'settings', 'credentials.json'), def = readJSON(path.join(root, 'assets', 'osu-client.json'));
  const c = readJSON(file) || {};
  if ((c.ClientId && c.ClientSecret) || !def?.ClientId || !fs.existsSync(path.dirname(file))) return;
  fs.writeFileSync(file, JSON.stringify({ CallbackPort: 8294, ...c, ClientId: def.ClientId, ClientSecret: def.ClientSecret, AuthType: 'ClientCredentials', AccessToken: '', RefreshToken: '' }, null, 2));
}
try { ensureOsuClient(); } catch { }
async function osuToken() {
  if (apiToken && apiToken.exp > Date.now()) return apiToken.v;
  const c = readJSON(path.join(danserDir(), 'settings', 'credentials.json'));
  if (!c?.ClientId || !c?.ClientSecret) return null;
  const r = await fetch('https://osu.ppy.sh/oauth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_id: Number(c.ClientId), client_secret: c.ClientSecret, grant_type: 'client_credentials', scope: 'public' }), signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null; const j = await r.json(); apiToken = { v: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 }; return apiToken.v;
}
// Classements des serveurs privés, API publiques sans clé. Akatsuki : relax=1 (RX) / 2 (AP) / 0 selon les mods du replay.
const PRIVATE_UA = { 'user-agent': 'Dancing! (osu! replay renderer; github.com/Underspace1/Dancing)' };
async function privateBoard(source, beatmapId, mods = []) {
  if (!beatmapId) throw Error('map sans identifiant');
  const get = async url => { const r = await fetch(url, { headers: PRIVATE_UA, signal: AbortSignal.timeout(10000) }); if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); };
  const bits = m => modString(m);
  if (source === 'akatsuki') {
    const relax = mods.includes('RX') ? 1 : mods.includes('AP') ? 2 : 0;
    const j = await get(`https://akatsuki.gg/api/v1/scores?b=${beatmapId}&relax=${relax}&l=50`);
    return (j.scores || []).map(s => ({ name: s.user?.username || '?', id: s.user?.id || 0, avatar: s.user?.id ? `https://a.akatsuki.gg/${s.user.id}` : '', country: s.user?.country || '',
      score: s.score, combo: s.max_combo, acc: s.accuracy, pp: s.pp || null, rank: s.rank, misses: s.count_miss, mods: bits(s.mods) }));
  }
  if (source === 'gatari') {
    const j = await get(`https://api.gatari.pw/beatmap/${beatmapId}/scores?mode=0&sort=pp&l=50`);
    return (j.data || []).map(s => ({ name: s.username || '?', id: s.userid || 0, avatar: s.userid ? `https://a.gatari.pw/${s.userid}` : '', country: s.country || '',
      score: s.score, combo: s.max_combo, acc: s.accuracy, pp: s.pp || null, rank: s.rank, misses: s.count_miss, mods: bits(s.mods) }));
  }
  throw Error('serveur inconnu');
}
async function lookupUser(name) {
  try {
    const t = await osuToken(); if (!t) return null;
    const r = await fetch(`https://osu.ppy.sh/api/v2/users/${encodeURIComponent('@' + name)}/osu`, { headers: { authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null; const u = await r.json();
    return { avatar: u.avatar_url, country: u.country_code, globalRank: u.statistics?.global_rank, countryRank: u.statistics?.country_rank };
  } catch { return null; }
}

// ---------- infos des vidéos rendues (titre et description proposés à la publication) ----------
const metaFile = path.join(dataDir, 'videos-meta.json');
function recordMeta(name, meta) {
  try { const all = readJSON(metaFile) || {}; all[name] = { ...meta, at: Date.now() }; const keys = Object.keys(all); for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete all[k]; fs.writeFileSync(metaFile, JSON.stringify(all)); } catch { }
}
const patchMeta = (name, extra) => { try { const all = readJSON(metaFile) || {}; if (!all[name]) return; Object.assign(all[name], extra); fs.writeFileSync(metaFile, JSON.stringify(all)); } catch { } };
const metaFor = name => { const all = readJSON(metaFile) || {}; return all[name] || all[String(name).replace(/ \(TikTok[^)]*\)/, '')] || {}; };

// ---------- render job ----------
let job = null;
const kill = p => { if (p && p.exitCode == null) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], () => {}); };
// Message d'erreur utile quand un processus s'arrête : dernière ligne d'erreur, et la cause probable des codes Windows connus.
function crashText(cmd, code, tail) {
  const u = code >>> 0, why = u === 0xC0000005 ? 'plantage mémoire (accès invalide)' : u === 0xC0000409 || u === 0xC00000FD ? 'plantage interne' : u === 0xE0434352 ? 'erreur .NET' : code === 134 ? 'mémoire insuffisante' : '';
  const last = tail.map(l => { try { const o = JSON.parse(l); return o.error || o.warn || ''; } catch { return l; } }).filter(Boolean).at(-1) || '';
  return `${path.basename(cmd)} s'est arrêté (code ${code}${why ? ', ' + why : ''}).${last ? ' ' + last.slice(0, 300) : ''} Ferme les autres logiciels gourmands ou baisse la résolution / les FPS, puis relance.`;
}
function runProc(cmd, args, opts, onLine) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, ...opts }); job.proc = p;
    let buf = '', tail = [];
    const feed = d => { buf += d; let i; while ((i = buf.search(/\r?\n|\r/)) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) { tail.push(line); if (tail.length > 8) tail.shift(); onLine(line); } } };
    p.stdout.on('data', feed); p.stderr.on('data', feed);
    p.on('error', reject); p.on('close', code => { if (buf.trim()) onLine(buf); job.proc = null; code === 0 ? resolve() : reject(Error(job.cancelled ? 'Rendu annulé.' : crashText(cmd, code, tail))); });
  });
}
const logLine = l => {
  l = l.replace(/\x1b\[[0-9;]*m/g, '');
  if (/^\s*frame=/.test(l)) { if (/^\s*frame=/.test(job.log.at(-1) || '')) job.log.pop(); }  // keep only the latest ffmpeg status line
  job.log.push(l); if (job.log.length > 400) job.log.splice(0, job.log.length - 400); };

const maniaCache = new Map();
function maniaFor(id) {
  const file = replayPath(id);
  if (!maniaCache.has(file)) maniaCache.set(file, replayData(file, songsFor(file), path.join(root, 'cache')).catch(e => { maniaCache.delete(file); throw e; }));
  return maniaCache.get(file);
}

// osu!mania : danser ne gère que le standard, Dancing! dessine le jeu lui-même (mania-render.mjs).
async function startManiaRender(file, info, mode) {
  const profile = buildProfile(), rec = profile.Recording, r = app.render, M = await maniaFor(Buffer.from(file).toString('base64url'));
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19), work = path.join(root, 'data', 'work');
  const base = `${info.player} - ${M.meta.title}`.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 90);
  const outName = `${base}${mode === 'preview' ? ' (aperçu)' : ''} - ${stamp}.mp4`, out = path.join(app.paths.output, outName);
  const mid = M.meta.start + Math.max(0, (r.clipStart || 20) * 1000);
  const clip = mode === 'preview' ? { start: mid, end: mid + 12000 * M.meta.rate } : { start: r.clipStart > 0 ? r.clipStart * 1000 : 0, end: r.clipEnd > 0 ? r.clipEnd * 1000 : 0 };
  const vol = (profile.Audio?.GeneralVolume ?? 1) * (profile.Audio?.MusicVolume ?? 1) * 1.6;
  recordMeta(outName, { player: info.player, song: `${M.meta.artist} - ${M.meta.title}`, diff: M.meta.version, mods: M.meta.mods, acc: M.meta.acc, miss: M.meta.counts?.miss, combo: M.meta.combo, mode: M.meta.mode || 3, replay: file, game: M.meta.game || 'osu' });
  job = { running: true, stage: 'overlay', progress: 0, eta: null, log: [`> rendu ${({ 1: 'osu!taiko', 2: 'osu!catch' })[M.meta.mode] || 'osu!mania'} (moteur Dancing!)`], replay: path.basename(file), mode, started: Date.now(), out: outName };
  const jobFile = path.join(work, `rh-${stamp}.mania.json`);
  await fsp.writeFile(jobFile, JSON.stringify({
    replay: file, songs: songsFor(file), cache: path.join(root, 'cache'), out, skinDir: isQr(file) ? null : skinDir(profile.Skin?.CurrentSkin),
    ffmpeg: await FF.resolve(logLine), size: [rec.FrameWidth || 1920, rec.FrameHeight || 1080], fps: Math.min(rec.FPS || 60, 120),
    encoder: app.danser?.Recording?.Encoder || danserBase().Recording?.Encoder || 'libx264', crf: r.finalQuality, mania: app.mania || {}, ruleset: app.ruleset || {}, clip, volume: Math.min(1.5, vol),
    scenes: mode === 'preview' ? {} : { intro: app.scenes.intro ? Math.min(4, app.scenes.introDur) : 0, outro: app.scenes.outro ? app.scenes.outroDur : 0 },
    tosu: (app.tosu || []).map(w => ({ ...w, glass: w.glass ?? extras.metadata(w.folder).glass, glassBlur: w.glassBlur || extras.metadata(w.folder).glassBlur })), stageUrl: `http://127.0.0.1:${PORT}/stage.html`,
  }));
  (async () => {
    const t0 = Date.now();
    try {
      await runProc(process.execPath, [path.join(root, 'mania-render.mjs'), jobFile], { cwd: root }, l => {
        let o; try { o = JSON.parse(l); } catch { return logLine(l); }
        if (o.progress != null) { job.progress = o.progress; const s = (Date.now() - t0) / 1000 / Math.max(o.progress, 1e-3) * (1 - o.progress); job.eta = `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`; }
        if (o.error) logLine('Erreur : ' + o.error);
        if (o.warn) logLine(o.warn);
        if (o.info) logLine(o.info);
        if (o.done) logLine(`Vidéo terminée en ${o.seconds?.toFixed?.(0)} s`);
      });
      Object.assign(job, { running: false, stage: 'done', progress: 1, eta: null, finished: Date.now() });
    } catch (e) {
      logLine('Erreur : ' + e.message);
      Object.assign(job, { running: false, stage: job.cancelled ? 'cancelled' : 'error', error: e.message });
    } finally { if (!r.keepIntermediate) fsp.rm(jobFile, { force: true }); }
  })();
}

async function startRender({ replay, mode, site }) {
  if (job?.running || (mine && !site)) throw Error('Un rendu est déjà en cours.');
  try { ensureOsuClient(); } catch { }
  const file = replayPath(replay);
  if (isQr(file)) { const q = readQr(await fsp.readFile(file), { frames: false }); return startManiaRender(file, { player: q.player }, mode); }
  const info = readOsr(await fsp.readFile(file));
  if (info.mode >= 1 && info.mode <= 3) return startManiaRender(file, info, mode);
  const dd = danserDir(), cli = path.join(dd, 'danser-cli.exe');
  if (!fs.existsSync(cli)) throw Error(`danser introuvable : ${cli}`);
  const profile = buildProfile();
  await fsp.writeFile(path.join(dd, 'settings', 'replay-hud-v2.json'), JSON.stringify(profile, null, 2));
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const base = `${info.player} - ${titleFromName(path.basename(file)).song}`.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 90);
  const work = path.join(root, 'data', 'work'), name = `rh-${stamp}`;
  const exportFile = path.join(work, name + '.json'), master = path.join(work, name + '.mp4'), audioFile = path.join(work, name + '.wav'), pcmFile = path.join(work, name + '.pcm');
  const outName = `${base}${mode === 'preview' ? ' (aperçu)' : ''} - ${stamp}.mp4`, out = path.join(app.paths.output, outName);
  const tn = titleFromName(path.basename(file));
  recordMeta(outName, { player: info.player, song: tn.song, diff: tn.diff, mods: info.mods, acc: info.acc, miss: info.miss, combo: info.combo, score: info.score, mode: 0, replay: file });
  job = { running: true, stage: 'danser', progress: 0, eta: null, log: [], replay: path.basename(file), mode, started: Date.now(), out: outName, exportFile };
  (async () => {
    try {
      const args = ['-settings=replay-hud-v2', `-replay=${file}`, '-record', '-noupdatecheck', `-out=${name}`];
      if (app.render.quickstart) args.push('-quickstart');
      const r = app.render;
      if (mode === 'preview') { const mid = Math.max(0, r.clipStart || 20); args.push(`-start=${mid}`, `-end=${mid + 12}`); }
      else { if (r.clipStart > 0) args.push(`-start=${r.clipStart}`); if (r.clipEnd > 0) args.push(`-end=${r.clipEnd}`); }
      logLine('> danser ' + args.join(' '));
      // Avant un premier rendu (ou après l'ajout de beaucoup de maps), danser indexe Songs dans danser.db sans afficher
      // de pourcentage : on compte les maps déjà en base pour montrer l'avancement au lieu d'un 0 % figé.
      const dbFile = path.join(dd, 'danser.db');
      const dbCount = () => { try { const db = new DatabaseSync(dbFile, { readOnly: true }); try { return db.prepare('SELECT COUNT(*) AS n FROM beatmaps').get().n; } finally { db.close(); } } catch { return null; } };
      let mapsTimer = null, notFound = false;
      const stopMaps = () => { clearInterval(mapsTimer); mapsTimer = null; if (job.maps) { job.maps = null; job.progress = 0; } };
      const runDanser = async args => { try {
        await runProc(cli, args, { cwd: dd, env: { ...process.env, DANSER_HUD_EXPORT: exportFile, DANSER_HUD_AUDIO: audioFile, DANSER_HUD_PCM: pcmFile } }, l => {
          logLine(l);
          if (/Beatmap not found/.test(l)) notFound = true;
          const imp = l.match(/DatabaseManager: Starting import of (\d+) maps/);
          if (imp) {
            const base = dbCount() ?? 0, total = +imp[1];
            job.maps = { done: 0, total };
            mapsTimer = setInterval(() => { const n = dbCount(); if (n != null && job.maps) job.maps.done = Math.max(0, Math.min(total, n - base)); }, 1000);
          }
          if (/DatabaseManager: (Imported \d+|No new\/updated|Loaded \d+ total)/.test(l)) stopMaps();
          const m = l.match(/Progress: (\d+)%.*?ETA: ([\w:]+)/); if (m) { stopMaps(); job.progress = +m[1] / 100; job.eta = m[2]; }
        });
      } finally { stopMaps(); } };
      await runDanser(args);
      if (notFound) {
        const hit = updatedMapMd5(dbFile, path.basename(file));
        if (!hit) throw Error("La map de ce replay n'est pas dans ton dossier Songs. Télécharge-la depuis osu!, puis relance le rendu.");
        logLine(`La map a été mise à jour depuis ce replay : rendu avec la version installée (${hit.file}). Si le mappeur a déplacé des notes, le curseur peut être décalé.`);
        // Copie du replay qui pointe vers la version installée (le md5 a toujours 32 caractères, on le remplace en place)
        const buf = await fsp.readFile(file), at = buf.indexOf(info.md5, 0, 'latin1');
        if (at < 0) throw Error('Replay illisible.');
        buf.write(hit.md5, at, 'latin1');
        const patched = path.join(work, name + '.osr'); await fsp.mkdir(work, { recursive: true }); await fsp.writeFile(patched, buf);
        notFound = false;
        try { await runDanser(args.map(a => a.startsWith('-replay=') ? `-replay=${patched}` : a)); } finally { fsp.rm(patched, { force: true }); }
        if (notFound) throw Error("danser ne trouve toujours pas la map de ce replay (voir le journal).");
      }
      if (!fs.existsSync(exportFile) || !fs.existsSync(master)) throw Error("danser n'a pas produit la vidéo ou l'export HUD (voir le journal).");
      const source = app.board?.source || 'osu';
      if (source !== 'osu') {
        const d = readJSON(exportFile);
        try {
          const board = await privateBoard(source, d.meta.beatmapId, info.mods);
          d.board = board; await fsp.writeFile(exportFile, JSON.stringify(d));
          logLine(`Classement ${source === 'akatsuki' ? 'Akatsuki' : 'Gatari'} : ${board.length} scores.`);
        } catch (e) { logLine(`Classement ${source} indisponible (${e.message}) : classement osu! gardé.`); }
      }
      job.stage = 'overlay'; job.progress = 0; job.eta = null;
      const user = await lookupUser(info.player) || {};
      const rec = profile.Recording, hud = { ...app.hud, outroStyle: app.scenes?.outroStyle };
      hud.avatarPath = hud.avatarPath || user.avatar; hud.country = hud.country || user.country;
      hud.countryRank = hud.countryRank || (user.countryRank ? String(user.countryRank) : ''); hud.globalRank = hud.globalRank || (user.globalRank ? String(user.globalRank) : '');
      const finalEnc = app.danser?.Recording?.Encoder || danserBase().Recording?.Encoder || 'libx264';
      const jobFile = path.join(work, name + '.job.json');
      await fsp.writeFile(jobFile, JSON.stringify({
        export: exportFile, replay: file, video: master, out, audio: audioFile, pcm: pcmFile, ffmpeg: await FF.resolve(logLine), cache: path.join(root, 'cache'), hud,
        size: [rec.FrameWidth, rec.FrameHeight], fps: rec.FPS, overlayFps: Math.min(rec.FPS, r.overlayFps || 60),
        oversample: rec.MotionBlur?.Enabled ? rec.MotionBlur.OversampleMultiplier : 1, encoder: finalEnc, crf: r.finalQuality,
        tosu: (app.tosu || []).map(w => ({ ...w, glass: w.glass ?? extras.metadata(w.folder).glass, glassBlur: w.glassBlur || extras.metadata(w.folder).glassBlur })), stageUrl: `http://127.0.0.1:${PORT}/stage.html`, board: app.board, playedIso: info.date, playedAt: new Date(info.date).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
        introSettings: { dim: profile.Playfield?.Background?.Dim?.Normal, music: profile.Audio?.MusicVolume, effects: profile.Audio?.SampleVolume, storyboard: profile.Playfield?.Background?.LoadStoryboards, video: profile.Playfield?.Background?.LoadVideos },
        scenes: mode === 'preview' ? {} : { intro: app.scenes.intro ? app.scenes.introDur : 0, outro: app.scenes.outro ? app.scenes.outroDur : 0, music: app.scenes.music, volume: app.scenes.volume },
      }));
      const t0 = Date.now();
      await runProc(process.execPath, [path.join(root, 'compose.mjs'), jobFile], { cwd: root }, l => {
        let o; try { o = JSON.parse(l); } catch { return logLine(l); }
        if (o.progress != null) { job.progress = o.progress; const s = (Date.now() - t0) / 1000 / Math.max(o.progress, 1e-3) * (1 - o.progress); job.eta = `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`; }
        if (o.error) logLine('Erreur : ' + o.error);
        if (o.warn) logLine(o.warn);
        if (o.info) logLine(o.info);
        if (o.done) logLine(`Overlay composé en ${o.seconds?.toFixed?.(0)} s`);
      });
      if (nativeToken) {
        try {
          const data = readJSON(exportFile);
          const { captureGameFrames } = await composeMod();
          const frames = await captureGameFrames(master, await FF.resolve(logLine), data?.frames || [], rec.FPS, rec.MotionBlur?.Enabled ? rec.MotionBlur.OversampleMultiplier : 1);
          gamePreview = { exportFile, frames };
          job.hasGamePreview = frames.length > 0;
        } catch (error) { logLine('Aperçu du jeu : ' + error.message); }
      }
      if (!r.keepIntermediate) for (const f of [master, jobFile, audioFile, pcmFile]) fsp.rm(f, { force: true });
      Object.assign(job, { running: false, stage: 'done', progress: 1, eta: null, finished: Date.now() });
    } catch (e) {
      logLine('Erreur : ' + e.message);
      Object.assign(job, { running: false, stage: job.cancelled ? 'cancelled' : 'error', error: e.message });
    }
  })();
}

// ---------- rendu demandé par Show You Osu (syo.mjs) ----------
// Mêmes réglages que d'habitude (skin, curseur, fond, scènes), mais en 720p, H.264, replay entier et avec l'overlay choisi sur le site.
// Les réglages du joueur sont remis à la fin et jamais enregistrés avec ces valeurs.
const SITE_KEEP = ['countryRank', 'globalRank', 'country', 'avatarPath', 'showFlag'];
async function renderForSite(file, info, onTick) {
  if (job?.running || mine) throw Error('Un rendu est déjà en cours.');
  const o = structuredClone(app), rec = buildProfileBase().Recording || {}, enc = webEncoder(rec.Encoder);
  o.danser.Recording = { ...o.danser.Recording, FrameWidth: info.width, FrameHeight: info.height, FPS: Math.min(rec.FPS || 60, 60), Encoder: rec[enc] ? enc : 'libx264' };
  Object.assign(o.render, { clipStart: 0, clipEnd: 0, finalQuality: Math.max(27, o.render.finalQuality || 0) });
  if (info.overlay !== 'perso') {
    const p = BUILTIN.find(x => x.id === info.overlay); if (!p) throw Error('Overlay inconnu : mets Dancing! à jour.');
    const keep = Object.fromEntries(SITE_KEEP.filter(k => o.hud[k] !== undefined).map(k => [k, o.hud[k]]));
    o.preset = p.id; o.hud = { ...structuredClone(p.hud || {}), ...keep }; o.tosu = structuredClone(p.tosu || []);
  }
  mine = app; app = o;
  try {
    await startRender({ replay: Buffer.from(file).toString('base64url'), mode: 'full', site: true });
    while (job.running) { await onTick(job); await new Promise(r => setTimeout(r, 500)); }
    return job;
  } finally { app = mine; mine = null; }
}

// ---------- mode VS (knockout danser) ----------
function vsFiles(ids) {
  const files = [...new Set((Array.isArray(ids) ? ids : []).map(replayPath))];
  if (files.length < 2) throw Error('Choisis au moins 2 replays pour un VS.');
  if (files.length > VS_MAX) throw Error(`${VS_MAX} replays au maximum dans un VS.`);
  if (files.some(isQr)) throw Error('Le mode VS est réservé aux replays osu!standard.');
  return files;
}
async function startVsRender({ replays, mode }) {
  if (job?.running || mine) throw Error('Un rendu est déjà en cours.');
  const files = vsFiles(replays), infos = await Promise.all(files.map(async f => readOsr(await fsp.readFile(f))));
  if (infos.some(i => i.mode !== 0)) throw Error('Le mode VS est réservé à osu!standard.');
  if (new Set(infos.map(i => i.md5)).size > 1) throw Error('Ces replays ne sont pas sur la même version de la map.');
  const dd = danserDir(), cli = path.join(dd, 'danser-cli.exe');
  if (!fs.existsSync(cli)) throw Error(`danser introuvable : ${cli}`);
  // profil de l'utilisateur (skin, curseur, fond, qualité) + knockout ; l'overlay knockout de danser remplace le HUD Dancing!
  const profile = deepMerge(buildProfileBase(), { Knockout: knockoutSettings(app.vs, files.length), Recording: { Container: 'mp4', OutputDir: path.join(root, 'data', 'work') } });
  await fsp.writeFile(path.join(dd, 'settings', 'vs-dancing.json'), JSON.stringify(profile, null, 2));
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19), name = `vs-${stamp}`;
  const names = infos.map(i => i.player), song = titleFromName(path.basename(files[0])).song;
  const outName = `VS ${names.slice(0, 4).join(' vs ')}${names.length > 4 ? ` +${names.length - 4}` : ''} - ${song}`.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 110) + `${mode === 'preview' ? ' (aperçu)' : ''} - ${stamp}.mp4`;
  const master = path.join(root, 'data', 'work', name + '.mp4'), out = path.join(app.paths.output, outName);
  const tn = titleFromName(path.basename(files[0]));
  recordMeta(outName, { kind: 'vs', players: names, song: tn.song, diff: tn.diff, mode: 0 });
  job = { running: true, stage: 'danser', progress: 0, eta: null, log: [`> VS : ${names.join(' vs ')}`], replay: path.basename(files[0]), mode, started: Date.now(), out: outName, vs: true };
  (async () => {
    try {
      const args = ['-settings=vs-dancing', `-md5=${infos[0].md5}`, `-knockout2=${JSON.stringify(files)}`, '-record', '-noupdatecheck', `-out=${name}`];
      if (app.render.quickstart) args.push('-quickstart');
      const r = app.render;
      if (mode === 'preview') { const mid = Math.max(0, r.clipStart || 20); args.push(`-start=${mid}`, `-end=${mid + 12}`); }
      else { if (r.clipStart > 0) args.push(`-start=${r.clipStart}`); if (r.clipEnd > 0) args.push(`-end=${r.clipEnd}`); }
      logLine('> danser ' + args.join(' '));
      let notFound = false;
      await runProc(cli, args, { cwd: dd }, l => {
        logLine(l);
        if (/Beatmap not found/.test(l)) notFound = true;
        const m = l.match(/Progress: (\d+)%.*?ETA: ([\w:]+)/); if (m) { job.progress = +m[1] / 100; job.eta = m[2]; }
      });
      if (notFound) throw Error("La map de ces replays n'est pas dans ton dossier Songs (ou elle a été mise à jour). Installe la version jouée, puis relance.");
      if (!fs.existsSync(master)) throw Error("danser n'a pas produit la vidéo du VS (voir le journal).");
      await fsp.mkdir(app.paths.output, { recursive: true });
      try { await fsp.rename(master, out); } catch { await fsp.copyFile(master, out); await fsp.rm(master, { force: true }); }
      logLine(`VS terminé : ${outName}`);
      Object.assign(job, { running: false, stage: 'done', progress: 1, eta: null, finished: Date.now() });
    } catch (e) {
      logLine('Erreur : ' + e.message);
      Object.assign(job, { running: false, stage: job.cancelled ? 'cancelled' : 'error', error: e.message });
    }
  })();
}

// ---------- tosu overlay install ----------
// tosu fourni avec Dancing! : démarré à la demande, arrêté avec l'application.
let tosuProc = null;
function startTosu() {
  if (tosuProc && tosuProc.exitCode === null) return;
  const exe = path.join(tosuDir(), 'tosu.exe');
  if (!fs.existsSync(exe)) return;
  tosuProc = spawn(exe, [], { cwd: tosuDir(), windowsHide: true, stdio: 'ignore' });
  tosuProc.on('error', () => { tosuProc = null; });
}
const tosuRunning = () => !!tosuProc && tosuProc.exitCode === null;
// Arrête le tosu lancé par Dancing! (arbre de processus compris) et attend sa fin.
function stopTosu() {
  if (!tosuRunning()) return Promise.resolve();
  const p = tosuProc;
  return new Promise(resolve => { p.once('exit', () => { tosuProc = null; resolve(); }); kill(p); setTimeout(() => { tosuProc = null; resolve(); }, 4000); });
}
for (const sig of ['exit', 'SIGINT', 'SIGTERM']) process.on(sig, () => { try { tosuProc?.kill(); } catch {} if (sig !== 'exit') process.exit(0); });
export const OVERLAY_FILES = ['hud.js', 'hud-styles.js', 'tosu.js'];
// réglages de l'overlay tournoi en jeu : style de l'onglet Style + performance choisie dans « Overlay en jeu »
const overlayConfig = () => ({ ...app.hud, ingamePerf: ['light', 'balanced', 'smooth'].includes(app.ingamePerf) ? app.ingamePerf : 'balanced' });
function installTosu() {
  const dest = path.join(tosuDir(), 'static', 'Replay HUD 2');
  fs.mkdirSync(path.join(dest, 'fonts'), { recursive: true });
  // modules de l'overlay tournoi et tout ce qu'ils importent (hud-styles.js depuis la 3.11)
  for (const f of OVERLAY_FILES) fs.copyFileSync(path.join(root, 'web', f), path.join(dest, f));
  fs.copyFileSync(path.join(root, 'web', 'overlay.html'), path.join(dest, 'index.html'));
  for (const w of [600, 700, 800]) fs.copyFileSync(path.join(root, 'node_modules/@fontsource/nunito/files', `nunito-latin-${w}-normal.woff2`), path.join(dest, 'fonts', `nunito-${w}.woff2`));
  fs.writeFileSync(path.join(dest, 'hud-config.json'), JSON.stringify(overlayConfig(), null, 2));
  fs.writeFileSync(path.join(dest, 'metadata.txt'), 'Usecase: ingame, obs-overlay\nName: Replay HUD 2\nVersion: 2.0\nAuthor: Dancing!\nCompatibleWith: tosu\nResolution: 1920x1080\n');
  // les mêmes éléments en overlays séparés (un par bloc), à placer et redimensionner un par un dans le jeu
  const page = fs.readFileSync(path.join(root, 'web', 'overlay.html'), 'utf8');
  for (const [key, name] of Object.entries(TOURNEY_PARTS)) {
    const pd = path.join(tosuDir(), 'static', PART_PREFIX + name), [, , bw, bh] = HUD_BOX[key];
    fs.mkdirSync(path.join(pd, 'fonts'), { recursive: true });
    for (const f of OVERLAY_FILES) fs.copyFileSync(path.join(root, 'web', f), path.join(pd, f));
    for (const w of [600, 700, 800]) fs.copyFileSync(path.join(dest, 'fonts', `nunito-${w}.woff2`), path.join(pd, 'fonts', `nunito-${w}.woff2`));
    fs.writeFileSync(path.join(pd, 'index.html'), page.replace('<script type="module"', `<script>window.DANCING_PART = ${JSON.stringify(key)};</script>\n<script type="module"`).replace('<title>Replay HUD 2</title>', `<title>${PART_PREFIX + name}</title>`));
    fs.writeFileSync(path.join(pd, 'hud-config.json'), JSON.stringify(overlayConfig(), null, 2));
    fs.writeFileSync(path.join(pd, 'metadata.txt'), `Usecase: ingame, obs-overlay\nName: ${PART_PREFIX + name}\nVersion: 2.0\nAuthor: Dancing!\nCompatibleWith: tosu\nResolution: ${bw + 2 * PART_PAD(key)[0]}x${bh + 2 * PART_PAD(key)[1]}\n`);
  }
  return 'http://127.0.0.1:24050/Replay%20HUD%202/';
}

// ---------- tosu widgets, presets, osu! account, updates ----------
let extras;
setTimeout(() => { extras.checkUpdates().catch(() => {}); setInterval(() => extras.checkUpdates().catch(() => {}), 6 * 3600e3); }, 3000);

// ---------- http ----------
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.md': 'text/markdown; charset=utf-8' };
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
async function body(req, limit = 20e6) { const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > limit) throw Error('Fichier trop volumineux.'); chunks.push(c); } return Buffer.concat(chunks); }
function serveFile(req, res, file) {
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) return send(res, 404, { error: 'Introuvable' });
    const h = { 'content-type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) { const s = +m[1] || 0, en = m[2] ? +m[2] : st.size - 1; res.writeHead(206, { ...h, 'content-range': `bytes ${s}-${en}/${st.size}`, 'content-length': en - s + 1 }); fs.createReadStream(file, { start: s, end: en }).pipe(res); }
    else { res.writeHead(200, { ...h, 'content-length': st.size }); fs.createReadStream(file).pipe(res); }
  });
}
const inside = (dir, p) => { const r = path.resolve(dir, p); return r.startsWith(path.resolve(dir) + path.sep) ? r : null; };

extras = createExtras({ root, token, danserDir, tosuDir, osuDir, getJob: () => job, readJSON, send, serveFile, body, resetToken: () => { apiToken = null; } });
const share = createShare({ root, tosuDir, outputDir: () => app.paths.output, token, send, body, isNative: f => !!dancingWidget(f) });
setTimeout(() => { try { registerProtocol(root, process.execPath); } catch { } }, 4000);
const publisher = createPublisher({ root, port: PORT, outputDir: () => app.paths.output, send, body, token, metaFor, onPublished: (name, r) => r?.id && patchMeta(name, { yt: r.id }) });
// compte osu! du joueur : connexion, scores, replays (même application OAuth que le classement de danser)
const osuAccount = createOsuAccount({ root, port: PORT, send, body, token, creds: () => { const c = readJSON(path.join(danserDir(), 'settings', 'credentials.json')) || {}; return { id: String(c.ClientId || ''), secret: String(c.ClientSecret || '') }; },
  onReplay: (f, sc) => { const all = readJSON(osuScoresFile) || {}; all[f] = sc; fs.writeFileSync(osuScoresFile, JSON.stringify(all)); } });
const osuScoresFile = path.join(dataDir, 'osu-scores.json');
const syo = createSyo({ root, send, body, token, readOsr, render: renderForSite, getJob: () => job, cancel: () => { if (job?.running) { job.cancelled = true; kill(job.proc); } }, ffmpeg: () => FF.resolve(), outputDir: () => app.paths.output });
let lazerJob = null;
// Données du lien de partage d'une vidéo (dancing.click/s/#…) : infos du rendu, score osu! s'il vient du compte, lien YouTube
function scoreLink(name) {
  const m = metaFor(name), sc = (readJSON(osuScoresFile) || {})[m.replay] || {}, user = osuAccount.state().user || {};
  const [artist, ...rest] = String(m.song || '').split(' - '), title = rest.join(' - ') || m.song || '';
  const pick = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)));
  return pick({ v: 1, p: m.player || sc.player, u: sc.player && user.username && sc.player === user.username ? user.id : undefined, t: sc.title || title, a: sc.artist || (rest.length ? artist : ''), d: sc.version || m.diff,
    s: sc.stars ? +(+sc.stars).toFixed(2) : undefined, ac: +(+(sc.acc ?? m.acc ?? 0)).toFixed(2), pp: sc.pp ? Math.round(sc.pp) : undefined, c: sc.combo ?? m.combo, mc: sc.maxCombo, m: sc.miss ?? m.miss,
    r: sc.rank, md: (sc.mods || m.mods || []).join(''), sc: sc.score || m.score, b: sc.setId, bm: sc.beatmapId, dt: sc.date, g: m.mode ?? sc.mode, y: m.yt });
}
const studioOpts = { root, outputDir: () => app.paths.output, ffmpeg: () => FF.resolve(),
  encoder: () => app.danser?.Recording?.Encoder || danserBase().Recording?.Encoder || 'libx264', send, body, token, serveFile };
let studioP = null;
const studio = { handle: async (...a) => (await (studioP ||= studioMod().then(m => m.createStudio(studioOpts)))).handle(...a) };
const analyzer = createAnalyzer({ replayPath, songsFor, dbFile: () => path.join(danserDir(), 'danser.db'), cacheDir: path.join(root, 'cache'), send, serveFile });
// exécutables d'osu! (stable : dossier de Songs ou détection ; lazer : %LOCALAPPDATA%\osulazer\current)
const osuExes = () => {
  const out = [], songs = osuDir('Songs');
  for (const d of [songs && path.dirname(songs), detectOsu().Songs && path.dirname(detectOsu().Songs)]) if (d) out.push(path.join(d, 'osu!.exe'));
  if (process.env.LOCALAPPDATA) out.push(path.join(process.env.LOCALAPPDATA, 'osulazer', 'current', 'osu!.exe'));
  return out;
};
const ingame = createIngame({ tosuDir, readJSON, send, body, token, metadata: f => extras.metadata(f), unzip, installTosu, startTosu, stopTosu, tosuRunning, osuExes });
export const handle = async (req, res) => {
  try {
    if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) return send(res, 403, { error: 'Hôte refusé' });
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`), p = url.pathname;
    if (nativeToken && p.startsWith('/api/') && p !== '/api/calculate/pp' && req.headers['x-token'] !== token) {
      return send(res, 403, { error: 'Accès réservé à Dancing!.' });
    }
    if (await extras.handle(req, res, url)) return;
    if (await ingame.handle(req, res, p)) return;
    if (req.method === 'GET' && await analyzer.handle(req, res, p, url)) return;
    if (p.startsWith('/api/share/') && await share.handle(req, res, p)) return;
    if (p.startsWith('/api/syo/') && await syo.handle(req, res, p)) return;
    if (p.startsWith('/api/publish/') && await publisher.handle(req, res, p, url)) return;
    if (p.startsWith('/api/osu/') && await osuAccount.handle(req, res, p, url)) return;
    if (p === '/api/lazer/import' && req.method === 'GET') return send(res, 200, lazerJob || {});
    if (p === '/api/score-link') return send(res, 200, scoreLink(url.searchParams.get('name') || ''));
    if (p.startsWith('/api/studio/') && await studio.handle(req, res, p, url)) return;
    if (req.method === 'POST') {
      if (req.headers['x-token'] !== token) return send(res, 403, { error: 'Jeton invalide' });
      if (p === '/api/upload') {
        const name = path.basename(decodeURIComponent(req.headers['x-name'] || 'replay.osr')).replace(/[^\w .()\[\]'-]+/g, '_');
        if (!/\.(osr|qr)$/i.test(name)) throw Error('Ce fichier n’est pas un replay (.osr ou .qr)');
        const buf = await body(req);
        if (isQr(name)) { readQr(buf, { frames: false }); const file = path.join(root, 'data', 'replays', name); await fsp.writeFile(file, buf); return send(res, 200, { id: Buffer.from(file).toString('base64url') }); }
        const info = readOsr(buf); if (info.mode > 3) throw Error('Replay osu! non reconnu.');
        const file = path.join(root, 'data', 'replays', name); await fsp.writeFile(file, buf);
        return send(res, 200, { id: Buffer.from(file).toString('base64url') });
      }
      const input = JSON.parse((await body(req)).toString() || '{}');
      if (p === '/api/setup/browse') {
        const script = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object Windows.Forms.FolderBrowserDialog; $d.Description = 'Choisir un dossier osu!'; $d.ShowNewFolderButton = $false; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }; $d.Dispose()`;
        const folder = await new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { windowsHide: true }, (error, stdout) => error ? reject(error) : resolve(stdout.trim())));
        const st = folder && stableFrom(folder);   // dossier osu! choisi : Songs déplacé (osu!.cfg) compris
        const dirs = st ? { Songs: st.Songs, Skins: st.Skins, Replays: st.Replays } : Object.fromEntries(osuFolders.map(name => [name, directoryExists(path.join(folder, name)) ? path.join(folder, name) : '']));
        return send(res, 200, { folder, dirs });
      }
      if (p === '/api/lazer/import') {   // maps et skins de lazer -> data/lazer/Songs et Skins (liens physiques)
        if (lazerJob?.running) return send(res, 200, lazerJob);
        const lz = lazerFrom(); if (!lz) throw Error('osu! lazer introuvable sur ce PC.');
        lazerJob = { running: true, done: 0, total: 0, started: Date.now() };
        import('./lazer-import.mjs').then(m => m.importLazer({ root: lz.root, out: path.join(dataDir, 'lazer'), onProgress: pr => Object.assign(lazerJob, pr) }))
          .then(r => Object.assign(lazerJob, r, { running: false, finished: true }), e => Object.assign(lazerJob, { running: false, error: e.message }));
        return send(res, 202, lazerJob);
      }
      if (p === '/api/setup/auto') {   // détection automatique : osu! stable et lazer
        const general = readJSON(path.join(danserDir(), 'settings', 'default.json'))?.General || {};
        const known = ['Songs', 'Skins', 'Replays'].map(n => app.danser?.General?.['Osu' + n + 'Dir'] || general['Osu' + n + 'Dir']).filter(Boolean).map(d => path.dirname(d));
        return send(res, 200, await detectOsuFolders({ known }));
      }
      if (p === '/api/setup') {
        if (job?.running || mine) throw Error('Attends la fin du rendu.');
        const general = { ...app.danser.General };
        for (const name of osuFolders) {
          if (!input.dirs) break;
          const key = 'Osu' + name + 'Dir', folder = input.dirs?.[name];
          if (folder && !directoryExists(folder)) throw Error(`Dossier ${name} introuvable.`);
          if (folder) general[key] = path.normalize(folder); else delete general[key];
        }
        const recording = { ...app.danser.Recording };
        if (input.resolution) {
          if (!['1280x720', '1920x1080', '2560x1440', '3840x2160'].includes(input.resolution)) throw Error('Résolution invalide.');
          [recording.FrameWidth, recording.FrameHeight] = input.resolution.split('x').map(Number);
        }
        const g = input.game === 'quaver' || input.game === 'osu' ? input.game : app.game;
        if (input.quaver && !directoryExists(input.quaver)) throw Error('Dossier Quaver introuvable.');
        const paths = input.quaver !== undefined ? { ...app.paths, quaver: input.quaver ? path.normalize(input.quaver) : '' } : app.paths;
        const updated = { ...app, game: g, paths, setupComplete: true, danser: { ...app.danser, General: general, Recording: recording } };
        await saveApp(updated);
        app = updated;
        return send(res, 200, { ok: true });
      }
      if (p === '/api/settings') { if (job?.running || mine) throw Error('Attends la fin du rendu.'); app = deepMerge(structuredClone(defaultsApp), input); await saveApp(); return send(res, 200, { ok: true }); }
      if (p === '/api/render') { await startRender(input); return send(res, 202, { ok: true }); }
      if (p === '/api/vs/compare') { const files = vsFiles(input.replays); return send(res, 200, await vsCompare(files, await Promise.all(files.map(async f => readOsr(await fsp.readFile(f)))), { songs: songsFor(files[0]), dbFile: path.join(danserDir(), 'danser.db'), cacheDir: path.join(root, 'cache') })); }
      if (p === '/api/vs/render') { await startVsRender(input); return send(res, 202, { ok: true }); }
      if (p === '/api/cancel') { if (job?.running) { job.cancelled = true; kill(job.proc); } return send(res, 200, { ok: true }); }
      if (p === '/api/proxy') { const f = inside(app.paths.output, input.name || ''); if (!f || !fs.existsSync(f)) throw Error('Vidéo introuvable.'); await ensureProxy(f); return send(res, 200, { ok: true }); }
      if (p === '/api/clip') {
        // Montage : un passage exporté en vertical (TikTok), en tâche de fond ; l'avancement se lit sur /api/clip-job.
        if (clipJob?.running) throw Error('Un clip est déjà en cours d’export.');
        const src = inside(app.paths.output, input.name || ''); if (!src || !fs.existsSync(src)) throw Error('Vidéo introuvable.');
        const start = +input.start, end = +input.end; if (!(end > start)) throw Error('Choisis un début avant la fin.');
        const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(11, 19), outName = path.basename(src, path.extname(src)).slice(0, 80) + ' (TikTok ' + stamp + ').mp4';
        const enc = app.danser?.Recording?.Encoder || danserBase().Recording?.Encoder || 'libx264';
        // cartes d'intro et de fin, fond de la map, légende : images RGBA brutes dessinées ici (le ffmpeg fourni ne lit pas les PNG)
        const info = readJSON(src + '.moments.json')?.info;
        const { createCanvas, loadImage } = await canvasMod();
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dancing-clip-')), c = createCanvas(1080, 1920), g = c.getContext('2d');
        const dump = name => { const f = path.join(tmp, name); fs.writeFileSync(f, Buffer.from(g.getImageData(0, 0, 1080, 1920).data.buffer)); return f; };
        let cards = null, background = null, frame = null, caption = null;
        if (info && input.cards !== false) cards = Object.fromEntries(['intro', 'outro'].map(k => { drawClipCard(g, k, info); return [k, dump(k + '.rgba')]; }));
        // rendu vertical dédié : danser rejoue le passage en 1080x1920 avec le fond de la map moins assombri (comme le « background dim » d'osu!)
        const vt = readJSON(src + '.moments.json')?.vt;
        const dedicated = input.bg === 'dedicated' && info?.replay && fs.existsSync(info.replay) && vt?.map?.some(v => v != null);
        if (!dedicated && input.bg !== 'video' && info?.bg && fs.existsSync(info.bg)) { try { const img = await loadImage(info.bg); drawClipBackground(g, img); background = dump('bg.rgba'); drawClipFrame(g, img, gameRect({ overlay: input.overlay !== false, layout: input.layout })); frame = dump('frame.rgba'); } catch { } }
        const text = String(input.caption || '').trim().slice(0, 90);
        if (text) { drawClipCaption(g, text); caption = dump('caption.rgba'); }
        const total = (end - start) + (cards ? CARD_IN + CARD_OUT : 0);
        clipJob = { running: true, progress: 0, phase: dedicated ? 'danser' : 'ffmpeg', name: outName, error: null, started: Date.now() };
        const share = dedicated ? 0.6 : 0;   // part de la barre pour le rendu danser
        (async () => {
          try {
            let input0 = src, s0 = start, e0 = end;
            if (dedicated) { const rv = await renderVertical({ info, vt, start, end, tmp, opacity: +input.opacity || 0.45, before: cards ? CARD_IN : 0, after: cards ? CARD_OUT : 0, onProgress: p => { clipJob.progress = p * share; } }); input0 = rv.file; s0 = rv.lead; e0 = rv.lead + (end - start); clipJob.phase = 'ffmpeg'; }
            const args = clipArgs({ input: input0, output: path.join(app.paths.output, outName), start: s0, end: e0, layout: input.layout, encoder: enc, cards, background, frame, caption, overlay: input.overlay !== false, native: dedicated });
            const ffBin = await FF.resolve();
            await new Promise((ok, ko) => {
              const pr = spawn(ffBin, args, { windowsHide: true }); let err = '';
              pr.stderr.on('data', d => {
                err = (err + d).slice(-4000);
                // images encodées / images attendues (60 i/s) : « time= » reste bloqué tant que le son décalé n'arrive pas
                const fr = String(d).match(/frame=\s*(\d+)/g); if (fr) clipJob.progress = share + (1 - share) * Math.min(0.99, +fr.at(-1).replace(/\D/g, '') / (total * 60));
              });
              pr.on('close', code => code ? ko(Error('ffmpeg : ' + err.trim().split(/\r?\n/).slice(-2).join(' '))) : ok());
            });
            Object.assign(clipJob, { running: false, progress: 1 });
          } catch (e) { Object.assign(clipJob, { running: false, progress: 1, error: e.message }); }
          finally { fs.rmSync(tmp, { recursive: true, force: true }); }
        })();
        return send(res, 202, { ok: true, name: outName });
      }
      if (p === '/api/reveal') { const f = inside(app.paths.output, input.name || '.'); execFile('explorer', f && fs.existsSync(f) && input.name ? ['/select,', f] : [app.paths.output]); return send(res, 200, { ok: true }); }
      if (p === '/api/tosu') { const url = installTosu(); startTosu(); return send(res, 200, { url }); }
      if (p === '/api/quit') { send(res, 200, { ok: true }); if (job?.running) { job.cancelled = true; kill(job.proc); } setTimeout(() => process.exit(0), 300); return; }
      if (p === '/api/avatar') { const buf = Buffer.from(String(input.data || '').split(',')[1] || '', 'base64'); if (buf.length < 50 || buf.length > 3e6) throw Error('Image invalide.'); const f = path.join(dataDir, 'avatar' + (input.data.startsWith('data:image/png') ? '.png' : '.jpg')); await fsp.writeFile(f, buf); return send(res, 200, { path: f }); }
      return send(res, 404, { error: 'Route inconnue' });
    }
    if (p === '/api/state') return send(res, 200, { token, app: mine || app, defaultsApp, danserDefaults: danserBase(), osuDetected: detectOsu(), edition, game: game(), quaverDetected: quaver(), skins: listSkins(), replays: await listReplays(), videos: await listVideos(), ...extras.state(), job: job && { ...job, proc: undefined }, danserOk: fs.existsSync(path.join(danserDir(), 'danser-cli.exe')) });
    // Nouveautés : notes de la version installée (RELEASE_NOTES.md livré avec l'appli), affichées une fois après une mise à jour.
    if (p === '/api/whatsnew') { let notes = ''; const en = url.searchParams.get('lang') === 'en'; for (const f of [...(en ? ['RELEASE_NOTES.en.md'] : []), 'RELEASE_NOTES.md']) { try { notes = await fsp.readFile(path.join(root, f), 'utf8'); break; } catch { } } return send(res, 200, { version: readJSON(path.join(root, 'package.json'))?.version || '', notes }); }
    if (p === '/api/mania') return send(res, 200, await maniaFor(url.searchParams.get('replay')));
    if (p === '/api/skin-file') {   // fichiers du skin osu! choisi, pour l'aperçu des modes dessinés par Dancing!
      const dir = skinDir(url.searchParams.get('skin')), f = String(url.searchParams.get('f') || '');
      if (!dir || !/\.(png|jpg|ini)$/i.test(f)) return send(res, 404, {});
      const full = path.resolve(dir, f); if (!full.startsWith(dir + path.sep) || !fs.existsSync(full)) return send(res, 404, {});
      return serveFile(req, res, full);
    }
    if (p === '/api/mania/bg') { const m = await maniaFor(url.searchParams.get('replay')); return m.meta.bg ? serveFile(req, res, path.join(m.meta.dir, m.meta.bg)) : send(res, 404, {}); }
    if (p === '/api/job') return send(res, 200, job ? { ...job, proc: undefined } : null);
    if (p === '/api/videos') return send(res, 200, await listVideos());
    if (p === '/api/clip-job') return send(res, 200, clipJob);
    if (p === '/api/proxy-file') { const f = inside(app.paths.output, url.searchParams.get('name') || ''), pf = f && fs.existsSync(f) && proxyPath(f); return pf && fs.existsSync(pf) ? serveFile(req, res, pf) : send(res, 404, { error: 'Aperçu absent' }); }
    // images de l'aperçu téléphone, dessinées par le même code que l'export : fond, cadre, cartes d'intro et de fin (PNG)
    if (p === '/api/clip-art') {
      const f = inside(app.paths.output, url.searchParams.get('name') || ''), info = f && readJSON(f + '.moments.json')?.info, kind = url.searchParams.get('kind');
      if (!info) return send(res, 404, { error: 'Pas d’infos' });
      const { createCanvas, loadImage } = await canvasMod();
      const c = createCanvas(1080, 1920), g = c.getContext('2d');
      if (kind === 'intro' || kind === 'outro') drawClipCard(g, kind, info);
      else {
        if (!info.bg || !fs.existsSync(info.bg)) return send(res, 404, { error: 'Pas de fond' });
        const img = await loadImage(info.bg);
        if (kind === 'frame') drawClipFrame(g, img, gameRect({ overlay: url.searchParams.get('overlay') === '1', layout: url.searchParams.get('layout') || 'zoom' })); else drawClipBackground(g, img);
      }
      return send(res, 200, await c.encode('png'), 'image/png');
    }
    if (p === '/api/clip-bg') { const f = inside(app.paths.output, url.searchParams.get('name') || ''), bg = f && readJSON(f + '.moments.json')?.info?.bg; return bg && fs.existsSync(bg) ? serveFile(req, res, bg) : send(res, 404, { error: 'Pas de fond' }); }
    if (p === '/api/moments') { const f = inside(app.paths.output, url.searchParams.get('name') || ''); return send(res, 200, (f && readJSON(f + '.moments.json')) || { moments: [] }); }
    if (p === '/api/native/library') return send(res, 200, { presets: [...BUILTIN, ...dancingPresets()] });
    if (p === '/api/native/preview') {
      let position = Math.min(1, Math.max(0, Number(url.searchParams.get('position')) || 0));
      const scene = ['intro','outro'].includes(url.searchParams.get('scene')) ? url.searchParams.get('scene') : 'game';
      const frames = gamePreview?.exportFile === job?.exportFile ? gamePreview?.frames : null;
      const file = job?.stage !== 'danser' && job?.exportFile && fs.existsSync(job.exportFile) ? job.exportFile : null;
      if (nativePreviewSource?.app !== app || nativePreviewSource.file !== file || nativePreviewSource.frames !== frames) {
        nativePreviews.clear();
        nativePreviewSource = { app, file, frames, data: (file && readJSON(file)) || demo };
      }
      if (scene === 'game' && frames?.length) {
        position = frames.reduce((best,frame) => Math.abs(frame.fraction-position)<Math.abs(best.fraction-position) ? frame : best).fraction;
      }
      const key = `${scene}:${position}`;
      let snapshot = nativePreviews.get(key);
      if (!snapshot) {
        const { nativeSnapshot } = await composeMod();
        snapshot = nativeSnapshot(nativePreviewSource.data, { hud: { ...app.hud, outroStyle: app.scenes?.outroStyle }, tosu: app.tosu || [], board: app.board, frames, stageUrl: `http://127.0.0.1:${PORT}/stage.html` }, position, scene);
        nativePreviews.set(key,snapshot);
        if (nativePreviews.size > 12) nativePreviews.delete(nativePreviews.keys().next().value);
      }
      try { return send(res,200,await snapshot,'image/png'); }
      catch (error) {
        if (nativePreviews.get(key) === snapshot) nativePreviews.delete(key);
        throw error;
      }
    }
    if (p === '/api/export') { const f = job?.exportFile && fs.existsSync(job.exportFile) ? job.exportFile : null; return f ? serveFile(req, res, f) : send(res, 404, { error: 'Aucun export' }); }
    if (p === '/api/skin') {   // a skin element for the picker thumbnails, @2x preferred
      const skins = osuDir('Skins');
      const dir = skins && inside(skins, url.searchParams.get('name') || '');
      const el = String(url.searchParams.get('f') || '').replace(/[^\w-]/g, '');
      const f = dir && ['@2x.png', '.png'].map(x => path.join(dir, el + x)).find(x => fs.existsSync(x));
      return f ? serveFile(req, res, f) : send(res, 404, { error: 'Absent' });
    }
    if (p === '/api/bg') {     // background of the last rendered map, for the scene previews
      const d = job?.exportFile && readJSON(job.exportFile), f = d?.meta?.dir && path.join(d.meta.dir, d.meta.bg || '');
      return f && fs.existsSync(f) ? serveFile(req, res, f) : send(res, 404, { error: 'Absent' });
    }
    if (p === '/api/avatar') { const f = app.hud?.avatarPath; return f && fs.existsSync(f) ? serveFile(req, res, f) : send(res, 404, { error: 'Aucun avatar' }); }
    if (p.startsWith('/videos/')) { const f = inside(app.paths.output, decodeURIComponent(p.slice(8))); return f ? serveFile(req, res, f) : send(res, 403, { error: 'Refusé' }); }
    if (p.startsWith('/fonts/')) return serveFile(req, res, path.join(root, 'node_modules/@fontsource/nunito/files', path.basename(p)));
    const f = inside(path.join(root, 'web'), p === '/' ? 'index.html' : p.slice(1));
    return f ? serveFile(req, res, f) : send(res, 403, { error: 'Refusé' });
  } catch (e) { send(res, 400, { error: e.message }); }
};
