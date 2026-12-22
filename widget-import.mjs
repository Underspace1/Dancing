// Import de widgets perso : un fichier .html / .htm / .php / .css, une image (.png .jpg .webp .svg .gif) ou une archive .zip.
// Chaque import devient un widget tosu « Importé - <nom> » dans tosu/static, avec Dancing! Live (web/dancing-live.js)
// qui le rend dynamique tout seul : {{pp}}, data-live="acc", id/classes connus, variables CSS, réactions aux notes et aux miss.
// PHP : tosu ne sert que des fichiers statiques, le PHP ne peut pas s'exécuter. Les « echo $pp » et « <?= $acc ?> » deviennent
// des valeurs live ({{pp}}, {{acc}}), le reste du code PHP est retiré.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export const IMAGE = /\.(png|jpe?g|webp|svg|gif)$/i;
export const ACCEPT = /\.(html?|php|css|zip|png|jpe?g|webp|svg|gif)$/i;
const RUNTIME = '<script src="dancing-live.js"></script>';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safe = n => String(n).replace(/[\\/:*?"<>|]+/g, '_').replace(/[\r\n\t]+/g, ' ').trim();
export const STATS = { none: '', pp: 'pp', acc: 'acc', combo: 'combo', miss: 'miss', score: 'score', ur: 'ur', grade: 'grade', title: 'title', time: 'time' };
const UNIT = { pp: 'pp', acc: '%', combo: '×', miss: ' miss', ur: ' UR' };

// PHP -> modèle HTML live
export function phpToHtml(src) {
  return String(src)
    .replace(/<\?(?:=|php\s+(?:echo|print)\s*)\s*\$(\w+)(?:\[['"]?(\w+)['"]?\])?\s*;?\s*\?>/gi, (_, a, b) => `{{${b || a}}}`)
    .replace(/<\?(?:php)?[\s\S]*?(?:\?>|$)/gi, '');
}

export function withRuntime(html) {
  let out = String(html);
  // un widget qui parle déjà à tosu garde son propre texte : seuls {{…}} et data-live sont remplis
  if (/websocket|\/ws\b|tosu/i.test(out.replace(/<style[\s\S]*?<\/style>/gi, ''))) out = /<html[^>]*>/i.test(out) ? out.replace(/<html/i, '<html data-live-off') : `<div data-live-off>${out}</div>`;
  if (!/<html/i.test(out)) out = `<!doctype html><html><head><meta charset="utf-8"></head><body>${out}</body></html>`;
  // chargé en premier (dans <head>) : les scripts du widget peuvent appeler window.dancing.on tout de suite
  if (/<head(\s[^>]*)?>/i.test(out)) return out.replace(/<head(\s[^>]*)?>/i, m => m + RUNTIME);
  return out.replace(/<html[^>]*>/i, m => m + '<head>' + RUNTIME + '</head>');
}

const BASE_CSS = 'html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent;font-family:Nunito,system-ui,sans-serif;color:#fff}';

// Image ou GIF : l'image remplit le widget ; option : une valeur live par-dessus et des réactions au jeu.
export function imageHtml(file, { stat = 'none', place = 'bottom', color = '#ffffff', react = [], fit = 'contain' } = {}) {
  const k = STATS[stat] ? stat : 'none', cls = [...new Set(react.filter(r => ['dl-pulse', 'dl-shake', 'dl-redflash', 'dl-glow', 'dl-hide-idle'].includes(r)))].join(' ');
  const pos = { top: 'top:6%', center: 'top:50%;transform:translate(-50%,-50%)', bottom: 'bottom:6%' }[place] || 'bottom:6%';
  return withRuntime(`<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}
.w{position:relative;width:100%;height:100%}.w img{width:100%;height:100%;object-fit:${fit === 'cover' ? 'cover' : 'contain'};display:block}
.v{position:absolute;left:50%;${place === 'center' ? '' : 'transform:translateX(-50%);'}${pos};font-weight:900;font-size:min(22vh,12vw);color:${/^#[0-9a-f]{3,8}$/i.test(color) ? color : '#fff'};text-shadow:0 2px 10px rgba(0,0,0,.55);white-space:nowrap}
</style></head><body><div class="w ${cls}"><img src="${encodeURI(file)}" alt="">${k !== 'none' ? `<div class="v"><span data-live="${k}"></span>${UNIT[k] || ''}</div>` : ''}</div></body></html>`);
}

// Feuille CSS seule : posée sur une carte de stats prête à styler (classes documentées dans l'appli).
export function cssHtml(css) {
  return withRuntime(`<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}
.widget{display:flex;gap:18px;align-items:center;padding:14px 20px;height:100%;box-sizing:border-box}.stat{display:flex;flex-direction:column}.stat b{font-size:34px;font-weight:900}.stat small{opacity:.7;font-size:13px;text-transform:uppercase;letter-spacing:.08em}</style>
<style>${String(css).replace(/<\/style/gi, '')}</style></head><body>
<div class="widget"><div class="stat pp"><b data-live="pp"></b><small>pp</small></div><div class="stat acc"><b><span data-live="acc"></span>%</b><small>précision</small></div>
<div class="stat combo"><b><span data-live="combo"></span>×</b><small>combo</small></div><div class="stat miss"><b data-live="miss"></b><small>miss</small></div>
<div class="map"><span class="title" data-live="title"></span> <span class="diff" data-live="diff"></span></div></div></body></html>`);
}

// buf : contenu du fichier ; name : son nom ; o : { name, w, h, stat, place, color, react, fit }
export async function importWidget({ staticDir, unzip, runtimeFile }, buf, name, o = {}) {
  const ext = path.extname(String(name)).toLowerCase();
  if (!ACCEPT.test(name)) throw Error('Format non pris en charge : HTML, PHP, CSS, PNG, JPG, WebP, SVG, GIF ou ZIP.');
  if (!buf?.length) throw Error('Fichier vide.');
  const title = safe(o.name || path.basename(name, ext)).slice(0, 40) || 'Widget';
  const [W, H] = [o.w, o.h].map(v => Math.round(Number(v)));
  if (!(W >= 8 && W <= 1920 && H >= 8 && H <= 1080)) throw Error('Taille du widget invalide (8 à 1920 × 8 à 1080).');
  let folder = 'Importé - ' + title, k = 2; while (fs.existsSync(path.join(staticDir, folder))) folder = `Importé - ${title} (${k++})`;
  const dir = path.join(staticDir, folder), notes = [];
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'dancing-widget-'));
  try {
    const out = path.join(tmp, 'w'); await fsp.mkdir(out, { recursive: true });
    if (ext === '.zip') {
      if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw Error('Ce fichier n’est pas une archive .zip.');
      const zip = path.join(tmp, 'w.zip'); await fsp.writeFile(zip, buf); await unzip(zip, out);
      const items = (await fsp.readdir(out, { withFileTypes: true })).filter(d => !d.name.startsWith('__MACOSX'));
      const src = items.length === 1 && items[0].isDirectory() ? path.join(out, items[0].name) : out;
      const files = await fsp.readdir(src);
      const entry = ['index.html', 'index.htm', 'index.php'].find(f => files.includes(f)) || files.find(f => /\.html?$/i.test(f)) || files.find(f => /\.php$/i.test(f));
      const img = files.find(f => IMAGE.test(f));
      if (entry) {
        let html = await fsp.readFile(path.join(src, entry), 'utf8');
        if (/\.php$/i.test(entry)) { html = phpToHtml(html); notes.push('php'); }
        // les autres .php de l'archive (inclus par le premier) sont convertis aussi
        for (const f of files) if (/\.php$/i.test(f) && f !== entry) await fsp.writeFile(path.join(src, f.replace(/\.php$/i, '.html')), phpToHtml(await fsp.readFile(path.join(src, f), 'utf8')));
        html = html.replace(/(href|src)=(["'])([^"']+)\.php\2/gi, '$1=$2$3.html$2');
        if (/\.php$/i.test(entry)) await fsp.rm(path.join(src, entry), { force: true });
        await fsp.writeFile(path.join(src, 'index.html'), withRuntime(html));
      } else if (img) await fsp.writeFile(path.join(src, 'index.html'), imageHtml(img, o));
      else if (files.find(f => /\.css$/i.test(f))) await fsp.writeFile(path.join(src, 'index.html'), cssHtml(await fsp.readFile(path.join(src, files.find(f => /\.css$/i.test(f))), 'utf8')));
      else throw Error('L’archive doit contenir une page (.html ou .php), une image ou une feuille .css.');
      await fsp.mkdir(staticDir, { recursive: true }); await fsp.cp(src, dir, { recursive: true });
    } else {
      await fsp.mkdir(dir, { recursive: true });
      if (IMAGE.test(name)) { const f = 'image' + ext; await fsp.writeFile(path.join(dir, f), buf); await fsp.writeFile(path.join(dir, 'index.html'), imageHtml(f, o)); }
      else if (ext === '.css') await fsp.writeFile(path.join(dir, 'index.html'), cssHtml(buf.toString('utf8')));
      else if (ext === '.php') { await fsp.writeFile(path.join(dir, 'index.html'), withRuntime(phpToHtml(buf.toString('utf8')))); notes.push('php'); }
      else await fsp.writeFile(path.join(dir, 'index.html'), withRuntime(buf.toString('utf8')));
    }
    await fsp.copyFile(runtimeFile, path.join(dir, 'dancing-live.js'));
    await fsp.writeFile(path.join(dir, 'metadata.txt'), `Usecase: ingame, obs-overlay\nName: ${title}\nVersion: 1.0\nAuthor: Import Dancing!\nCompatibleWith: tosu\nResolution: ${W}x${H}\n`);
    return { folder, notes };
  } catch (e) { await fsp.rm(dir, { recursive: true, force: true }); throw e; }
  finally { await fsp.rm(tmp, { recursive: true, force: true }); }
}
