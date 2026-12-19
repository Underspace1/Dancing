// Détection automatique des dossiers osu! (configuration et premier lancement).
// - osu! stable : registre de Windows (association des .osz et du lien osu://), emplacements habituels sur tous les
//   disques, puis lecture de osu!.<pseudo>.cfg pour un dossier de maps déplacé (BeatmapDirectory).
// - osu! lazer : dossier de données (%APPDATA%\osu ou celui choisi dans lazer, storage.ini → FullPath) et ses replays
//   exportés. lazer range maps et skins dans une base avec des fichiers renommés : danser ne peut pas les lire, on
//   reprend donc les dossiers de stable quand il est encore installé.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const isDir = d => { try { return !!d && fs.statSync(d).isDirectory(); } catch { return false; } };
const isFile = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const regQuery = key => new Promise(ok => execFile('reg', ['query', key, '/ve'], { windowsHide: true, timeout: 4000 }, (e, out) => ok(e ? '' : String(out))));

// osu!.exe d'après le registre (association des fichiers .osz, protocole osu://)
async function fromRegistry(query) {
  const out = [];
  for (const key of ['HKCR\\osustable.File.osz\\Shell\\Open\\Command', 'HKCR\\osu\\shell\\open\\command', 'HKCU\\Software\\Classes\\osustable.File.osz\\Shell\\Open\\Command', 'HKCU\\Software\\Classes\\osu\\shell\\open\\command']) {
    const m = (await query(key)).match(/"?([A-Za-z]:\\[^"\r\n]*?osu!\.exe)"?/i);
    if (m) out.push(path.dirname(m[1]));
  }
  return out;
}

// Dossiers d'un osu! stable : Songs (ou BeatmapDirectory du .cfg), Skins, Replays
export function stableFrom(root) {
  if (!isDir(root)) return null;
  const hasExe = isFile(path.join(root, 'osu!.exe'));
  let songs = path.join(root, 'Songs');
  try {
    for (const f of fs.readdirSync(root).filter(n => /^osu!\..+\.cfg$/i.test(n))) {
      const m = fs.readFileSync(path.join(root, f), 'utf8').match(/^\s*BeatmapDirectory\s*=\s*(.+?)\s*$/m);
      if (m) { const d = path.isAbsolute(m[1]) ? m[1] : path.join(root, m[1]); if (isDir(d)) { songs = d; break; } }
    }
  } catch { }
  const dirs = { Songs: isDir(songs) ? songs : '', Skins: isDir(path.join(root, 'Skins')) ? path.join(root, 'Skins') : '', Replays: isDir(path.join(root, 'Replays')) ? path.join(root, 'Replays') : '' };
  if (!hasExe && !dirs.Songs) return null;
  return { root, ...dirs };
}

export function lazerFrom(env = process.env) {
  const base = path.join(env.APPDATA || '', 'osu');
  let data = base;
  try { const m = fs.readFileSync(path.join(base, 'storage.ini'), 'utf8').match(/^\s*FullPath\s*=\s*(.+?)\s*$/m); if (m && isDir(m[1])) data = m[1]; } catch { }
  if (!isDir(data) || !(isFile(path.join(data, 'client.realm')) || isDir(path.join(data, 'files')))) return null;
  const exports = path.join(data, 'exports');
  return { root: data, exports: isDir(exports) ? exports : '' };
}

// Résultat : { stable: { root, Songs, Skins, Replays } | null, lazer: { root, exports } | null, dirs: { Songs, Skins, Replays } }
export async function detectOsuFolders({ env = process.env, known = [], query = regQuery, drives } = {}) {
  const cands = [...known.filter(Boolean)];
  if (process.platform === 'win32' || env.DANCING_DETECT_REGISTRY) cands.push(...await fromRegistry(query));
  for (const r of [env.LOCALAPPDATA, env.ProgramFiles, env['ProgramFiles(x86)'], env.USERPROFILE, env.USERPROFILE && path.join(env.USERPROFILE, 'Games')]) if (r) cands.push(path.join(r, 'osu!'));
  for (const d of drives || (process.platform === 'win32' ? 'CDEFGH'.split('').map(l => l + ':\\') : [])) for (const sub of ['osu!', 'Games\\osu!', 'Jeux\\osu!', 'Program Files\\osu!']) cands.push(path.join(d, sub));
  let stable = null;
  for (const c of [...new Set(cands)]) { stable = stableFrom(c); if (stable) break; }
  const lazer = lazerFrom(env);
  return { stable, lazer, dirs: { Songs: stable?.Songs || '', Skins: stable?.Skins || '', Replays: stable?.Replays || '' } };
}
