// Studio de montage (inspiré d'OpenCut) : projets multipistes enregistrés dans data/studio, médias importés
// (vidéos, images, musiques déjà décodées en WAV par l'appli), export en une passe ffmpeg :
// piste vidéo (coupes, vitesse, cadrage, zoom, transitions xfade), textes et images animés (dessinés ici en RGBA :
// le ffmpeg fourni ne lit pas les PNG), musiques mixées, fondus d'ouverture et de fin.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { FORMATS, layout, duration, drawText, drawImage, clipLen, hasColor, eqColor } from './web/studio-draw.js';

const here = path.dirname(fileURLToPath(import.meta.url));
for (const w of [600, 700, 800]) { try { GlobalFonts.registerFromPath(path.join(here, 'node_modules', '@fontsource', 'nunito', 'files', `nunito-latin-${w}-normal.woff2`), 'Nunito'); } catch { } }

const f3 = n => (+n).toFixed(3);
export function atempo(s) { const out = []; let r = s; while (r > 2) { out.push(2); r /= 2; } while (r < 0.5) { out.push(0.5); r /= 0.5; } out.push(r); return out.map(x => `atempo=${x.toFixed(4)}`).join(','); }

// Arguments ffmpeg d'un projet. sources : chemin de chaque clip vidéo ; audioIn : le clip a-t-il du son ;
// overlays : [{ file, w, h, cx, cy, start, dur, anim }] (textes et images déjà dessinés) ; music : [{ file, start, in, out, vol, fadeIn, fadeOut }]
export function buildExport(p, { sources, audioIn, overlays = [], music = [], output, encoder = 'libx264', fps = 60, res = '1080', quality = 'std' }) {
  const [W, H] = FORMATS[p.format] || FORMATS['16:9'], L = layout(p.video), T = duration(p);
  if (!L.length) throw Error('Ajoute au moins une vidéo sur la piste vidéo.');
  const args = ['-hide_banner', '-y'], fl = [];
  L.forEach(({ clip: c }, k) => args.push('-ss', f3(c.in), '-t', f3(c.out - c.in + 0.1), '-i', sources[k]));
  L.forEach(({ clip: c }, k) => {
    const len = clipLen(c), s = c.speed || 1, z = Math.max(1, c.zoom || 1), fx = c.fx ?? 0.5, fy = c.fy ?? 0.5;
    let frame;
    if (c.fit === 'contain') frame = `split[c${k}a][c${k}b];[c${k}a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=30:2[c${k}bg];[c${k}b]scale=${W}:${H}:force_original_aspect_ratio=decrease[c${k}fg];[c${k}bg][c${k}fg]overlay=(W-w)/2:(H-h)/2`;
    else {
      const zs = c.kb ? 1 : z;
      frame = `scale=w='if(gt(iw/ih,${W}/${H}),-2,${Math.round(W * zs)})':h='if(gt(iw/ih,${W}/${H}),${Math.round(H * zs)},-2)',crop=${W}:${H}:(iw-${W})*${fx}:(ih-${H})*${fy}`;
      if (c.kb && z > 1) frame += `,zoompan=z='1+${(z - 1).toFixed(3)}*on/${Math.max(1, Math.round(len * fps))}':x='(iw-iw/zoom)*${fx}':y='(ih-ih/zoom)*${fy}':d=1:s=${W}x${H}:fps=${fps}`;
    }
    fl.push(`[${k}:v]setpts=(PTS-STARTPTS)/${s},fps=${fps},${frame}${hasColor(c) ? ',' + eqColor(c) : ''},trim=duration=${f3(len)},setpts=PTS-STARTPTS,format=yuv420p,setsar=1,settb=AVTB[v${k}]`);
    const vol = c.mute ? 0 : (c.vol ?? 1), fi = Math.min(c.fadeIn || 0, len / 2), fo = Math.min(c.fadeOut || 0, len / 2);
    fl.push(audioIn[k]
      ? `[${k}:a]asetpts=PTS-STARTPTS,${atempo(s)},volume=${vol.toFixed(3)}${fi ? `,afade=t=in:d=${f3(fi)}` : ''}${fo ? `,afade=t=out:st=${f3(len - fo)}:d=${f3(fo)}` : ''},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=duration=${f3(len)},apad=whole_dur=${f3(len)}[a${k}]`
      : `anullsrc=r=48000:cl=stereo,atrim=duration=${f3(len)},aformat=sample_fmts=fltp:channel_layouts=stereo[a${k}]`);
  });
  let v = 'v0', a = 'a0', len = clipLen(L[0].clip);
  for (let k = 1; k < L.length; k++) {
    const d = L[k].trans, nv = `vx${k}`, na = `ax${k}`;
    if (d > 0) { fl.push(`[${v}][v${k}]xfade=transition=${L[k].clip.trans.type}:duration=${f3(d)}:offset=${f3(len - d)}[${nv}]`, `[${a}][a${k}]acrossfade=d=${f3(d)}[${na}]`); len += clipLen(L[k].clip) - d; }
    else { fl.push(`[${v}][${a}][v${k}][a${k}]concat=n=2:v=1:a=1[${nv}][${na}]`); len += clipLen(L[k].clip); }
    v = nv; a = na;
  }
  // textes et images
  let n = L.length;
  overlays.forEach((o, j) => {
    args.push('-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${o.w}x${o.h}`, '-framerate', String(fps), '-i', o.file);
    const D = o.dur, d = Math.min(0.4, D / 3), E = `(1-pow(1-max(0,min(1,min(T/${f3(d)},(${f3(D)}-T)/${f3(d)}))),3))`;
    const anim = o.anim || 'fade', loc = e => e.replace(/T/g, `(t-${f3(o.start)})`);
    let chain = `[${n}:v]loop=loop=-1:size=1:start=0,setpts=N/(${fps}*TB),trim=duration=${f3(D)},format=rgba`;
    if (anim === 'pop') chain += `,scale=w='trunc(iw*(0.7+0.3*${E.replace(/T/g, 't')}+sin(${E.replace(/T/g, 't')}*PI)*0.08)/2)*2':h='trunc(ih*(0.7+0.3*${E.replace(/T/g, 't')}+sin(${E.replace(/T/g, 't')}*PI)*0.08)/2)*2':eval=frame`;
    if (anim !== 'none') chain += `,fade=t=in:st=0:d=${f3(d)}:alpha=1,fade=t=out:st=${f3(D - d)}:d=${f3(d)}:alpha=1`;
    chain += `,setpts=PTS+${f3(o.start)}/TB[o${j}]`;
    const dx = anim === 'slide' ? `-80*(1-${loc(E)})` : '0', dy = anim === 'rise' ? `60*(1-${loc(E)})` : '0';
    fl.push(chain, `[${v}][o${j}]overlay=x='${Math.round(o.cx)}-w/2+${dx}':y='${Math.round(o.cy)}-h/2+${dy}':eval=frame:eof_action=pass[ov${j}]`);
    v = `ov${j}`; n++;
  });
  // fondus d'ouverture et de fin
  const gi = Math.min(p.fadeIn || 0, T / 3), go = Math.min(p.fadeOut || 0, T / 3);
  fl.push(`[${v}]${gi ? `fade=t=in:d=${f3(gi)},` : ''}${go ? `fade=t=out:st=${f3(T - go)}:d=${f3(go)},` : ''}${res === '720' ? `scale=${Math.round(W * 2 / 3 / 2) * 2}:${Math.round(H * 2 / 3 / 2) * 2}:flags=lanczos,` : ''}format=yuv420p[vout]`);
  // musiques
  const mix = [`[${a}]`];
  music.forEach((m, j) => {
    args.push('-i', m.file);
    const ml = Math.max(0.1, Math.min(m.out - m.in, T - m.start)); if (ml <= 0.1) { n++; return; }
    const fi = Math.min(m.fadeIn || 0, ml / 2), fo = Math.min(m.fadeOut || 0, ml / 2);
    fl.push(`[${n}:a]atrim=start=${f3(m.in)}:duration=${f3(ml)},asetpts=PTS-STARTPTS,volume=${(m.vol ?? 0.8).toFixed(3)}${fi ? `,afade=t=in:d=${f3(fi)}` : ''}${fo ? `,afade=t=out:st=${f3(ml - fo)}:d=${f3(fo)}` : ''},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${Math.round(m.start * 1000)}:all=1[m${j}]`);
    mix.push(`[m${j}]`); n++;
  });
  const afades = `${gi ? `afade=t=in:d=${f3(gi)},` : ''}${go ? `afade=t=out:st=${f3(T - go)}:d=${f3(go)},` : ''}`;
  fl.push(mix.length > 1 ? `${mix.join('')}amix=inputs=${mix.length}:duration=first:dropout_transition=0:normalize=0,${afades}alimiter=limit=0.95[aout]` : `[${a}]${afades}anull[aout]`);
  const q = { fast: [24, 25, 23, 'veryfast'], high: [16, 17, 15, 'slow'] }[quality] || [19, 20, 18, 'medium'];
  const enc = /nvenc/.test(encoder) ? ['-c:v', 'h264_nvenc', '-preset', 'p5', '-cq', String(q[0]), '-b:v', '0'] : /qsv/.test(encoder) ? ['-c:v', 'h264_qsv', '-global_quality', String(q[1])] : ['-c:v', 'libx264', '-preset', q[3], '-crf', String(q[2])];
  return [...args, '-filter_complex', fl.join(';'), '-map', '[vout]', '-map', '[aout]', '-t', f3(T), '-r', String(fps), ...enc, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output];
}

// Texte ou image dessiné une fois, recadré autour de son contenu (avec la marge du contour et de l'ombre).
async function renderOverlay(o, W, H, kind, mediaDir) {
  const c = createCanvas(W, H), g = c.getContext('2d');
  let box;
  if (kind === 'text') box = drawText(g, o, W, H);
  else { const f = path.join(mediaDir, path.basename(o.file || '')); if (!fs.existsSync(f)) return null; box = drawImage(g, { ...o, x: 0.5, y: 0.5 }, await loadImage(f), W, H); if (box) { box.cx0 = (o.x ?? 0.5) * W; box.cy0 = (o.y ?? 0.5) * H; } }
  if (!box) return null;
  const m = kind === 'text' ? Math.ceil((o.size || 72) * 0.6) : 2;
  const x = Math.max(0, Math.floor(box.x - m)), y = Math.max(0, Math.floor(box.y - m));
  const w = Math.min(W - x, Math.ceil(box.w + 2 * m)) & ~1, h = Math.min(H - y, Math.ceil(box.h + 2 * m)) & ~1;
  if (w < 2 || h < 2) return null;
  const data = g.getImageData(x, y, w, h).data;
  return { data: Buffer.from(data.buffer, data.byteOffset, data.byteLength), w, h, cx: box.cx0 ?? x + w / 2, cy: box.cy0 ?? y + h / 2 };
}

export function createStudio({ root, outputDir, ffmpeg, encoder, send, body, token, serveFile }) {
  const dir = path.join(root, 'data', 'studio'), media = path.join(dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  let job = null, proc = null;
  const projFile = id => { if (!/^[\w-]{6,40}$/.test(String(id))) throw Error('Projet introuvable.'); return path.join(dir, id + '.json'); };
  const resolve = src => {
    if (src?.kind === 'media') { const f = path.join(media, path.basename(src.file || '')); if (fs.existsSync(f)) return f; }
    else { const base = path.resolve(outputDir()), f = path.resolve(base, String(src?.name || '')); if (f.startsWith(base + path.sep) && fs.existsSync(f)) return f; }
    throw Error(`Média introuvable : ${src?.name || src?.file || '?'}`);
  };
  const hasAudio = (ff, file) => new Promise(ok => { const pr = spawn(ff, ['-hide_banner', '-i', file], { windowsHide: true }); let e = ''; pr.stderr.on('data', d => { e += d; }); pr.on('close', () => ok(/Stream #.*Audio:/.test(e))); pr.on('error', () => ok(true)); });

  async function exportProject(p) {
    if (job?.running) throw Error('Un export est déjà en cours.');
    // pistes coupées, masquées : appliquées ici pour que l'export suive l'aperçu
    const ln = p.lanes || {};
    p = { ...p, video: ln.video?.mute ? p.video.map(c => ({ ...c, mute: true })) : p.video, text: ln.text?.hide ? [] : p.text, image: ln.image?.hide ? [] : p.image, audio: ln.audio?.mute ? [] : p.audio };
    const [W, H] = FORMATS[p.format] || FORMATS['16:9'], T = duration(p);
    if (!(T > 0)) throw Error('La piste vidéo est vide.');
    const sources = p.video.map(c => resolve(c.src));
    const name = `${String(p.name || 'Montage').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80)} - ${new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)}.mp4`;
    job = { running: true, progress: 0, name, started: Date.now(), phase: 'prépare' };
    (async () => {
      const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'dancing-studio-')), out = path.join(outputDir(), name);
      try {
        const ff = await ffmpeg(), audioIn = await Promise.all(sources.map(f => hasAudio(ff, f))), overlays = [];
        for (const [kind, list] of [['image', p.image || []], ['text', p.text || []]]) for (const o of list) {
          if (!(o.dur > 0) || o.start >= T) continue;
          const r = await renderOverlay(o, W, H, kind, media); if (!r) continue;
          const file = path.join(tmp, `ov${overlays.length}.rgba`); await fsp.writeFile(file, r.data);
          overlays.push({ file, w: r.w, h: r.h, cx: r.cx, cy: r.cy, start: o.start, dur: Math.min(o.dur, T - o.start), anim: o.anim });
        }
        const music = (p.audio || []).map(m => ({ ...m, file: path.join(media, path.basename(m.file || '')) })).filter(m => fs.existsSync(m.file) && m.start < T);
        const ex = p.export || {}, args = buildExport(p, { sources, audioIn, overlays, music, output: out, encoder: encoder(), fps: ex.fps === 30 ? 30 : 60, res: ex.res === '720' ? '720' : '1080', quality: ex.q });
        job.phase = 'export';
        await new Promise((ok, ko) => {
          proc = spawn(ff, args, { windowsHide: true }); let err = '';
          proc.stderr.on('data', d => { err = (err + d).slice(-6000); const m = String(d).match(/time=(\d+):(\d+):([\d.]+)/); if (m) job.progress = Math.min(0.99, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / T); });
          proc.on('error', ko);
          proc.on('close', code => { proc = null; code === 0 ? ok() : ko(Error(job.cancel ? 'Export annulé.' : 'ffmpeg : ' + (err.split(/\r?\n/).filter(l => l.trim() && !/^\s*(frame|size)=/.test(l)).slice(-3).join(' ') || `code ${code}`))); });
        });
        Object.assign(job, { running: false, done: true, progress: 1 });
      } catch (e) { Object.assign(job, { running: false, error: e.message }); fsp.rm(out, { force: true }); }
      finally { fsp.rm(tmp, { recursive: true, force: true }); }
    })();
  }

  return {
    async handle(req, res, p, url) {
      if (req.method === 'GET') {
        if (p === '/api/studio/projects') {
          const out = [];
          for (const n of (await fsp.readdir(dir)).filter(n => n.endsWith('.json'))) { try { const j = JSON.parse(await fsp.readFile(path.join(dir, n), 'utf8')); out.push({ id: j.id, name: j.name, format: j.format, updated: j.updated || 0, clips: j.video?.length || 0, duration: duration(j) }); } catch { } }
          send(res, 200, out.sort((a, b) => b.updated - a.updated)); return true;
        }
        if (p === '/api/studio/project') { send(res, 200, JSON.parse(await fsp.readFile(projFile(url.searchParams.get('id')), 'utf8'))); return true; }
        if (p === '/api/studio/job') { send(res, 200, job || {}); return true; }
        if (p.startsWith('/api/studio/media/')) { const f = path.join(media, path.basename(decodeURIComponent(p.slice(18)))); serveFile(req, res, f); return true; }
        return false;
      }
      if (req.method !== 'POST' || !p.startsWith('/api/studio/')) return false;
      if (req.headers['x-token'] !== token) { send(res, 403, { error: 'Jeton invalide' }); return true; }
      if (p === '/api/studio/media') {
        const name = path.basename(decodeURIComponent(req.headers['x-name'] || 'media')).replace(/[^\w .()\[\]'-]+/g, '_').slice(-80);
        if (!/\.(mp4|mov|mkv|webm|wav|png|jpe?g|webp|gif)$/i.test(name)) throw Error('Format non pris en charge.');
        // écrit au fil de l'eau (vidéos importées de plusieurs centaines de Mo)
        const file = Date.now().toString(36) + '-' + name, dest = path.join(media, file);
        await new Promise((ok, ko) => {
          const ws = fs.createWriteStream(dest); let n = 0;
          req.on('data', c => { n += c.length; if (n > 2e9) { req.destroy(); ws.destroy(); ko(Error('Fichier trop volumineux (2 Go max).')); } });
          req.pipe(ws); ws.on('finish', ok); ws.on('error', ko); req.on('error', ko);
        }).catch(e => { fs.rmSync(dest, { force: true }); throw e; });
        send(res, 200, { file, url: '/api/studio/media/' + encodeURIComponent(file) }); return true;
      }
      const input = JSON.parse((await body(req, 5e6)).toString() || '{}');
      if (p === '/api/studio/save') {
        const pr = input.project; if (!pr || typeof pr !== 'object') throw Error('Projet invalide.');
        pr.id ||= randomBytes(6).toString('hex'); pr.updated = Date.now();
        await fsp.writeFile(projFile(pr.id), JSON.stringify(pr)); send(res, 200, { id: pr.id, updated: pr.updated }); return true;
      }
      if (p === '/api/studio/delete') { await fsp.rm(projFile(input.id), { force: true }); send(res, 200, { ok: true }); return true; }
      if (p === '/api/studio/export') { await exportProject(input.project); send(res, 202, job); return true; }
      if (p === '/api/studio/cancel') { if (job?.running) { job.cancel = true; proc?.kill(); } send(res, 200, job || {}); return true; }
      return false;
    },
  };
}
