// Rendus demandés depuis Show You Osu (osushow.online).
// Le site ouvre dancing://syo/<jeton> : open-link.mjs dépose le lien dans data/inbox, l'appli affiche la demande et le joueur accepte.
// Dancing! télécharge alors le .osr, fait le rendu sur ce PC (720p, overlay choisi sur le site) et envoie la vidéo au site.
// L'adresse du site est fixe : un lien ne peut pas faire envoyer une vidéo ailleurs. Le jeton ne vaut que pour cette demande.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';

export const SYO_API = process.env.DANCING_SYO_API || 'https://osushow.online/api';
export const syoToken = link => (String(link || '').trim().match(/^dancing:\/*syo\/([a-f0-9]{64})\/?$/i) || [])[1]?.toLowerCase() || null;
const wait = ms => new Promise(r => setTimeout(r, ms));
const clean = s => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').trim();
// Nom de fichier au format d'osu! : le moteur y lit « Artiste - Titre [Diff] » (titre de la vidéo, map mise à jour depuis)
export const osrName = (job, info) => `${clean(info.player).slice(0, 40)} - ${clean(job.title).slice(0, 140) || 'Replay'} (${String(info.date).slice(0, 10)}) Osu.osr`;
// Débit vidéo pour tenir dans la limite du site (son à 128 kb/s, 6 % de marge)
export const fitBitrate = (maxBytes, seconds) => Math.floor(maxBytes * 8 * 0.94 / Math.max(1, seconds) / 1000 - 128);
// Les navigateurs ne lisent pas tous le H.265 et l'AV1 : même carte graphique, mais en H.264
export const webEncoder = enc => /^(libx264|h264_\w+)$/.test(enc || '') ? enc : /_(nvenc|qsv|amf)$/.test(enc || '') ? 'h264_' + enc.split('_').pop() : 'libx264';

export function createSyo({ root, send, body, token, readOsr, render, getJob, cancel, ffmpeg, outputDir }) {
  let st = null;   // demande en cours : { token, title, player, overlay, stage, progress, running, error, url }
  const call = async (tok, p, opts = {}) => {
    const r = await fetch(SYO_API + '/render-agent' + p, { signal: AbortSignal.timeout(20_000), ...opts, headers: { authorization: 'Bearer ' + tok, ...opts.headers } });
    if (r.ok) return r;
    const j = await r.json().catch(() => ({}));
    throw Object.assign(Error(j.error || `Show You Osu ne répond pas (${r.status}).`), { status: r.status, offset: j.offset });
  };
  const post = (tok, p, data) => call(tok, p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  // Coupure réseau ou site qui redémarre : on réessaie. Une réponse 4xx est définitive (demande annulée, fichier refusé…).
  const retry = async fn => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if ((e.status && e.status < 500 && e.status !== 429) || i >= 6) throw e; await wait(Math.min(30_000, 1500 * 2 ** i)); } } };

  const ff = (exe, args) => new Promise(resolve => execFile(exe, args, { windowsHide: true, maxBuffer: 16 << 20 }, (error, out, err) => resolve({ error, text: String(err) })));
  async function shrink(file, max) {
    if (fs.statSync(file).size <= max) return { file, temp: false };
    st.stage = 'compress'; st.progress = 0;
    await post(st.token, '/progress', { stage: 'compress', progress: 0 }).catch(() => {});
    const exe = await ffmpeg(), m = (await ff(exe, ['-hide_banner', '-i', file])).text.match(/Duration: (\d+):(\d+):([\d.]+)/);
    if (!m) throw Error('Durée de la vidéo illisible.');
    const kbps = fitBitrate(max, +m[1] * 3600 + +m[2] * 60 + +m[3]);
    if (kbps < 700) throw Error('Ce replay est trop long pour le site.');
    const out = path.join(root, 'data', 'work', `syo-${Date.now()}.mp4`);
    const beat = setInterval(() => post(st.token, '/progress', { stage: 'compress', progress: 0 }).catch(() => {}), 60_000);   // le site sait que Dancing! travaille toujours
    try {
      const r = await ff(exe, ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-b:v', kbps + 'k', '-maxrate', Math.round(kbps * 1.4) + 'k', '-bufsize', kbps * 2 + 'k', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out]);
      if (r.error) throw Error('Compression impossible : ' + r.text.slice(-200));
      if (fs.statSync(out).size > max) throw Error('Ce replay est trop long pour le site.');
    } catch (e) { await fsp.rm(out, { force: true }); throw e; } finally { clearInterval(beat); }
    return { file: out, temp: true };
  }
  async function upload(file, chunk) {
    st.stage = 'upload'; st.progress = 0;
    const size = fs.statSync(file).size, fd = await fsp.open(file, 'r');
    try {
      let at = 0;
      while (at < size) {
        const buf = Buffer.alloc(Math.min(chunk, size - at)); await fd.read(buf, 0, buf.length, at);
        try { await retry(() => call(st.token, '/video?offset=' + at, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: buf })); at += buf.length; }
        catch (e) { if (e.status === 409 && Number.isInteger(e.offset) && e.offset > at && e.offset <= size) at = e.offset; else throw e; }   // morceau déjà reçu avant la coupure
        st.progress = at / size;
        if (at === size || Math.floor(at / chunk) % 4 === 0) await post(st.token, '/progress', { stage: 'upload', progress: st.progress }).catch(e => { if (e.status === 410) throw e; });
      }
    } finally { await fd.close(); }
    return (await (await retry(() => post(st.token, '/done', { size }))).json()).url;
  }
  async function run(info) {
    let up = null;
    try {
      const buf = Buffer.from(await (await retry(() => call(st.token, '/osr'))).arrayBuffer());
      const osr = readOsr(buf), file = path.join(root, 'data', 'replays', osrName(info, osr));
      await fsp.writeFile(file, buf);
      st.stage = 'danser'; await post(st.token, '/progress', { stage: 'danser', progress: 0 });
      let last = 0, sent = '';
      const job = await render(file, info, async j => {
        st.stage = j.stage === 'overlay' ? 'overlay' : 'danser'; st.progress = j.progress || 0;
        const key = st.stage + Math.round(st.progress * 100);
        if (Date.now() - last < 2000 || (key === sent && Date.now() - last < 30_000)) return;
        last = Date.now(); sent = key;
        await post(st.token, '/progress', { stage: st.stage, progress: st.progress }).catch(e => { if (e.status === 410) { st.gone = true; cancel(); } });
      });
      if (st.gone) throw Object.assign(Error('Rendu annulé depuis le site.'), { status: 410 });
      if (job.stage !== 'done') throw Error(job.stage === 'cancelled' ? 'Rendu annulé dans Dancing!.' : job.error || 'Le rendu a échoué.');
      up = await shrink(path.join(outputDir(), job.out), info.maxBytes);
      const url = await upload(up.file, info.chunk);
      Object.assign(st, { running: false, stage: 'done', progress: 1, url });
    } catch (e) {
      Object.assign(st, { running: false, stage: 'error', error: e.message });
      if (e.status !== 410) await post(st.token, '/progress', { error: e.message }).catch(() => {});
    } finally { if (up?.temp) fsp.rm(up.file, { force: true }).catch(() => {}); }
  }

  return {
    async handle(req, res, p) {
      if (!p.startsWith('/api/syo/')) return false;
      if (p === '/api/syo/state' && req.method === 'GET') { send(res, 200, st && { ...st, token: undefined }); return true; }
      if (req.method !== 'POST') return false;
      if (req.headers['x-token'] !== token) { send(res, 403, { error: 'Jeton invalide' }); return true; }
      const tok = syoToken('dancing://syo/' + (JSON.parse((await body(req)).toString() || '{}').token || ''));
      if (!tok) throw Error('Lien Show You Osu invalide.');
      if (p === '/api/syo/open') { send(res, 200, await (await call(tok, '')).json()); return true; }
      if (p === '/api/syo/refuse') { await post(tok, '/progress', { error: 'Rendu refusé dans Dancing!.' }).catch(() => {}); send(res, 200, { ok: true }); return true; }
      if (p === '/api/syo/start') {
        if (st?.running || getJob()?.running) throw Error('Un rendu est déjà en cours.');
        st = { token: tok, running: true, stage: 'download', progress: 0 };
        let info; try { info = await (await call(tok, '')).json(); } catch (e) { st = null; throw e; }
        Object.assign(st, { title: info.title, player: info.player, overlay: info.overlay });
        run(info);
        send(res, 202, { ok: true }); return true;
      }
      return false;
    },
  };
}