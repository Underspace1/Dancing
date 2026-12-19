// Import des maps et skins d'osu! lazer : lazer garde ses fichiers sous leur empreinte (files/a/ab/abcd…) et leurs vrais
// noms dans sa base Realm (client.realm). On relit cette base (realm-lite.mjs) et on reconstruit des dossiers « à la
// stable », lisibles par danser : data/lazer/Songs/<id Artiste - Titre>/… et data/lazer/Skins/<nom>/….
// Les fichiers sont des liens physiques (aucune place en plus sur le disque) ; copie si le disque est différent.
// Relancer l'import n'ajoute que les nouveautés.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { openRealm } from './realm-lite.mjs';

const safe = s => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 120) || 'Sans nom';
const stored = (root, hash) => path.join(root, 'files', hash[0], hash.slice(0, 2), hash);
async function mapLimit(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); })); }

// Fichier de la base : lazer peut l'avoir déplacé (storage.ini) ; on le lit en mémoire, lazer peut rester ouvert.
export function readLazerDb(root) {
  const f = path.join(root, 'client.realm');
  if (!fs.existsSync(f)) throw Error('Base de lazer introuvable (client.realm).');
  return openRealm(fs.readFileSync(f));
}

// Liste des maps et skins de lazer : [{ kind, id, files: [{ name, hash }] }]
export function lazerContent(R) {
  const need = (t, cols) => { const tb = R.table(t); if (!tb) throw Error(`Base lazer inattendue : table ${t} absente.`); for (const c of cols) if (!tb.columns[c]) throw Error(`Base lazer inattendue : ${t}.${c} absent.`); return tb; };
  const hashes = new Map(need('File', ['Hash']).rows(['Hash']).map(r => [r.key, r.Hash]));
  const usage = new Map(need('RealmNamedFileUsage', ['File', 'Filename']).rows(['File', 'Filename']).map(r => [r.key, r]));
  const files = keys => (keys || []).map(k => usage.get(k)).filter(u => u?.Filename && hashes.get(u.File)).map(u => ({ name: u.Filename, hash: hashes.get(u.File) }));
  const sets = need('BeatmapSet', ['Files']).rows(['OnlineID', 'DeletePending', 'Files']).filter(s => !s.DeletePending).map(s => ({ kind: 'map', id: s.OnlineID > 0 ? s.OnlineID : 0, files: files(s.Files) })).filter(s => s.files.length);
  const skinT = R.table('Skin'), skins = skinT ? skinT.rows(['Name', 'DeletePending', 'Files']).filter(s => !s.DeletePending).map(s => ({ kind: 'skin', name: s.Name, files: files(s.Files) })).filter(s => s.files.length) : [];
  return { sets, skins };
}

export async function importLazer({ root, out, onProgress = () => {} }) {
  const R = readLazerDb(root), { sets, skins } = lazerContent(R);
  const songsDir = path.join(out, 'Songs'), skinsDir = path.join(out, 'Skins');
  await fsp.mkdir(songsDir, { recursive: true }); await fsp.mkdir(skinsDir, { recursive: true });
  const stats = { maps: 0, skins: 0, linked: 0, copied: 0, kept: 0, missing: 0, bytesCopied: 0 }, used = new Set();
  let copyMode = false, done = 0;
  const total = sets.length + skins.length;
  // nom du dossier d'une map : « 123456 Artiste - Titre », lu dans le premier .osu de la map
  async function folderOf(s) {
    const osu = s.files.find(f => /\.osu$/i.test(f.name));
    let artist = '', title = '';
    if (osu) try { const t = (await fsp.readFile(stored(root, osu.hash), 'utf8')).slice(0, 4000); artist = t.match(/^Artist\s*:\s*(.*)$/m)?.[1].trim() || ''; title = t.match(/^Title\s*:\s*(.*)$/m)?.[1].trim() || ''; } catch { }
    let name = safe(`${s.id ? s.id + ' ' : ''}${artist || 'Inconnu'} - ${title || 'Sans titre'}`);
    for (let k = 2; used.has(name.toLowerCase()); k++) name = safe(`${s.id ? s.id + ' ' : ''}${artist} - ${title} (${k})`);
    used.add(name.toLowerCase()); return name;
  }
  async function place(dir, f) {
    const rel = f.name.replace(/\\/g, '/').split('/').map(safe).join(path.sep), dst = path.join(dir, rel), src = stored(root, f.hash);
    if (!path.resolve(dst).startsWith(path.resolve(dir) + path.sep)) return;
    let st; try { st = await fsp.stat(src); } catch { stats.missing++; return; }
    try { if ((await fsp.stat(dst)).size === st.size) { stats.kept++; return; } await fsp.rm(dst, { force: true }); } catch { }
    await fsp.mkdir(path.dirname(dst), { recursive: true });
    if (!copyMode) { try { await fsp.link(src, dst); stats.linked++; return; } catch (e) { if (!['EXDEV', 'EPERM', 'ENOTSUP', 'EACCES'].includes(e.code)) throw e; copyMode = true; } }
    await fsp.copyFile(src, dst); stats.copied++; stats.bytesCopied += st.size;
  }
  for (const s of sets) s.dir = path.join(songsDir, await folderOf(s));
  const skinNames = new Set();
  for (const s of skins) { let n = safe(s.name); for (let k = 2; skinNames.has(n.toLowerCase()); k++) n = safe(`${s.name} (${k})`); skinNames.add(n.toLowerCase()); s.dir = path.join(skinsDir, n); }
  await mapLimit([...sets, ...skins], 16, async s => {
    for (const f of s.files) await place(s.dir, f);
    s.kind === 'map' ? stats.maps++ : stats.skins++;
    if (++done % 25 === 0 || done === total) onProgress({ done, total, ...stats });
  });
  const summary = { ...stats, total, songs: songsDir, skinsDir, at: Date.now(), copyMode };
  await fsp.writeFile(path.join(out, 'import.json'), JSON.stringify(summary, null, 2));
  return summary;
}
