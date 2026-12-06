// Studio de montage : calculs et dessins partagés entre l'aperçu (navigateur) et l'export (serveur, @napi-rs/canvas).
export const FORMATS = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] };
export const TRANSITIONS = { none: 'Coupe', fade: 'Fondu', fadeblack: 'Fondu au noir', fadewhite: 'Flash blanc', slideleft: 'Glisse', wipeleft: 'Volet', circleopen: 'Cercle', zoomin: 'Zoom', dissolve: 'Dissolution' };
export const TEXT_ANIMS = { none: 'Aucune', fade: 'Fondu', slide: 'Glisse', rise: 'Monte', pop: 'Pop' };

export const LOOKS = { none: { label: 'Aucun' }, bw: { label: 'Noir et blanc', sat: 0, con: 1.1 }, vivid: { label: 'Vif', sat: 1.45, con: 1.08 }, soft: { label: 'Doux', sat: 0.85, con: 0.9, bri: 0.04 }, punch: { label: 'Contrasté', con: 1.3, sat: 1.1, bri: -0.03 }, dim: { label: 'Sombre', bri: -0.12, con: 1.05 } };
// Réglages de couleur d'un clip : filtre canvas (aperçu) et filtre eq de ffmpeg (export)
export const hasColor = c => (c.bri || 0) !== 0 || (c.con ?? 1) !== 1 || (c.sat ?? 1) !== 1;
export const cssColor = c => `brightness(${(1 + 2 * (c.bri || 0)).toFixed(3)}) contrast(${(c.con ?? 1).toFixed(3)}) saturate(${(c.sat ?? 1).toFixed(3)})`;
export const eqColor = c => `eq=brightness=${(c.bri || 0).toFixed(3)}:contrast=${(c.con ?? 1).toFixed(3)}:saturation=${(c.sat ?? 1).toFixed(3)}`;
// Boîte englobante d'un rectangle centré tourné
const rotBox = (cx, cy, w, h, deg) => { const a = (deg || 0) * Math.PI / 180, bw = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a)), bh = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a)); return { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh }; };

export const clipLen = c => Math.max(0.05, (c.out - c.in) / (c.speed || 1));
// Piste vidéo : clips bout à bout, une transition chevauche la fin du clip précédent.
export function layout(clips = []) {
  let t = 0;
  return clips.map((c, i) => {
    const d = i > 0 && c.trans?.type && c.trans.type !== 'none' ? Math.min(c.trans.d || 0.5, clipLen(c) / 2, clipLen(clips[i - 1]) / 2) : 0;
    const start = Math.max(0, t - d); t = start + clipLen(c);
    return { clip: c, start, end: t, trans: d };
  });
}
export const duration = p => Math.max(layout(p.video).at(-1)?.end || 0, 0);

// Rectangle source -> image (cadrage) : cover (remplit, recadré, zoom et point de focus) ou contain (entier, fond flou).
export function frameRect(sw, sh, W, H, c, k = 0) {
  const zoom = c.kb ? 1 + ((c.zoom || 1) - 1) * k : (c.zoom || 1), fx = c.fx ?? 0.5, fy = c.fy ?? 0.5;
  const s = (c.fit === 'contain' ? Math.min(W / sw, H / sh) : Math.max(W / sw, H / sh)) * zoom;
  const w = sw * s, h = sh * s;
  return c.fit === 'contain' && zoom <= 1 ? { x: (W - w) / 2, y: (H - h) / 2, w, h } : { x: (W - w) * fx, y: (H - h) * fy, w, h };
}

// Animation d'entrée / sortie d'un texte ou d'une image : opacité et décalage à l'instant t (secondes depuis le début du clip)
export function animState(o, t) {
  const a = o.anim || 'fade', d = Math.min(0.4, (o.dur || 1) / 3), out = (o.dur || 1) - t;
  const kIn = a === 'none' ? 1 : Math.min(1, Math.max(0, t / d)), kOut = a === 'none' ? 1 : Math.min(1, Math.max(0, out / d)), k = Math.min(kIn, kOut);
  const ease = 1 - Math.pow(1 - k, 3);
  return { alpha: ease, dx: a === 'slide' ? (1 - ease) * -80 : 0, dy: a === 'rise' ? (1 - ease) * 60 : 0, scale: a === 'pop' ? 0.7 + 0.3 * ease + Math.sin(ease * Math.PI) * 0.08 : 1 };
}

const fontOf = o => `${o.weight || 800} ${Math.round(o.size || 72)}px ${o.font === 'mono' ? '"JetBrains Mono", ui-monospace, monospace' : o.font === 'serif' ? 'Georgia, serif' : '"Nunito", "Segoe UI", sans-serif'}`;
// Texte : plusieurs lignes, centré sur (x, y) en fraction de l'image ; contour, ombre, bandeau facultatif.
export function drawText(g, o, W, H, st = { alpha: 1, dx: 0, dy: 0, scale: 1 }) {
  const lines = String(o.text || '').split('\n').slice(0, 6);
  if (!lines.join('').trim()) return null;
  g.save(); g.globalAlpha = st.alpha * (o.opacity ?? 1);
  const cx = (o.x ?? 0.5) * W + st.dx, cy = (o.y ?? 0.5) * H + st.dy, size = o.size || 72, lh = size * 1.15;
  g.translate(cx, cy); g.scale(st.scale, st.scale); if (o.rot) g.rotate(o.rot * Math.PI / 180);
  g.font = fontOf(o); g.textAlign = 'center'; g.textBaseline = 'middle';
  const wMax = Math.max(...lines.map(l => g.measureText(l).width)), hTot = lh * lines.length;
  if (o.box) { const p = size * 0.35; g.fillStyle = o.boxColor || 'rgba(0,0,0,.55)'; roundRect(g, -wMax / 2 - p, -hTot / 2 - p * 0.6, wMax + 2 * p, hTot + p * 1.2, size * 0.3); g.fill(); }
  lines.forEach((l, i) => {
    const y = -hTot / 2 + lh * (i + 0.5);
    if (o.stroke !== false) { g.lineJoin = 'round'; g.lineWidth = Math.max(2, size * 0.12); g.strokeStyle = o.strokeColor || 'rgba(0,0,0,.85)'; g.strokeText(l, 0, y); }
    if (o.shadow !== false) { g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = size * 0.25; g.shadowOffsetY = size * 0.06; }
    g.fillStyle = o.color || '#ffffff'; g.fillText(l, 0, y); g.shadowColor = 'transparent';
  });
  g.restore();
  return o.rot ? rotBox(cx, cy, wMax, hTot, o.rot) : { x: cx - wMax / 2, y: cy - hTot / 2, w: wMax, h: hTot };
}
export function drawImage(g, o, img, W, H, st = { alpha: 1, dx: 0, dy: 0, scale: 1 }) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height; if (!iw || !ih) return null;
  const w = (o.w || 0.3) * W * st.scale, h = w * ih / iw, x = (o.x ?? 0.5) * W - w / 2 + st.dx, y = (o.y ?? 0.5) * H - h / 2 + st.dy;
  g.save(); g.globalAlpha = st.alpha * (o.opacity ?? 1);
  if (o.rot) { g.translate(x + w / 2, y + h / 2); g.rotate(o.rot * Math.PI / 180); g.drawImage(img, -w / 2, -h / 2, w, h); } else g.drawImage(img, x, y, w, h);
  g.restore();
  return o.rot ? rotBox(x + w / 2, y + h / 2, w, h, o.rot) : { x, y, w, h };
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

export function newProject(name = 'Mon montage', format = '16:9') {
  return { v: 1, id: '', name, format, fadeIn: 0.5, fadeOut: 0.8, video: [], text: [], image: [], audio: [], lanes: {} };
}
