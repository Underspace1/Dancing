// Publication directe des vidéos sur YouTube et TikTok, depuis l'appli.
// Chaque utilisateur branche SA propre application développeur (gratuite) : Dancing! n'a pas de serveur et ne doit
// jamais embarquer de clé secrète partagée. Connexion OAuth dans le navigateur, retour sur l'adresse locale de l'appli
// (http://127.0.0.1:24070/api/publish/<plateforme>/callback), jetons gardés dans data/publish.json, sur le PC seulement.
// - YouTube : API YouTube Data v3, envoi « resumable » par morceaux de 8 Mo (videos.insert, portée youtube.upload).
//   Tant que le projet Google n'est pas vérifié par Google, YouTube force les vidéos envoyées par l'API en privé.
// - TikTok : Content Posting API, envoi dans la boîte de réception (portée video.upload) : la vidéo arrive dans les
//   brouillons / notifications de l'appli TikTok, où on écrit la légende et on publie.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';

const b64url = b => Buffer.from(b).toString('base64url');
const pkce = () => { const verifier = b64url(randomBytes(48)); return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) }; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const PLATFORMS = {
  youtube: {
    auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
  },
  tiktok: {
    auth: 'https://www.tiktok.com/v2/auth/authorize/', token: 'https://open.tiktokapis.com/v2/oauth/token/',
    scope: 'user.info.basic,video.upload',
  },
};

// ---- titres, descriptions, tags proposés d'après le replay
const MODS_ORDER = ['EZ', 'NF', 'HT', 'HD', 'HR', 'DT', 'NC', 'FL', 'SO', 'RX', 'AP', 'SD', 'PF'];
export function suggest(meta = {}, name = '') {
  const m = { ...fromName(name), ...meta };
  const mods = [...(m.mods || [])].sort((a, b) => MODS_ORDER.indexOf(a) - MODS_ORDER.indexOf(b)).join('');
  const acc = typeof m.acc === 'number' ? ` ${m.acc.toFixed(2)}%` : '';
  const result = m.miss === 0 ? ' FC' : m.miss > 0 ? ` ${m.miss}❌` : '';
  const map = [m.song, m.diff ? `[${m.diff}]` : ''].filter(Boolean).join(' ');
  let title;
  if (m.kind === 'vs' && m.players?.length) title = `${m.players.slice(0, 4).join(' vs ')}${m.players.length > 4 ? ` +${m.players.length - 4}` : ''} | ${map}`;
  else title = `${m.player ? m.player + ' | ' : ''}${map}${mods ? ' +' + mods : ''}${acc}${result}${m.pp ? ` ${Math.round(m.pp)}pp` : ''}`;
  title = title.trim().slice(0, 100) || 'Replay osu!';
  const game = m.game === 'quaver' ? 'Quaver' : m.mode === 3 ? 'osu!mania' : 'osu!';
  const lines = [
    m.kind === 'vs' ? `VS sur ${map} : ${(m.players || []).join(', ')}.` : `${m.player || 'Replay'} sur ${map}${mods ? ' +' + mods : ''}.`,
    '',
    ...(m.kind !== 'vs' && m.acc != null ? [`Précision : ${m.acc.toFixed(2)}%`, ...(m.combo ? [`Combo : ${m.combo}x`] : []), `Miss : ${m.miss ?? '?'}`, ''] : []),
    m.beatmapId ? `Map : https://osu.ppy.sh/b/${m.beatmapId}` : null,
    `Vidéo rendue avec Dancing! (${game}) : https://github.com/Underspace1/Dancing`,
  ].filter(x => x !== null);
  const words = String(m.song || '').split(/\s+-\s+/);
  const tags = [...new Set(['osu', game, m.game === 'quaver' ? 'quaver' : 'osu!', m.player, ...(m.players || []), words[0], words[1], m.diff, mods && '+' + mods, 'replay', 'dancing'].filter(Boolean).map(t => String(t).slice(0, 30)))].slice(0, 15);
  const hashtags = ['#osu', m.game === 'quaver' ? '#quaver' : '#osugame', m.mode === 3 ? '#osumania' : null, '#rhythmgame'].filter(Boolean).join(' ');
  return { title, description: lines.join('\n'), tags, caption: `${title} ${hashtags}`.slice(0, 2200) };
}
// « Joueur - Artiste - Titre - 2026-12-05-10-00-00.mp4 » (noms des rendus Dancing!)
function fromName(name) {
  const base = String(name).replace(/\.(mp4|mkv|mov)$/i, '').replace(/ - \d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/, '').replace(/ \((aperçu|TikTok[^)]*)\)$/i, '');
  if (/^VS /.test(base)) { const [who, ...song] = base.slice(3).split(' - '); return { kind: 'vs', players: who.split(' vs '), song: song.join(' - ') }; }
  const i = base.indexOf(' - '); return i > 0 ? { player: base.slice(0, i), song: base.slice(i + 3) } : { song: base };
}

export function createPublisher({ root, port, outputDir, send, body, token, metaFor, onPublished }) {
  const file = path.join(root, 'data', 'publish.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const write = async d => { await fsp.mkdir(path.dirname(file), { recursive: true }); await fsp.writeFile(file, JSON.stringify(d, null, 2)); };
  const redirect = p => `http://127.0.0.1:${port}/api/publish/${p}/callback`;
  const pending = new Map();
  let job = null;

  const pub = () => {
    const d = read(), one = p => ({ configured: !!(d[p]?.clientId && d[p]?.clientSecret), connected: !!d[p]?.refresh, account: d[p]?.account || '', clientId: d[p]?.clientId || '', redirect: redirect(p) });
    return { youtube: one('youtube'), tiktok: one('tiktok'), job };
  };

  async function form(url, params) {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params), signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw Error(j.error_description || j.error?.message || j.error || `HTTP ${r.status}`);
    return j;
  }
  // Jeton d'accès valide (rafraîchi si besoin).
  async function access(p) {
    const d = read(), c = d[p];
    if (!c?.refresh) throw Error(`Connecte d'abord ton compte ${p === 'youtube' ? 'YouTube' : 'TikTok'}.`);
    if (c.access && c.expires > Date.now() + 60000) return c.access;
    const j = p === 'youtube'
      ? await form(PLATFORMS.youtube.token, { client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refresh, grant_type: 'refresh_token' })
      : await form(PLATFORMS.tiktok.token, { client_key: c.clientId, client_secret: c.clientSecret, refresh_token: c.refresh, grant_type: 'refresh_token' });
    Object.assign(c, { access: j.access_token, expires: Date.now() + (j.expires_in || 3600) * 1000, ...(j.refresh_token ? { refresh: j.refresh_token } : {}) });
    await write(d); return c.access;
  }

  function connectUrl(p) {
    const c = read()[p]; if (!c?.clientId || !c?.clientSecret) throw Error('Renseigne d’abord l’identifiant et la clé secrète de ton application.');
    const state = b64url(randomBytes(16)), { verifier, challenge } = pkce();
    pending.set(state, { p, verifier, at: Date.now() });
    for (const [k, v] of pending) if (Date.now() - v.at > 15 * 60000) pending.delete(k);
    const q = p === 'youtube'
      ? { client_id: c.clientId, redirect_uri: redirect(p), response_type: 'code', scope: PLATFORMS.youtube.scope, access_type: 'offline', prompt: 'consent', state, code_challenge: challenge, code_challenge_method: 'S256' }
      : { client_key: c.clientId, redirect_uri: redirect(p), response_type: 'code', scope: PLATFORMS.tiktok.scope, state, code_challenge: challenge, code_challenge_method: 'S256' };
    return PLATFORMS[p].auth + '?' + new URLSearchParams(q);
  }

  async function callback(p, url) {
    const st = pending.get(url.searchParams.get('state')); pending.delete(url.searchParams.get('state'));
    if (url.searchParams.get('error')) throw Error(url.searchParams.get('error_description') || url.searchParams.get('error'));
    if (!st || st.p !== p) throw Error('Connexion expirée : relance-la depuis Dancing!.');
    const d = read(), c = d[p], code = url.searchParams.get('code');
    const j = p === 'youtube'
      ? await form(PLATFORMS.youtube.token, { code, client_id: c.clientId, client_secret: c.clientSecret, redirect_uri: redirect(p), grant_type: 'authorization_code', code_verifier: st.verifier })
      : await form(PLATFORMS.tiktok.token, { code, client_key: c.clientId, client_secret: c.clientSecret, redirect_uri: redirect(p), grant_type: 'authorization_code', code_verifier: st.verifier });
    if (!j.refresh_token) throw Error('Pas de jeton de rafraîchissement reçu : retire l’accès de Dancing! dans ton compte puis reconnecte-toi.');
    Object.assign(c, { access: j.access_token, refresh: j.refresh_token, expires: Date.now() + (j.expires_in || 3600) * 1000, openId: j.open_id || '' });
    await write(d);
    try { c.account = await accountName(p, j.access_token); await write(d); } catch { }
    return c.account;
  }
  async function accountName(p, tok) {
    if (p === 'youtube') {
      const r = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(10000) });
      return (await r.json()).items?.[0]?.snippet?.title || 'Chaîne YouTube';
    }
    const r = await fetch('https://open.tiktokapis.com/v2/user/info/?fields=display_name', { headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(10000) });
    return (await r.json()).data?.user?.display_name || 'Compte TikTok';
  }

  // ---- envois
  async function readChunk(fd, pos, len) { const b = Buffer.alloc(len); const { bytesRead } = await fd.read(b, 0, len, pos); return b.subarray(0, bytesRead); }
  async function uploadYoutube(f, o, progress) {
    const tok = await access('youtube'), size = (await fsp.stat(f)).size;
    const meta = { snippet: { title: o.title.slice(0, 100), description: String(o.description || '').slice(0, 5000), tags: (o.tags || []).slice(0, 30), categoryId: '20' },
      status: { privacyStatus: ['public', 'unlisted', 'private'].includes(o.privacy) ? o.privacy : 'unlisted', selfDeclaredMadeForKids: false } };
    const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
      method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(size) }, body: JSON.stringify(meta) });
    if (!init.ok) throw Error(await apiError(init));
    const at = init.headers.get('location'); if (!at) throw Error('YouTube n’a pas donné d’adresse d’envoi.');
    const CH = 32 * 256 * 1024, fd = await fsp.open(f, 'r');
    try {
      for (let pos = 0; pos < size;) {
        if (job?.cancel) throw Error('Envoi annulé.');
        const chunk = await readChunk(fd, pos, Math.min(CH, size - pos));
        let r, tries = 0;
        for (;;) {
          try { r = await fetch(at, { method: 'PUT', headers: { authorization: `Bearer ${await access('youtube')}`, 'content-length': String(chunk.length), 'content-range': `bytes ${pos}-${pos + chunk.length - 1}/${size}` }, body: chunk }); }
          catch (e) { if (++tries > 4) throw e; await new Promise(ok => setTimeout(ok, 1500 * tries)); continue; }
          if (r.status >= 500 && ++tries <= 4) { await new Promise(ok => setTimeout(ok, 1500 * tries)); continue; }
          break;
        }
        if (r.status === 308) { const range = r.headers.get('range'); pos = range ? +range.split('-')[1] + 1 : pos + chunk.length; progress(pos / size); continue; }
        if (!r.ok) throw Error(await apiError(r));
        const v = await r.json(); progress(1);
        return { id: v.id, url: `https://youtu.be/${v.id}`, privacy: v.status?.privacyStatus };
      }
      throw Error('Envoi YouTube incomplet.');
    } finally { await fd.close(); }
  }
  async function uploadTiktok(f, o, progress) {
    const tok = await access('tiktok'), size = (await fsp.stat(f)).size;
    if (size > 4 * 1024 ** 3) throw Error('TikTok accepte 4 Go au maximum.');
    // morceaux de 5 à 64 Mo ; une vidéo de moins de 64 Mo part en un seul morceau ; le dernier absorbe le reste
    const chunk = size <= 64 * 1024 * 1024 ? size : 32 * 1024 * 1024, count = Math.floor(size / chunk);
    const init = await fetch('https://open.tiktokapis.com/v2/post/publish/inbox/video/init/', { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunk, total_chunk_count: count } }) });
    const j = await init.json().catch(() => ({}));
    if (!init.ok || (j.error?.code && j.error.code !== 'ok')) throw Error(j.error?.message || `TikTok : HTTP ${init.status}`);
    const { publish_id, upload_url } = j.data || {};
    const fd = await fsp.open(f, 'r');
    try {
      for (let k = 0; k < count; k++) {
        if (job?.cancel) throw Error('Envoi annulé.');
        const start = k * chunk, end = k === count - 1 ? size : start + chunk, b = await readChunk(fd, start, end - start);
        const r = await fetch(upload_url, { method: 'PUT', headers: { 'content-type': 'video/mp4', 'content-length': String(b.length), 'content-range': `bytes ${start}-${end - 1}/${size}` }, body: b });
        if (!r.ok && r.status !== 206) throw Error(`TikTok a refusé un morceau de la vidéo (HTTP ${r.status}).`);
        progress(end / size);
      }
    } finally { await fd.close(); }
    // la vidéo est traitée par TikTok puis envoyée dans la boîte de réception de l'appli
    for (let i = 0; i < 20; i++) {
      await new Promise(ok => setTimeout(ok, 3000));
      const r = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', { method: 'POST', headers: { authorization: `Bearer ${await access('tiktok')}`, 'content-type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ publish_id }) });
      const s = (await r.json().catch(() => ({}))).data?.status;
      if (s === 'FAILED') throw Error('TikTok n’a pas pu traiter la vidéo (format, durée ou taille).');
      if (s === 'SEND_TO_USER_INBOX' || s === 'PUBLISH_COMPLETE') return { id: publish_id, inbox: true };
    }
    return { id: publish_id, inbox: true, pending: true };
  }
  async function apiError(r) {
    const j = await r.json().catch(() => null), e = j?.error, reason = e?.errors?.[0]?.reason;
    if (reason === 'quotaExceeded') return 'Quota YouTube du jour atteint (environ 6 envois par jour avec un projet Google gratuit). Réessaie demain.';
    if (reason === 'uploadLimitExceeded') return 'YouTube : limite d’envois de la chaîne atteinte pour aujourd’hui.';
    return e?.message || `HTTP ${r.status}`;
  }

  function startUpload(o) {
    if (job?.running) throw Error('Un envoi est déjà en cours.');
    if (!['youtube', 'tiktok'].includes(o.platform)) throw Error('Plateforme inconnue.');
    const dir = path.resolve(outputDir()), f = path.resolve(dir, String(o.name || ''));
    if (!f.startsWith(dir + path.sep) || !fs.existsSync(f)) throw Error('Vidéo introuvable.');
    if (o.platform === 'youtube' && !String(o.title || '').trim()) throw Error('Donne un titre à la vidéo.');
    job = { running: true, platform: o.platform, name: o.name, progress: 0, started: Date.now() };
    const progress = v => { job.progress = v; };
    (o.platform === 'youtube' ? uploadYoutube(f, o, progress) : uploadTiktok(f, o, progress))
      .then(r => { Object.assign(job, { running: false, done: true, progress: 1, result: r }); if (o.platform === 'youtube') onPublished?.(o.name, r); })
      .catch(e => Object.assign(job, { running: false, error: e.message }));
  }

  const page = (ok, msg) => `<!doctype html><meta charset="utf-8"><title>Dancing!</title><body style="margin:0;display:grid;place-items:center;height:100vh;background:#0b0b0d;color:#ecebe6;font:16px system-ui,sans-serif;text-align:center"><div><div style="font-size:42px">${ok ? '✓' : '✕'}</div><h2>${esc(msg)}</h2><p style="color:#8d8c86">Tu peux fermer cet onglet et revenir dans Dancing!.</p></div>`;

  return {
    state: pub,
    async handle(req, res, p, url) {
      const cb = p.match(/^\/api\/publish\/(youtube|tiktok)\/callback$/);
      if (cb && req.method === 'GET') {
        try { const who = await callback(cb[1], url); send(res, 200, page(true, `Compte connecté${who ? ' : ' + who : ''}`), 'text/html; charset=utf-8'); }
        catch (e) { send(res, 400, page(false, e.message), 'text/html; charset=utf-8'); }
        return true;
      }
      if (p === '/api/publish/state' && req.method === 'GET') { send(res, 200, pub()); return true; }
      if (req.method !== 'POST' || !p.startsWith('/api/publish/')) return false;
      if (req.headers['x-token'] !== token) { send(res, 403, { error: 'Jeton invalide' }); return true; }
      const input = JSON.parse((await body(req)).toString() || '{}'), pl = input.platform;
      if (p === '/api/publish/suggest') { send(res, 200, suggest(metaFor(input.name), input.name)); return true; }
      if (!['youtube', 'tiktok'].includes(pl) && p !== '/api/publish/cancel') throw Error('Plateforme inconnue.');
      if (p === '/api/publish/config') {
        const id = String(input.clientId || '').trim(), secret = String(input.clientSecret || '').trim();
        if (id.length < 8 || secret.length < 8) throw Error('Identifiant ou clé secrète trop courts.');
        const d = read(); d[pl] = { clientId: id, clientSecret: secret }; await write(d); send(res, 200, pub()); return true;
      }
      if (p === '/api/publish/connect') {
        const u = connectUrl(pl);
        if (process.platform === 'win32') execFile('rundll32', ['url.dll,FileProtocolHandler', u], { windowsHide: true });
        send(res, 200, { url: u }); return true;
      }
      if (p === '/api/publish/disconnect') { const d = read(); if (d[pl]) { delete d[pl].refresh; delete d[pl].access; delete d[pl].account; } await write(d); send(res, 200, pub()); return true; }
      if (p === '/api/publish/forget') { const d = read(); delete d[pl]; await write(d); send(res, 200, pub()); return true; }
      if (p === '/api/publish/upload') { startUpload(input); send(res, 202, pub()); return true; }
      if (p === '/api/publish/cancel') { if (job?.running) job.cancel = true; send(res, 200, pub()); return true; }
      return false;
    },
  };
}
