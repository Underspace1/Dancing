// Overlay en jeu (tosu) : liste des overlays installés, disposition en jeu, réglages de chaque overlay, import,
// activation de l'overlay en jeu de tosu et (re)démarrage de tosu.
// Formats repris de tosu :
//   - tosu.env : ENABLE_INGAME_OVERLAY=true, INGAME_OVERLAY_KEYBIND (Control + Shift + Space par défaut) ;
//   - settings/__ingame__.values.json : { ingame_profile, obs_profile, profiles: [{ id, name, overlays: [...] }] },
//     chaque overlay : { _enabled, _settings, id, folderName, url, width, height, top, left, scale, z_index } ;
//   - static/<overlay>/settings.json : liste de réglages { uniqueID, type, title, description, options, value } ;
//   - settings/<overlay>.values.json : { uniqueID: valeur }.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { BOX, PART_PAD } from './web/hud.js';

const PROFILE = { id: 'dancing', name: 'Dancing!' };
const TOURNEY = 'Replay HUD 2';                      // l'overlay tournoi de Dancing!, installé par installTosu()
// L'overlay tournoi en éléments séparés, déplaçables et redimensionnables un par un dans le jeu
export const PART_PREFIX = 'Dancing! Tournoi - ';
export const TOURNEY_PARTS = { top: 'Bandeau', bottom: 'Combo et pp', hiterror: 'Erreurs', board: 'Classement', graph: 'Graphe', keys: 'Touches' };
const partOf = folder => Object.keys(TOURNEY_PARTS).find(k => PART_PREFIX + TOURNEY_PARTS[k] === folder) || null;
const TYPES = new Set(['text', 'color', 'number', 'checkbox', 'options', 'textarea', 'password', 'header']);

// reg.exe de Windows : sortie texte, ou null en cas d'échec
const regRun = args => new Promise(ok => execFile('reg', args, { windowsHide: true, timeout: 5000 }, (e, out) => ok(e ? null : String(out))));

export function createIngame(ctx) {
  const { tosuDir, readJSON, send, body, token, metadata, unzip, installTosu, startTosu, stopTosu, tosuRunning, osuExes = () => [], reg = regRun, platform = process.platform } = ctx;

  // ---------- carte graphique ----------
  // L'overlay en jeu de tosu partage une texture GPU avec osu! : si les deux tournent sur des cartes différentes (PC portable
  // avec puce intégrée + carte dédiée), l'ouverture échoue (« opening NT shared texture », 0x80070057) et rien ne s'affiche.
  // On met osu! et l'overlay sur la carte « haute performance » (réglage de Windows : Paramètres > Affichage > Graphiques).
  const GPU_KEY = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences';
  function overlayExes() {
    const dir = path.join(tosuDir(), 'game-overlay');
    try { return fs.readdirSync(dir).filter(n => /\.exe$/i.test(n) && !/uninstall|crashpad|squirrel/i.test(n)).map(n => path.join(dir, n)); } catch { return []; }
  }
  async function sameGpu() {
    if (platform !== 'win32') return { changed: [], exes: [] };
    const exes = [...new Set([...overlayExes(), ...osuExes()].filter(f => fs.existsSync(f)))], changed = [];
    for (const exe of exes) {
      const cur = await reg(['query', GPU_KEY, '/v', exe]);
      if (/GpuPreference=2;/.test(cur)) continue;
      const ok = await reg(['add', GPU_KEY, '/v', exe, '/t', 'REG_SZ', '/d', 'GpuPreference=2;', '/f']);
      if (ok !== null) changed.push(path.basename(exe));
    }
    return { changed, exes: exes.map(e => path.basename(e)) };
  }
  const staticDir = () => path.join(tosuDir(), 'static');
  const settingsDir = () => path.join(tosuDir(), 'settings');
  const envFile = () => path.join(tosuDir(), 'tosu.env');
  const layoutFile = () => path.join(settingsDir(), '__ingame__.values.json');
  const port = () => Number(readEnv().SERVER_PORT) || 24050;

  // ---------- tosu.env ----------
  function readEnv() {
    const out = {}; let txt = ''; try { txt = fs.readFileSync(envFile(), 'utf8'); } catch { }
    for (const line of txt.split(/\r?\n/)) { const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m) out[m[1]] = m[2]; }
    return out;
  }
  // Modifie une clé de tosu.env sans toucher aux autres lignes ; renvoie true si le fichier a changé.
  function setEnv(key, value) {
    let txt = ''; try { txt = fs.readFileSync(envFile(), 'utf8'); } catch { }
    const re = new RegExp(`^\\s*${key}\\s*=.*$`, 'm'), line = `${key}=${value}`;
    if (re.test(txt)) { if (txt.match(re)[0].trim() === line) return false; txt = txt.replace(re, line); }
    else txt = (txt && !txt.endsWith('\n') ? txt + '\n' : txt) + line + '\n';
    fs.mkdirSync(tosuDir(), { recursive: true }); fs.writeFileSync(envFile(), txt); return true;
  }

  // ---------- overlays installés ----------
  const safeFolder = f => typeof f === 'string' && f && path.basename(f) === f && f !== '.' && f !== '..' && !/[\\/]/.test(f);
  function schema(folder) {
    const defs = readJSON(path.join(staticDir(), folder, 'settings.json'));
    return Array.isArray(defs) ? defs.filter(d => d && TYPES.has(d.type) && (d.type === 'header' || d.uniqueID)) : [];
  }
  function values(folder) {
    const out = {}; for (const d of schema(folder)) if (d.uniqueID) out[d.uniqueID] = d.value;
    return Object.assign(out, readJSON(path.join(settingsDir(), `${folder}.values.json`)) || {});
  }
  function overlays() {
    let dirs = []; try { dirs = fs.readdirSync(staticDir(), { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.') && fs.existsSync(path.join(staticDir(), d.name, 'index.html'))).map(d => d.name); } catch { }
    return dirs.map(folder => {
      const m = metadata(folder), s = schema(folder);
      return { folder, name: m.name, author: m.author, version: m.version, w: m.w, h: m.h, tourney: folder === TOURNEY || !!partOf(folder), part: partOf(folder), pos: partOf(folder) ? [Math.max(0, BOX[partOf(folder)][0] - PART_PAD(partOf(folder))[0]), Math.max(0, BOX[partOf(folder)][1] - PART_PAD(partOf(folder))[1])] : null, settings: s, values: s.length ? values(folder) : {},
        preview: `/tosu/${encodeURIComponent(folder)}/` };
    }).sort((a, b) => (b.tourney - a.tourney) || a.name.localeCompare(b.name, 'fr'));
  }

  // ---------- disposition en jeu (profil « Dancing! » dans le fichier de tosu, les autres profils sont gardés) ----------
  // Coordonnées : l'éditeur de Dancing! travaille sur un écran de référence 1920×1080 ; tosu, en pixels de la fenêtre du jeu.
  // On convertit avec la taille de l'écran du joueur (envoyée par l'appli, gardée dans le profil : dancing_screen).
  // Les overlays masqués restent hors de la liste de tosu (dancing_hidden) : tosu réactive tout ce qu'il trouve au chargement.
  const REF = [1920, 1080];
  function profileOf(all) { return (all.profiles || []).find(x => x.id === PROFILE.id); }
  function layout() {
    const p = profileOf(readJSON(layoutFile()) || {}), [sw, sh] = validScreen(p?.dancing_screen) || REF, fx = sw / REF[0], fy = sh / REF[1], k = Math.min(fx, fy);
    const shown = (p?.overlays || []).map(o => o.folderName === TOURNEY ? { folder: TOURNEY, left: 0, top: 0, width: 1920, height: 1080, scale: 1, z: o.z_index ?? 1, enabled: true }
      : { folder: o.folderName, left: Math.round(o.left / fx), top: Math.round(o.top / fy), width: o.width, height: o.height, scale: +((o.scale ?? 1) / k).toFixed(3), z: o.z_index ?? 1, enabled: true });
    const hidden = (Array.isArray(p?.dancing_hidden) ? p.dancing_hidden : []).filter(o => o && safeFolder(o.folder) && !shown.some(x => x.folder === o.folder)).map(o => ({ ...o, enabled: false }));
    return [...shown, ...hidden];
  }
  const validScreen = v => Array.isArray(v) && v[0] >= 320 && v[1] >= 240 && v[0] <= 15360 && v[1] <= 8640 ? [Math.round(v[0]), Math.round(v[1])] : null;
  function saveLayout(list, screen) {
    const all = readJSON(layoutFile()) || {}, have = new Set(overlays().map(o => o.folder)), num = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+v) ? +v : d));
    const [sw, sh] = validScreen(screen) || validScreen(profileOf(all)?.dancing_screen) || REF, fx = sw / REF[0], fy = sh / REF[1], k = Math.min(fx, fy);
    // un overlay n'est placé qu'une fois ; l'overlay tournoi complet et ses éléments séparés s'excluent (sinon tout est en double)
    const seen = new Set(), raw = (Array.isArray(list) ? list : []).filter(o => safeFolder(o.folder) && have.has(o.folder) && !seen.has(o.folder) && seen.add(o.folder)).slice(0, 40);
    const clean = raw.some(o => partOf(o.folder) && o.enabled !== false) ? raw.filter(o => o.folder !== TOURNEY) : raw;
    const ref = clean.map(o => ({ folder: o.folder, enabled: o.enabled !== false,
      width: Math.round(num(o.width, 400, 10, 7680)), height: Math.round(num(o.height, 200, 10, 4320)),
      left: Math.round(num(o.left, 0, 0, 7680)), top: Math.round(num(o.top, 0, 0, 4320)), scale: +num(o.scale, 1, .1, 5).toFixed(3), z: Math.round(num(o.z, 1, 0, 999)) }));
    const items = ref.filter(o => o.enabled).map((o, i) => ({
      _enabled: true, _settings: schema(o.folder).length > 0, id: i + 1, folderName: o.folder,
      url: `http://127.0.0.1:${port()}/${encodeURI(o.folder)}`,
      ...(o.folder === TOURNEY ? { width: sw, height: sh, left: 0, top: 0, scale: 1 }   // plein écran, la page se cale sur l'écran
        : { width: o.width, height: o.height, left: Math.round(o.left * fx), top: Math.round(o.top * fy), scale: +(o.scale * k).toFixed(3) }),
      z_index: o.z,
    }));
    const profiles = (Array.isArray(all.profiles) ? all.profiles : []).filter(p => p.id !== PROFILE.id);
    const prof = { ...PROFILE, overlays: items, dancing_screen: [sw, sh], dancing_hidden: ref.filter(o => !o.enabled).map(({ enabled, ...o }) => o) };
    profiles.push(prof);
    const next = { obs_profile: all.obs_profile || 'default', ...all, ingame_profile: PROFILE.id, profiles };
    const text = JSON.stringify(next, null, 2);
    if (text !== JSON.stringify(all, null, 2)) {
      fs.mkdirSync(settingsDir(), { recursive: true }); fs.writeFileSync(layoutFile(), text);
      live(next);
    }
    return layout();
  }
  // Synchro en direct avec tosu : même commande que son éditeur en jeu (saveSettings), tosu l'applique tout de suite à l'overlay en jeu
  let sock = null, pending = null;
  function live(settings) {
    if (typeof WebSocket !== 'function' || ctx.live === false) return;
    pending = 'saveSettings:__ingame__:' + JSON.stringify(settings);
    if (sock?.readyState === 1) { sock.send(pending); pending = null; return; }
    if (sock) return;   // connexion en cours : le dernier état part à l'ouverture
    try {
      sock = new WebSocket(`ws://127.0.0.1:${port()}/websocket/commands?l=__ingame__`);
      sock.onopen = () => { if (pending) sock.send(pending); pending = null; };
      sock.onclose = sock.onerror = () => { try { sock?.close(); } catch { } sock = null; };
      sock.onmessage = () => { };
    } catch { sock = null; }
  }

  // ---------- réglages d'un overlay (même règles de conversion que tosu) ----------
  function saveValues(folder, input) {
    if (!safeFolder(folder) || !fs.existsSync(path.join(staticDir(), folder))) throw Error('Overlay introuvable.');
    const defs = schema(folder), cur = values(folder);
    for (const d of defs) {
      if (!d.uniqueID || !(d.uniqueID in (input || {}))) continue;
      const v = input[d.uniqueID];
      cur[d.uniqueID] = d.type === 'number' ? (isNaN(+v) ? 0 : +v) : d.type === 'checkbox' ? (v === true || v === 'true') : String(v ?? '');
    }
    fs.mkdirSync(settingsDir(), { recursive: true }); fs.writeFileSync(path.join(settingsDir(), `${folder}.values.json`), JSON.stringify(cur, null, 2));
    return cur;
  }

  // ---------- import d'un overlay (.zip) ----------
  async function importZip(buf, name) {
    if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw Error('Ce fichier n’est pas une archive .zip.');
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'dancing-overlay-'));
    try {
      const zip = path.join(tmp, 'o.zip'), out = path.join(tmp, 'x'); await fsp.writeFile(zip, buf); await unzip(zip, out);
      const items = (await fsp.readdir(out, { withFileTypes: true })).filter(d => !d.name.startsWith('__MACOSX'));
      const src = items.length === 1 && items[0].isDirectory() ? path.join(out, items[0].name) : out;
      if (!fs.existsSync(path.join(src, 'index.html'))) throw Error('L’overlay doit contenir un fichier index.html.');
      const base = (items.length === 1 && items[0].isDirectory() ? items[0].name : String(name || 'Overlay').replace(/\.zip$/i, '')).replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 60) || 'Overlay';
      let folder = base, k = 2; while (fs.existsSync(path.join(staticDir(), folder))) folder = `${base} (${k++})`;
      if (!fs.existsSync(path.join(src, 'metadata.txt'))) await fsp.writeFile(path.join(src, 'metadata.txt'), `Usecase: ingame, obs-overlay\nName: ${folder}\nVersion: 1.0\nResolution: 1920x1080\n`);
      await fsp.mkdir(staticDir(), { recursive: true }); await fsp.cp(src, path.join(staticDir(), folder), { recursive: true });
      return folder;
    } finally { await fsp.rm(tmp, { recursive: true, force: true }); }
  }

  function state() {
    const env = readEnv();
    return { overlays: overlays(), layout: layout(), enabled: String(env.ENABLE_INGAME_OVERLAY).toLowerCase() === 'true',
      keybind: env.INGAME_OVERLAY_KEYBIND || 'Control + Shift + Space', running: tosuRunning(), tosu: fs.existsSync(path.join(tosuDir(), 'tosu.exe')), port: port() };
  }

  return {
    sameGpu, saveLayout,
    async handle(req, res, p) {
      if (!p.startsWith('/api/ingame')) return false;
      if (req.method === 'GET' && p === '/api/ingame') {
        // installation d'avant les éléments séparés : on les ajoute
        if (fs.existsSync(path.join(staticDir(), TOURNEY)) && !fs.existsSync(path.join(staticDir(), PART_PREFIX + TOURNEY_PARTS.board))) try { installTosu(); } catch { }
        // disposition d'une version précédente : doublons retirés, overlay complet remis en plein écran
        try { if (layout().length) saveLayout(layout()); } catch { }
        send(res, 200, state()); return true;
      }
      if (req.method !== 'POST') return false;
      if (req.headers['x-token'] !== token) { send(res, 403, { error: 'Jeton invalide' }); return true; }
      if (p === '/api/ingame/import') {
        const folder = await importZip(await body(req, 60e6), decodeURIComponent(req.headers['x-name'] || ''));
        send(res, 200, { folder, ...state() }); return true;
      }
      const input = JSON.parse((await body(req)).toString() || '{}');
      if (p === '/api/ingame/layout') { saveLayout(input.layout, input.screen); send(res, 200, input.live ? { ok: true } : state()); return true; }
      if (p === '/api/ingame/values') { send(res, 200, { values: saveValues(input.folder, input.values) }); return true; }
      if (p === '/api/ingame/tourney') { installTosu(); send(res, 200, state()); return true; }   // (ré)installe l'overlay tournoi avec le style actuel
      if (p === '/api/ingame/launch') {
        if (!fs.existsSync(path.join(tosuDir(), 'tosu.exe'))) throw Error('tosu est introuvable : réinstalle Dancing!.');
        installTosu();
        saveLayout(input.layout || layout(), input.screen);
        const changed = setEnv('ENABLE_INGAME_OVERLAY', 'true') | setEnv('OPEN_DASHBOARD_ON_STARTUP', 'false') | setEnv('ENABLE_KEY_OVERLAY', 'true');   // touches : lues par tosu seulement si activé
        if (changed && tosuRunning()) await stopTosu();    // tosu ne relit tosu.env qu'au démarrage
        const gpu = await sameGpu().catch(() => ({ changed: [], exes: [] }));
        if (gpu.changed.some(n => !/^osu!/i.test(n)) && tosuRunning()) await stopTosu();   // l'overlay relit le réglage à son lancement
        startTosu();
        send(res, 200, { ...state(), running: true, restarted: !!changed, gpu }); return true;
      }
      if (p === '/api/ingame/stop') { await stopTosu(); send(res, 200, { ...state(), running: false }); return true; }
      return false;
    },
  };
}
