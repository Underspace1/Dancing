// Compte osu! de l'utilisateur (OAuth officiel « Se connecter avec osu! ») : ses derniers et meilleurs scores, et le
// téléchargement de leurs replays dans data/replays pour en faire une vidéo.
// L'application OAuth est celle déjà utilisée pour le classement (ID client et clé secrète de danser) ; son URL de rappel
// doit être http://127.0.0.1:24070/api/osu/callback. Jetons gardés dans data/osu-user.json, sur le PC seulement.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';

const BASE = () => process.env.DANCING_OSU_BASE || 'https://osu.ppy.sh';
const MODE_NAME = ['osu', 'taiko', 'fruits', 'mania'], MODE_FILE = ['Osu', 'Taiko', 'CatchTheBeat', 'OsuMania'];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safe = s => String(s || '').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80);

// Score de l'API (ancien ou nouveau format) -> forme utilisée par l'appli
export function normScore(s = {}) {
  const st = s.statistics || {}, mode = s.ruleset_id ?? s.mode_int ?? MODE_NAME.indexOf(s.mode === 'fruits' ? 'fruits' : s.mode) ?? 0;
  return {
    id: s.id, legacyId: s.legacy_score_id || s.best_id || null, mode: mode >= 0 ? mode : 0,
    replay: !!(s.has_replay ?? s.replay), pp: s.pp ?? 0, acc: (s.accuracy ?? 0) * 100, combo: s.max_combo ?? 0, rank: s.rank || '',
    mods: (s.mods || []).map(m => (typeof m === 'string' ? m : m.acronym)).filter(m => m && m !== 'CL'),
    score: s.legacy_total_score || s.total_score || s.score || 0, date: s.ended_at || s.created_at || '',
    n300: st.great ?? st.count_300 ?? 0, n100: st.ok ?? st.count_100 ?? 0, n50: st.meh ?? st.count_50 ?? 0, miss: st.miss ?? st.count_miss ?? 0,
    beatmapId: s.beatmap?.id ?? s.beatmap_id, setId: s.beatmapset?.id ?? s.beatmap?.beatmapset_id, title: s.beatmapset?.title || '', artist: s.beatmapset?.artist || '',
    version: s.beatmap?.version || '', stars: s.beatmap?.difficulty_rating ?? 0, maxCombo: s.beatmap?.max_combo ?? null,
    cover: s.beatmapset?.covers?.['list@2x'] || s.beatmapset?.covers?.list || '', player: s.user?.username || '',
  };
}

export function createOsuAccount({ root, port, send, body, token, creds, onReplay }) {
  const file = path.join(root, 'data', 'osu-user.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const write = async d => { await fsp.mkdir(path.dirname(file), { recursive: true }); await fsp.writeFile(file, JSON.stringify(d, null, 2)); };
  const redirect = () => `http://127.0.0.1:${port}/api/osu/callback`;
  const states = new Set();

  const pub = () => { const d = read(), c = creds(); return { configured: !!(c.id && c.secret), connected: !!d.refresh, user: d.user || null, redirect: redirect() }; };
  async function tokenReq(params) {
    const c = creds(); if (!c.id || !c.secret) throw Error('Ajoute d’abord l’ID client et la clé secrète de ton application osu!.');
    const r = await fetch(BASE() + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...params }), signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw Error(j.error_description || j.message || j.error || `osu! a refusé la connexion (HTTP ${r.status}).`);
    return j;
  }
  async function access() {
    const d = read(); if (!d.refresh) throw Error('Connecte d’abord ton compte osu!.');
    if (d.access && d.exp > Date.now() + 60000) return d.access;
    const j = await tokenReq({ grant_type: 'refresh_token', refresh_token: d.refresh });
    Object.assign(d, { access: j.access_token, refresh: j.refresh_token || d.refresh, exp: Date.now() + (j.expires_in || 86400) * 1000 }); await write(d);
    return d.access;
  }
  async function apiGet(p, raw = false) {
    const r = await fetch(BASE() + '/api/v2' + p, { headers: { authorization: `Bearer ${await access()}`, accept: raw ? '*/*' : 'application/json', 'x-api-version': '20240529' }, signal: AbortSignal.timeout(30000) });
    if (r.status === 401) { const d = read(); delete d.access; await write(d); }
    if (!r.ok) { const e = Error(r.status === 404 ? 'introuvable' : `osu! : HTTP ${r.status}`); e.status = r.status; throw e; }
    return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
  }

  function loginUrl() {
    const c = creds(); if (!c.id || !c.secret) throw Error('Ajoute d’abord l’ID client et la clé secrète de ton application osu!.');
    const state = randomBytes(16).toString('base64url'); states.add(state);
    return BASE() + '/oauth/authorize?' + new URLSearchParams({ client_id: c.id, redirect_uri: redirect(), response_type: 'code', scope: 'identify public', state });
  }
  async function callback(url) {
    if (url.searchParams.get('error')) throw Error(url.searchParams.get('error_description') || url.searchParams.get('error'));
    const state = url.searchParams.get('state'); if (!states.has(state)) throw Error('Demande de connexion expirée : recommence depuis Dancing!.');
    states.delete(state);
    const j = await tokenReq({ grant_type: 'authorization_code', code: url.searchParams.get('code') || '', redirect_uri: redirect() });
    await write({ access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 86400) * 1000 });
    const me = await apiGet('/me');
    const d = read(); d.user = { id: me.id, username: me.username, avatar: me.avatar_url, country: me.country_code, mode: me.playmode || 'osu', rank: me.statistics?.global_rank ?? null, countryRank: me.statistics?.country_rank ?? null, pp: me.statistics?.pp ?? null };
    await write(d); return d.user;
  }
  async function scores(type, mode) {
    const d = read(); if (!d.user) throw Error('Connecte d’abord ton compte osu!.');
    const m = MODE_NAME.includes(mode) ? mode : d.user.mode || 'osu';
    const list = await apiGet(`/users/${d.user.id}/scores/${type === 'best' ? 'best' : 'recent'}?mode=${m}&limit=50${type === 'best' ? '' : '&include_fails=0'}`);
    return list.map(s => ({ ...normScore(s), player: s.user?.username || d.user.username }));
  }
  // Replay d'un score -> data/replays/<Joueur - Artiste - Titre [Diff] (date) Mode>.osr
  async function replay(s) {
    let buf;
    try { buf = await apiGet(`/scores/${encodeURIComponent(s.id)}/download`, true); }
    catch (e) { if (!s.legacyId) throw e; buf = await apiGet(`/scores/${MODE_NAME[s.mode] || 'osu'}/${encodeURIComponent(s.legacyId)}/download`, true); }
    if (!buf?.length || buf[0] > 3) throw Error('osu! n’a pas de replay pour ce score (seuls les scores bien classés gardent leur replay en ligne).');
    const dir = path.join(root, 'data', 'replays'); await fsp.mkdir(dir, { recursive: true });
    const name = `${safe(s.player || read().user?.username || 'Joueur')} - ${safe(s.artist)} - ${safe(s.title)} [${safe(s.version)}] (${String(s.date || new Date().toISOString()).slice(0, 10)}) ${MODE_FILE[s.mode] || 'Osu'}.osr`;
    const f = path.join(dir, name); await fsp.writeFile(f, buf);
    onReplay?.(f, s);
    return { file: f, id: Buffer.from(f).toString('base64url'), name };
  }

  const page = (title, msg, ok) => `<!doctype html><meta charset="utf-8"><title>Dancing!</title><body style="font:16px system-ui;background:#0b0b0e;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center;max-width:460px"><h1 style="color:${ok ? '#ff66ab' : '#ff7a85'}">${esc(title)}</h1><p>${esc(msg)}</p></div>`;
  return {
    state: pub,
    async handle(req, res, p, url) {
      if (!p.startsWith('/api/osu/')) return false;
      if (req.method === 'GET') {
        if (p === '/api/osu/me') { send(res, 200, pub()); return true; }
        if (p === '/api/osu/callback') {
          try { const u = await callback(url); res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(page('Compte osu! connecté', `Bienvenue ${u.username} ! Tu peux fermer cette page et revenir dans Dancing!.`, true)); }
          catch (e) { res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' }); res.end(page('Connexion impossible', e.message)); }
          return true;
        }
        if (p === '/api/osu/scores') { send(res, 200, await scores(url.searchParams.get('type'), url.searchParams.get('mode'))); return true; }
        return false;
      }
      if (req.method !== 'POST') return false;
      if (req.headers['x-token'] !== token) { send(res, 403, { error: 'Jeton invalide' }); return true; }
      const input = JSON.parse((await body(req, 1e5)).toString() || '{}');
      if (p === '/api/osu/login') {
        const u = loginUrl();
        if (process.platform === 'win32') execFile('rundll32', ['url.dll,FileProtocolHandler', u], { windowsHide: true });
        send(res, 200, { url: u }); return true;
      }
      if (p === '/api/osu/logout') { await write({}); send(res, 200, pub()); return true; }
      if (p === '/api/osu/replay') { send(res, 200, await replay(input.score || {})); return true; }
      return false;
    },
  };
}
