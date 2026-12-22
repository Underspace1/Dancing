// Partage de presets.
// - Lien : le preset entier (couleurs, overlay, placement des widgets) compressé dans l'adresse même, sans serveur :
//   https://underspace1.github.io/Dancing/p/#<données>  (page qui ouvre dancing://p/<données> ou donne le fichier),
//   ou directement dancing://p/<données>. Les widgets perso (fichiers HTML) ne tiennent pas dans un lien.
// - Fichier .dancing : le même preset + les fichiers des widgets tosu utilisés (importés, créés, du catalogue).
// Un clic sur un lien dancing:// ou un double-clic sur un .dancing passe par open-link.mjs (déclaré dans le registre de
// Windows, sans droits admin) qui dépose la demande dans data/inbox ; l'appli la récupère et propose d'importer.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { syoToken } from './syo.mjs';

export const SHARE_PAGE = 'https://underspace1.github.io/Dancing/p/';
export const PRESET_EXT = '.dancing';
const MAX_WIDGET = 12 * 1024 * 1024, MAX_FILE = 40 * 1024 * 1024, MAX_FILES = 400;
const KEEP_OUT = /^Replay HUD/;
const safeName = n => String(n || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/^\.+/, '').trim().slice(0, 80);

// ---- preset <-> lien
// Contenu partagé : nom, auteur, description, hud, widgets (tosu), réglages mania. Rien de personnel (pseudo, rang, avatar).
export function cleanPreset(p = {}) {
  const hud = { ...(p.hud || {}) };
  for (const k of ['countryRank', 'globalRank', 'country', 'avatarPath', 'showFlag']) delete hud[k];
  const out = { name: String(p.name || 'Preset partagé').slice(0, 60), author: String(p.author || '').slice(0, 40), desc: String(p.desc || '').slice(0, 200), hud,
    tosu: (Array.isArray(p.tosu) ? p.tosu : []).slice(0, 40).map(w => ({ ...w, folder: safeName(w.folder) })).filter(w => w.folder) };
  if (p.mania && typeof p.mania === 'object') out.mania = p.mania;
  return out;
}
export function encodeLink(preset) {
  const data = zlib.deflateRawSync(Buffer.from(JSON.stringify({ v: 1, ...cleanPreset(preset) })), { level: 9 }).toString('base64url');
  return { data, web: SHARE_PAGE + '#' + data, app: 'dancing://p/' + data };
}
// Accepte un lien web, un lien dancing:// ou les données seules.
export function decodeLink(link) {
  const s = String(link || '').trim();
  const data = (s.match(/#([\w-]+)\s*$/) || s.match(/^dancing:\/*(?:p|preset)\/([\w-]+)/i) || s.match(/^([\w-]{16,})$/) || [])[1];
  if (!data) throw Error('Ce lien n’est pas un lien de preset Dancing!.');
  let obj; try { obj = JSON.parse(zlib.inflateRawSync(Buffer.from(data, 'base64url'), { maxOutputLength: 4 << 20 }).toString()); } catch { throw Error('Lien de preset abîmé (coupé pendant le copier-coller ?).'); }
  return cleanPreset(obj);
}

// ---- fichier .dancing
async function readWidget(dir) {
  const files = {}; let size = 0, n = 0;
  async function walk(d, rel) {
    for (const e of await fsp.readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name), r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { if (!/^(node_modules|\.git)$/.test(e.name)) await walk(p, r); continue; }
      if (!e.isFile()) continue;
      const st = await fsp.stat(p); size += st.size; n++;
      if (size > MAX_WIDGET || n > MAX_FILES) throw Error('trop lourd');
      files[r] = (await fsp.readFile(p)).toString('base64');
    }
  }
  await walk(dir, '');
  return files;
}
export async function packFile(preset, staticDir, isNative = () => false) {
  const p = cleanPreset(preset), widgets = {}, skipped = [];
  for (const folder of [...new Set(p.tosu.map(w => w.folder))]) {
    if (isNative(folder) || KEEP_OUT.test(folder)) continue;
    const dir = path.join(staticDir, folder);
    if (!fs.existsSync(path.join(dir, 'index.html'))) { skipped.push(folder); continue; }
    try { widgets[folder] = await readWidget(dir); } catch { skipped.push(folder); }
  }
  return { file: { dancing: 'preset', v: 1, created: new Date().toISOString(), preset: p, widgets }, skipped };
}
const insideDir = (base, rel) => { const f = path.resolve(base, rel); return f.startsWith(path.resolve(base) + path.sep) ? f : null; };
// Écrit les widgets du fichier dans tosu/static (un widget déjà présent sous le même nom est gardé tel quel).
export async function unpackFile(obj, staticDir) {
  if (!obj || obj.dancing !== 'preset' || !obj.preset) throw Error('Ce fichier n’est pas un preset Dancing! (.dancing).');
  const preset = cleanPreset(obj.preset), added = [], kept = [];
  for (const [name, files] of Object.entries(obj.widgets || {})) {
    const folder = safeName(name); if (!folder || KEEP_OUT.test(folder) || !files || typeof files !== 'object') continue;
    const dir = path.join(staticDir, folder);
    if (fs.existsSync(path.join(dir, 'index.html'))) { kept.push(folder); continue; }
    const entries = Object.entries(files).slice(0, MAX_FILES);
    if (!entries.some(([r]) => r === 'index.html')) continue;
    await fsp.mkdir(dir, { recursive: true });
    for (const [rel, b64] of entries) {
      const f = insideDir(dir, rel); if (!f || typeof b64 !== 'string') continue;
      await fsp.mkdir(path.dirname(f), { recursive: true }); await fsp.writeFile(f, Buffer.from(b64, 'base64'));
    }
    added.push(folder);
  }
  return { preset, added, kept };
}

// ---- liens dancing:// et fichiers .dancing (Windows, HKCU : pas besoin de droits admin)
export function registerProtocol(root, nodeExe) {
  if (process.platform !== 'win32') return;
  const cmd = `"${nodeExe}" "${path.join(root, 'open-link.mjs')}" "%1"`;
  const keys = [
    ['HKCU\\Software\\Classes\\dancing', '/ve', 'URL:Dancing! preset'], ['HKCU\\Software\\Classes\\dancing', '/v', 'URL Protocol', ''],
    ['HKCU\\Software\\Classes\\dancing\\shell\\open\\command', '/ve', cmd],
    ['HKCU\\Software\\Classes\\.dancing', '/ve', 'Dancing.Preset'], ['HKCU\\Software\\Classes\\Dancing.Preset', '/ve', 'Preset Dancing!'],
    ['HKCU\\Software\\Classes\\Dancing.Preset\\shell\\open\\command', '/ve', cmd],
  ];
  for (const k of keys) {
    const args = k[1] === '/ve' ? ['add', k[0], '/ve', '/d', k[2], '/f'] : ['add', k[0], '/v', k[2], '/d', k[3], '/f'];
    execFile('reg', args, { windowsHide: true }, () => {});
  }
}

export function createShare({ root, tosuDir, outputDir, token, send, body, isNative }) {
  const inbox = path.join(root, 'data', 'inbox'), staticDir = () => path.join(tosuDir(), 'static');
  const readInput = async (buf, name = '') => {
    const s = buf.toString('utf8').replace(/^﻿/, '').trim();
    if (s.startsWith('{')) { let o; try { o = JSON.parse(s); } catch { throw Error('Fichier .dancing illisible.'); } return unpackFile(o, staticDir()); }
    if (/\.dancing$/i.test(name)) throw Error('Fichier .dancing illisible.');
    if (syoToken(s)) return { syo: syoToken(s) };   // rendu demandé depuis Show You Osu
    return { preset: decodeLink(s), added: [], kept: [] };
  };
  return {
    async handle(req, res, p) {
      if (p === '/api/share/inbox' && req.method === 'GET') {
        // demandes déposées par open-link.mjs (lien cliqué, fichier ouvert), lues une seule fois
        const out = [];
        let names = []; try { names = (await fsp.readdir(inbox)).sort(); } catch { }
        for (const n of names) {
          const f = path.join(inbox, n);
          try { const buf = await fsp.readFile(f); await fsp.rm(f, { force: true }); out.push({ name: n, ...await readInput(buf, n) }); }
          catch (e) { await fsp.rm(f, { force: true }); out.push({ name: n, error: e.message }); }
        }
        send(res, 200, out); return true;
      }
      if (req.method !== 'POST' || !p.startsWith('/api/share/')) return false;
      if (req.headers['x-token'] !== token) { send(res, 403, { error: 'Jeton invalide' }); return true; }
      if (p === '/api/share/import') {
        const name = decodeURIComponent(req.headers['x-name'] || '');
        send(res, 200, await readInput(await body(req, MAX_FILE), name)); return true;
      }
      const input = JSON.parse((await body(req)).toString() || '{}');
      if (p === '/api/share/link') { send(res, 200, encodeLink(input.preset)); return true; }
      if (p === '/api/share/export') {
        const { file, skipped } = await packFile(input.preset, staticDir(), isNative);
        const dir = path.join(outputDir(), 'Presets'); await fsp.mkdir(dir, { recursive: true });
        let base = safeName(file.preset.name) || 'Preset', out = path.join(dir, base + PRESET_EXT), k = 2;
        while (fs.existsSync(out)) out = path.join(dir, `${base} (${k++})${PRESET_EXT}`);
        await fsp.writeFile(out, JSON.stringify(file));
        if (input.reveal !== false && process.platform === 'win32') execFile('explorer', ['/select,', out]);
        send(res, 200, { file: out, name: path.basename(out), widgets: Object.keys(file.widgets), skipped, size: fs.statSync(out).size, ...encodeLink(input.preset) }); return true;
      }
      return false;
    },
  };
}
