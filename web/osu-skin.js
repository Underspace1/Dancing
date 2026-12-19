// Skins osu! pour les modes dessinés par Dancing! (mania, taiko, catch) : lecture de skin.ini et des images du skin,
// partagée entre l'aperçu (navigateur) et l'export (Node, @napi-rs/canvas).
// load(nom) : image du skin (nom sans extension, sous-dossiers permis), version @2x préférée, null si absente.
// make(w, h) : nouveau canvas. Les éléments absents gardent le dessin intégré de Dancing!.

export function parseSkinIni(text = '') {
  const out = { general: {}, colours: {}, mania: [] }; let sec = '', cur = null;
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, '').trim(); if (!line) continue;
    const h = line.match(/^\[(.+)\]$/); if (h) { sec = h[1].toLowerCase(); cur = sec === 'mania' ? {} : null; if (cur) out.mania.push(cur); continue; }
    const kv = line.match(/^([^:]+):\s*(.*)$/); if (!kv) continue;
    const k = kv[1].trim(), v = kv[2].trim();
    if (sec === 'mania') cur[k] = v; else if (sec === 'colours') out.colours[k] = v; else if (sec === 'general') out.general[k] = v;
  }
  return out;
}
const rgb = v => { const p = String(v || '').split(',').map(x => parseInt(x)); return p.length >= 3 && p.every(n => n >= 0 && n <= 255) ? `rgb(${p[0]},${p[1]},${p[2]})` : null; };

// Image teintée (les cercles taiko et les fruits du skin sont blancs, colorés par le jeu)
export function tint(img, color, make) {
  const w = img.width, h = img.height, c = make(w, h), g = c.getContext('2d');
  g.drawImage(img, 0, 0); g.globalCompositeOperation = 'multiply'; g.fillStyle = color; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-in'; g.drawImage(img, 0, 0); g.globalCompositeOperation = 'source-over';
  return c;
}
// Superpose une image (overlay) sur une autre, centrées
function stack(base, over, make) {
  if (!over) return base;
  const w = Math.max(base.width, over.width), h = Math.max(base.height, over.height), c = make(w, h), g = c.getContext('2d');
  g.drawImage(base, (w - base.width) / 2, (h - base.height) / 2); g.drawImage(over, (w - over.width) / 2, (h - over.height) / 2); return c;
}

// Image de note par défaut d'osu! pour la colonne i sur k colonnes : 1 et 2 en alternance depuis les bords, S au centre
export function maniaNoteType(i, k) {
  if (k % 2 && i === (k - 1) / 2) return 'S';
  const j = i < k / 2 ? i : k - 1 - i; return j % 2 ? '2' : '1';
}

export async function buildSkin({ ini, load, make }, { mode, keys = 4 }) {
  const I = parseSkinIni(ini), sk = { name: I.general.Name || '' }, path = v => v && v.replace(/\\/g, '/').replace(/\.(png|jpg)$/i, '');
  const combo = Object.keys(I.colours).filter(k => /^Combo\d$/.test(k)).sort().map(k => rgb(I.colours[k])).filter(Boolean);
  if (mode === 'mania') {
    const m = I.mania.find(s => +s.Keys === keys) || {}, cols = [];
    for (let i = 0; i < keys; i++) {
      const d = maniaNoteType(i, keys), pick = async (key, def) => (await load(path(m[key]))) || (await load(def));
      cols.push({
        note: await pick(`NoteImage${i}`, `mania-note${d}`), head: await pick(`NoteImage${i}H`, `mania-note${d}H`),
        body: await pick(`NoteImage${i}L`, `mania-note${d}L`), tail: await pick(`NoteImage${i}T`, `mania-note${d}T`),
        key: await pick(`KeyImage${i}`, `mania-key${d}`), keyDown: await pick(`KeyImage${i}D`, `mania-key${d}D`),
      });
    }
    const judge = [];
    for (const [i, n] of ['mania-hit0', 'mania-hit50', 'mania-hit100', 'mania-hit200', 'mania-hit300', 'mania-hit300g'].entries()) judge[i] = await load(path(m[['Hit0', 'Hit50', 'Hit100', 'Hit200', 'Hit300', 'Hit300g'][i]])) || await load(n);
    if (cols.some(c => c.note)) sk.mania = { cols, judge, hitPos: +m.HitPosition || null, keysUnder: (m.KeysUnderNotes ?? '0') === '1' };
  } else if (mode === 'taiko') {
    const base = await load('taikohitcircle'), over = await load('taikohitcircleoverlay') || await load('taikohitcircleoverlay-0');
    const bigBase = await load('taikobigcircle') || base, bigOver = await load('taikobigcircleoverlay') || await load('taikobigcircleoverlay-0') || over;
    if (base) {
      const don = rgb(I.colours.TaikoDon) || '#eb452b', kat = rgb(I.colours.TaikoKat) || '#438eac';
      sk.taiko = { don: stack(tint(base, don, make), over, make), kat: stack(tint(base, kat, make), over, make),
        bigDon: stack(tint(bigBase, don, make), bigOver, make), bigKat: stack(tint(bigBase, kat, make), bigOver, make) };
    }
  } else if (mode === 'catch') {
    const kinds = [];
    for (const n of ['fruit-pear', 'fruit-grapes', 'fruit-apple', 'fruit-orange']) { const b = await load(n); if (b) kinds.push({ b, o: await load(n + '-overlay') }); }
    if (kinds.length) {
      const cols = combo.length ? combo : ['#ffc000', '#00ca00', '#127cff', '#f21839'], drop = await load('fruit-drop'), banana = await load('fruit-bananas');
      const bananaO = await load('fruit-bananas-overlay');
      sk.catch = {
        fruits: cols.map((c, i) => { const k = kinds[i % kinds.length]; return stack(tint(k.b, c, make), k.o, make); }),
        drops: drop ? cols.map(c => tint(drop, c, make)) : null,
        banana: banana ? stack(tint(banana, '#ffe04a', make), bananaO, make) : null,
        catcher: await load('fruit-catcher-idle') || await load('fruit-ryuuta'),
      };
    }
  }
  return sk;
}

// Dessine une image centrée en (x, y), largeur w (hauteur proportionnelle)
export function sprite(g, img, x, y, w, a = 1) {
  if (!img) return false;
  const h = w * img.height / img.width; g.save(); g.globalAlpha *= a; g.drawImage(img, x - w / 2, y - h / 2, w, h); g.restore(); return true;
}
