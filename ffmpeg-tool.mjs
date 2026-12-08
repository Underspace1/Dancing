// ffmpeg utilisé pour l'overlay, le recollage des tranches, les clips et le studio.
// Le ffmpeg fourni avec danser peut être une version réduite (sans MPEG-TS, sans assemblage « concat », sans décodeur AAC) :
// on vérifie ce qu'il sait faire, sinon on prend un ffmpeg complet (installé sur le PC, ou téléchargé une fois par Dancing!).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { pickSegmentFormat } from './segments.mjs';

const BUILDS = [
  'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',   // ~100 Mo : x264, NVENC, AMF, QSV
  'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
];

const names = (out, flag) => new Set(String(out).split(/\r?\n/).flatMap(l => { const m = l.match(/^\s*([A-Z.]{1,6})\s+(\S+)/); return m && m[1].includes(flag) ? m[2].split(',') : []; }));
// Ce dont Dancing! a besoin : lire des images brutes et du PCM, recoller les tranches, écrire du MP4 avec du son AAC.
// decoders : vidéos de danser et importées (H.264 / H.265), son des vidéos (AAC) et des maps (MP3, Vorbis).
export function missingFeatures(muxers, demuxers, encoders, decoders) {
  const mux = names(muxers, 'E'), dem = names(demuxers, 'D'), enc = names(encoders, 'A'), miss = [];
  if (decoders !== undefined) { const dec = new Set([...names(decoders, 'A'), ...names(decoders, 'V')]); for (const c of ['aac', 'mp3', 'vorbis', 'h264', 'hevc']) if (!dec.has(c)) miss.push('décodeur ' + c); }
  for (const d of ['concat', 'rawvideo', 'f32le']) if (!dem.has(d)) miss.push('lecture ' + d);
  if (!mux.has('mp4')) miss.push('écriture mp4');
  if (!enc.has('aac')) miss.push('encodeur aac');
  const seg = pickSegmentFormat(muxers, demuxers);
  if (!mux.has(seg.fmt) || !dem.has(seg.fmt === 'mp4' ? 'mov' : seg.fmt)) miss.push('format des tranches');
  return miss;
}

const run = (bin, args) => new Promise(ok => { let out = ''; const p = spawn(bin, args, { windowsHide: true }); p.stdout.on('data', d => { out += d; }); p.on('close', () => ok(out)); p.on('error', () => ok(null)); });
async function check(bin) {
  if (bin.includes(path.sep) && !fs.existsSync(bin)) return { ok: false, miss: ['absent'] };
  const [m, d, e, dc] = await Promise.all(['-muxers', '-demuxers', '-encoders', '-decoders'].map(f => run(bin, ['-hide_banner', f])));
  if (m == null || !m) return { ok: false, miss: ['absent'] };
  const miss = missingFeatures(m, d, e, dc || ''); return { ok: !miss.length, miss };
}

async function download(url, file, log) {
  const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'Dancing' }, signal: AbortSignal.timeout(900000) });
  if (!r.ok || !r.body) throw Error(`téléchargement impossible (${r.status})`);
  const total = +r.headers.get('content-length') || 0, ws = fs.createWriteStream(file); let n = 0, last = 0;
  for await (const chunk of r.body) {
    n += chunk.length; if (!ws.write(chunk)) await new Promise(ok => ws.once('drain', ok));
    if (total && n - last > total / 10) { last = n; log(`Téléchargement de ffmpeg… ${Math.round(n / total * 100)} %`); }
  }
  await new Promise((ok, ko) => ws.end(e => (e ? ko(e) : ok())));
}
const unzip = (zip, dir) => new Promise((ok, ko) => { fs.mkdirSync(dir, { recursive: true }); execFile(process.platform === 'win32' ? path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', zip, '-C', dir], { windowsHide: true, timeout: 300000 }, e => (e ? ko(Error('archive illisible : ' + e.message)) : ok())); });
const findExe = dir => { for (const n of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, n.name); if (n.isDirectory()) { const r = findExe(f); if (r) return r; } else if (/^ffmpeg(\.exe)?$/i.test(n.name)) return f; } return null; };

// candidates() : ffmpeg à essayer dans l'ordre ; installDir : où Dancing! range son propre ffmpeg complet
export function createFfmpegResolver({ candidates, installDir }) {
  const own = path.join(installDir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  let cached = null, pending = null;
  async function resolve(log = () => {}) {
    if (cached && (!cached.includes(path.sep) || fs.existsSync(cached))) return cached;
    if (pending) return pending;
    pending = (async () => {
      const list = [...candidates(), own, 'ffmpeg'], reasons = [];
      for (const bin of list) { const c = await check(bin); if (c.ok) return (cached = bin); if (!c.miss.includes('absent')) reasons.push(`${path.basename(path.dirname(bin)) || bin} : ${c.miss.join(', ')}`); }
      if (process.platform !== 'win32') throw Error('Aucun ffmpeg complet trouvé : installe ffmpeg.');
      log(`Le ffmpeg fourni avec danser est incomplet (${reasons.join(' ; ') || 'introuvable'}). Téléchargement d'un ffmpeg complet, une seule fois (100 à 200 Mo)…`);
      const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'dancing-ffmpeg-')); let lastErr;
      try {
        for (const url of BUILDS) {
          try {
            const zip = path.join(tmp, 'ffmpeg.zip'); await download(url, zip, log);
            log('Extraction de ffmpeg…'); const dir = path.join(tmp, 'x'); await unzip(zip, dir);
            const exe = findExe(dir); if (!exe) throw Error('ffmpeg.exe absent de l’archive');
            await fsp.mkdir(installDir, { recursive: true }); await fsp.copyFile(exe, own);
            const c = await check(own); if (!c.ok) throw Error('ffmpeg téléchargé incomplet : ' + c.miss.join(', '));
            log('ffmpeg complet installé.'); return (cached = own);
          } catch (e) { lastErr = e; log(`Source ${new URL(url).host} indisponible : ${e.message}`); }
        }
        throw Error(`Impossible d'installer ffmpeg (${lastErr?.message}). Vérifie ta connexion, ou installe ffmpeg et relance.`);
      } finally { fsp.rm(tmp, { recursive: true, force: true }); }
    })().finally(() => { pending = null; });
    return pending;
  }
  return { resolve };
}
