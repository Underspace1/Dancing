// Studio de montage multipiste (inspiré d'OpenCut) : vidéos rendues ou importées, textes animés, images, musiques.
import { tr } from './i18n.js';
// Aperçu en direct dans un canvas, timeline avec découpe / déplacement / poignées, transitions, vitesse, cadrage et zoom,
// annuler / rétablir, enregistrement automatique ; l'export final est fait par ffmpeg côté serveur (studio.mjs).
import { FORMATS, TRANSITIONS, TEXT_ANIMS, layout, duration, clipLen, frameRect, animState, drawText, drawImage, newProject } from './studio-draw.js';

const uid = () => Math.random().toString(36).slice(2, 9);
const fmt = s => { s = Math.max(0, s); return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TEXT_PRESETS = [
  { label: 'Titre', get text() { return tr('Mon titre'); }, size: 110, color: '#ffffff', y: 0.22, anim: 'pop', box: false },
  { label: 'Sous-titre', get text() { return tr('Sous-titre'); }, size: 60, color: '#ffffff', y: 0.82, anim: 'fade', box: true },
  { label: 'FC !', get text() { return tr('FULL COMBO !'); }, size: 130, color: '#ffd23f', y: 0.5, anim: 'pop' },
  { label: 'Nouveau record', get text() { return tr('NOUVEAU RECORD'); }, size: 96, color: '#ff66ab', y: 0.3, anim: 'rise' },
  { label: 'Pseudo', get text() { return tr('Ton pseudo'); }, size: 72, color: '#4dd2ff', y: 0.12, anim: 'slide', box: true },
  { label: 'Légende', get text() { return tr('Regarde la fin…'); }, size: 64, color: '#ffffff', y: 0.75, anim: 'slide' },
];

// WAV 16 bits stéréo 48 kHz (le ffmpeg fourni ne lit pas forcément le MP3 ou l'OGG : la musique est décodée ici)
async function toWav(file) {
  const ctx = new AudioContext(), src = await ctx.decodeAudioData(await file.arrayBuffer()); ctx.close();
  const off = new OfflineAudioContext(2, Math.ceil(src.duration * 48000), 48000), node = off.createBufferSource();
  node.buffer = src; node.connect(off.destination); node.start(); const buf = await off.startRendering();
  const n = buf.length, out = new DataView(new ArrayBuffer(44 + n * 4)), L = buf.getChannelData(0), R = buf.getChannelData(1);
  const w = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true);
  out.setUint32(24, 48000, true); out.setUint32(28, 192000, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * 4, true);
  for (let i = 0, o = 44; i < n; i++, o += 4) { out.setInt16(o, clamp(L[i], -1, 1) * 32767, true); out.setInt16(o + 2, clamp(R[i], -1, 1) * 32767, true); }
  return { blob: new Blob([out.buffer], { type: 'audio/wav' }), dur: src.duration };
}

export function createStudio({ el, icon, api, toast, root, videos, bindPlayable, onExported }) {
  let P = null, sel = null, t = 0, playing = false, clock = null, raf = 0, saveT = 0, zoom = 60, hist = [], fut = [], keys, pollT;
  const pool = new Map(), imgs = new Map(), auds = new Map();
  const srcKey = s => s.kind === 'media' ? 'm:' + s.file : 'v:' + s.name;
  const srcUrl = s => s.kind === 'media' ? '/api/studio/media/' + encodeURIComponent(s.file) : '/videos/' + encodeURIComponent(s.name);
  const srcName = s => (s.kind === 'media' ? s.label || s.file : s.name).replace(/\.(mp4|mov|mkv|webm)$/i, '');

  // ---------- projets
  async function open(startWith) {
    root.hidden = false; root.replaceChildren(el('div', { class: 'st-win st-home' }, el('div', { class: 'az-loading' }, el('div', { class: 'spinner' }), 'Chargement…')));
    keys = e => onKey(e); addEventListener('keydown', keys);
    if (startWith) return start(newWith(startWith));
    const list = await api('/api/studio/projects').catch(() => []);
    const fmtSel = el('div', { class: 'seg' }, Object.keys(FORMATS).map((k, i) => el('button', { class: i === 0 ? 'on' : '', 'data-f': k, onclick: e => { fmtSel.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } }, k === '16:9' ? '16:9 YouTube' : k === '9:16' ? '9:16 TikTok' : '1:1 carré')));
    root.replaceChildren(el('div', { class: 'st-win st-home' },
      el('header', { class: 'st-top' }, el('b', {}, icon('film'), ' Studio de montage'), el('span', { class: 'grow' }), el('button', { class: 'icon-btn', onclick: close, 'aria-label': 'Fermer' }, icon('x'))),
      el('div', { class: 'st-homebody' },
        el('div', { class: 'grp' }, el('h3', {}, 'Nouveau montage'), el('p', { class: 'muted' }, 'Assemble tes replays, coupe, ajoute des textes, des transitions et ta musique.'), fmtSel,
          el('button', { class: 'btn primary', onclick: () => start(newProject(tr('Mon montage'), fmtSel.querySelector('.on').dataset.f)) }, icon('plus'), 'Créer')),
        el('div', { class: 'grp' }, el('h3', {}, 'Mes montages'), list.length ? el('div', { class: 'mlist' }, list.map(p => el('div', { class: 'mitem' },
          icon('film'), el('button', { class: 'mtxt st-open', onclick: async () => start(await api('/api/studio/project?id=' + p.id)) }, el('b', {}, p.name), el('small', {}, `${p.format} · ${p.clips} clip${p.clips > 1 ? 's' : ''} · ${fmt(p.duration)} · ${new Date(p.updated).toLocaleString('fr-FR')}`)),
          el('button', { class: 'link', onclick: async () => { if (confirm(`Supprimer « ${p.name} » ?`)) { await api('/api/studio/delete', { id: p.id }); open(); } } }, 'Supprimer'))))
          : el('p', { class: 'muted' }, 'Aucun montage pour l’instant.')))));
  }
  function newWith(name) { const p = newProject(String(name).replace(/\.(mp4|mkv|mov|webm)$/i, '').slice(0, 60), '16:9'); p.video.push({ id: uid(), src: { name }, in: 0, out: 0, speed: 1, vol: 1, fit: 'cover', zoom: 1, fx: 0.5, fy: 0.5, pending: true }); return p; }
  function close() {
    stop(); cancelAnimationFrame(raf); clearTimeout(pollT); removeEventListener('keydown', keys); flushSave();
    for (const v of pool.values()) { v.pause(); v.removeAttribute('src'); v.load(); } pool.clear();
    for (const a of auds.values()) { a.pause(); a.removeAttribute('src'); } auds.clear();
    root.hidden = true; root.replaceChildren(); P = null;
  }

  // ---------- état, historique, enregistrement
  const snap = () => JSON.stringify(P);
  function commit(before) { if (before !== undefined && before !== snap()) { hist.push(before); if (hist.length > 100) hist.shift(); fut = []; } scheduleSave(); render(); }
  function change(fn) { const b = snap(); fn(); commit(b); }
  function undo() { if (!hist.length) return; fut.push(snap()); P = JSON.parse(hist.pop()); sel = null; scheduleSave(); render(); }
  function redo() { if (!fut.length) return; hist.push(snap()); P = JSON.parse(fut.pop()); sel = null; scheduleSave(); render(); }
  function scheduleSave() { clearTimeout(saveT); saveT = setTimeout(flushSave, 800); }
  async function flushSave() { clearTimeout(saveT); if (!P) return; try { const r = await api('/api/studio/save', { project: P }); P.id = r.id; } catch (e) { toast(e.message, true); } }

  // ---------- éditeur
  let ui = {};
  async function start(p) {
    P = p; sel = null; t = 0; hist = []; fut = [];
    // durée des clips ajoutés sans durée connue (vidéo de départ)
    for (const c of P.video.filter(c => c.pending)) { const d = await mediaDuration(c.src); c.out = d || 10; c.srcDur = d || undefined; delete c.pending; }
    build(); render(); scheduleSave(); loop();
  }
  const mediaDuration = src => new Promise(ok => { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => { ok(v.duration); v.removeAttribute('src'); v.load(); }; v.onerror = () => ok(0); v.src = srcUrl(src); });

  function build() {
    const [W, H] = FORMATS[P.format];
    const name = el('input', { class: 'st-name', value: P.name, maxlength: 80, onchange: e => change(() => { P.name = e.target.value.trim() || 'Mon montage'; }) });
    const fsel = el('select', { onchange: e => change(() => { P.format = e.target.value; build(); }) }, Object.keys(FORMATS).map(k => { const o = el('option', { value: k }, k); if (k === P.format) o.selected = true; return o; }));
    ui.canvas = el('canvas', { class: 'st-canvas', width: W / 2, height: H / 2 }); ui.g = ui.canvas.getContext('2d');
    ui.time = el('span', { class: 'st-time' });
    ui.play = el('button', { class: 'btn primary sm st-play', onclick: toggle }, icon('play'));
    ui.bin = el('div', { class: 'st-bin' }); ui.insp = el('div', { class: 'st-insp' }); ui.tl = el('div', { class: 'st-tl' });
    ui.zoomIn = el('input', { type: 'range', min: 10, max: 240, value: zoom, oninput: e => { zoom = +e.target.value; renderTimeline(); } });
    ui.exportBtn = el('button', { class: 'btn primary', onclick: doExport }, icon('film'), 'Exporter');
    root.replaceChildren(el('div', { class: 'st-win' },
      el('header', { class: 'st-top' }, el('button', { class: 'icon-btn', title: 'Mes montages', onclick: () => { flushSave(); open(); } }, icon('folder')), name, fsel,
        el('button', { class: 'icon-btn', title: 'Annuler (Ctrl+Z)', onclick: undo }, '↶'), el('button', { class: 'icon-btn', title: 'Rétablir (Ctrl+Y)', onclick: redo }, '↷'),
        el('span', { class: 'grow' }), ui.exportBtn, el('button', { class: 'icon-btn', onclick: close, 'aria-label': 'Fermer' }, icon('x'))),
      el('div', { class: 'st-main' }, ui.bin,
        el('div', { class: 'st-stage' }, el('div', { class: 'st-view', 'data-f': P.format }, ui.canvas),
          el('div', { class: 'st-ctrl' }, el('button', { class: 'icon-btn', title: 'Début', onclick: () => seek(0) }, '⏮'), ui.play, ui.time,
            el('span', { class: 'grow' }), el('button', { class: 'btn ghost sm', title: 'Couper au curseur (S)', onclick: split }, icon('scissors'), 'Couper'),
            el('button', { class: 'btn ghost sm', title: 'Supprimer (Suppr)', onclick: remove }, icon('x'), 'Supprimer'))),
        ui.insp),
      el('div', { class: 'st-tlbar' }, el('span', { class: 'muted' }, 'Timeline'), el('span', { class: 'grow' }), el('span', { class: 'muted' }, 'Zoom'), ui.zoomIn),
      ui.tl));
    canvasDrag(); bin('video');
  }

  // ---------- bibliothèque de médias
  function bin(tab) {
    const tabs = el('div', { class: 'seg st-tabs' }, [['video', 'Vidéos'], ['text', 'Textes'], ['image', 'Images'], ['audio', 'Musique']].map(([k, l]) => el('button', { class: k === tab ? 'on' : '', onclick: () => bin(k) }, l)));
    const file = (accept, fn) => { const i = el('input', { type: 'file', accept, multiple: true, hidden: true, onchange: async e => { for (const f of e.target.files) await fn(f); } }); return [i, el('button', { class: 'btn ghost sm st-import', onclick: () => i.click() }, icon('upload'), 'Importer')]; };
    const upload = async (blob, name) => api('/api/studio/media', blob, { 'x-name': encodeURIComponent(name), 'content-type': 'application/octet-stream' });
    let body;
    if (tab === 'video') {
      const [inp, btn] = file('video/mp4,video/quicktime,video/webm,.mkv', async f => { toast('Import de ' + f.name + '…'); try { const r = await upload(f, f.name); addVideo({ kind: 'media', file: r.file, label: f.name }); } catch (e) { toast(e.message, true); } });
      body = [inp, btn, el('div', { class: 'st-items' }, videos().filter(v => !/\(aperçu\)/.test(v.name)).map(v => el('button', { class: 'st-item', title: v.name, onclick: () => addVideo({ name: v.name }) }, icon('film'), el('span', {}, v.name.replace(/\.mp4$/i, '')), el('b', {}, '+'))))];
      if (!videos().length) body.push(el('p', { class: 'muted' }, 'Tes vidéos rendues apparaîtront ici.'));
    } else if (tab === 'text') {
      body = [el('div', { class: 'st-items' }, TEXT_PRESETS.map(pr => el('button', { class: 'st-item st-textpre', onclick: () => addText(pr) }, el('span', { style: `color:${pr.color};font-weight:900` }, pr.label), el('b', {}, '+'))))];
    } else if (tab === 'image') {
      const [inp, btn] = file('image/png,image/jpeg,image/webp,image/gif', async f => { try { const r = await upload(f, f.name); addImage(r.file); } catch (e) { toast(e.message, true); } });
      body = [inp, btn, el('p', { class: 'muted' }, 'Logo, avatar, sticker : posé par-dessus la vidéo, déplaçable dans l’aperçu.')];
    } else {
      const [inp, btn] = file('audio/*', async f => { toast('Préparation de ' + f.name + '…'); try { const { blob, dur } = await toWav(f); const r = await upload(blob, f.name.replace(/\.\w+$/, '') + '.wav'); addAudio(r.file, f.name, dur); } catch (e) { toast('Musique illisible : ' + e.message, true); } });
      body = [inp, btn, el('p', { class: 'muted' }, 'MP3, OGG, WAV, M4A… La musique se mélange au son du replay ; règle son volume et ses fondus.')];
    }
    ui.bin.replaceChildren(tabs, ...body);
  }
  const atEnd = () => duration(P);
  async function addVideo(src) {
    const d = await mediaDuration(src); if (!d) return toast('Vidéo illisible dans l’aperçu.', true);
    change(() => { P.video.push({ id: uid(), src, in: 0, out: d, srcDur: d, speed: 1, vol: 1, fit: P.format === '16:9' ? 'cover' : 'contain', zoom: 1, fx: 0.5, fy: 0.5, trans: P.video.length ? { type: 'fade', d: 0.5 } : undefined }); sel = { type: 'video', id: P.video.at(-1).id }; });
  }
  function addText(pr) { change(() => { const o = { id: uid(), start: clamp(t, 0, Math.max(0, atEnd() - 1)), dur: 3, x: 0.5, ...pr }; delete o.label; P.text.push(o); sel = { type: 'text', id: o.id }; }); }
  function addImage(file) { change(() => { const o = { id: uid(), file, start: clamp(t, 0, Math.max(0, atEnd() - 1)), dur: 4, x: 0.82, y: 0.16, w: 0.22, anim: 'fade', opacity: 1 }; P.image.push(o); sel = { type: 'image', id: o.id }; }); }
  function addAudio(file, label, dur) { change(() => { const o = { id: uid(), file, label, start: 0, in: 0, out: dur, srcDur: dur, vol: 0.6, fadeIn: 1, fadeOut: 2 }; P.audio.push(o); sel = { type: 'audio', id: o.id }; }); }

  const find = s => s && P[s.type]?.find(c => c.id === s.id);
  function remove() { const c = find(sel); if (!c) return; change(() => { P[sel.type] = P[sel.type].filter(x => x !== c); if (sel.type === 'video' && P.video[0]) delete P.video[0].trans; sel = null; }); }
  // Couper au curseur : le clip sélectionné, ou celui de la piste vidéo sous le curseur
  function split() {
    let s = sel && find(sel) ? sel : null;
    if (!s) { const e = layout(P.video).find(e => t > e.start && t < e.end); if (e) s = { type: 'video', id: e.clip.id }; }
    const c = find(s); if (!c) return toast('Place le curseur sur un clip.', true);
    change(() => {
      if (s.type === 'video') {
        const e = layout(P.video).find(e => e.clip === c); if (!(t > e.start + 0.1 && t < e.end - 0.1)) return;
        const cut = c.in + (t - e.start) * (c.speed || 1), b = { ...structuredClone(c), id: uid(), in: cut, trans: undefined };
        c.out = cut; P.video.splice(P.video.indexOf(c) + 1, 0, b); sel = { type: 'video', id: b.id };
      } else if (s.type === 'audio') {
        if (!(t > c.start + 0.1 && t < c.start + (c.out - c.in) - 0.1)) return;
        const cut = c.in + (t - c.start), b = { ...structuredClone(c), id: uid(), in: cut, start: t }; c.out = cut; P.audio.push(b); sel = { type: 'audio', id: b.id };
      } else {
        if (!(t > c.start + 0.1 && t < c.start + c.dur - 0.1)) return;
        const b = { ...structuredClone(c), id: uid(), start: t, dur: c.start + c.dur - t }; c.dur = t - c.start; P[s.type].push(b); sel = { type: s.type, id: b.id };
      }
    });
  }

  // ---------- lecture et aperçu
  function videoEl(src) {
    const k = srcKey(src); if (pool.has(k)) return pool.get(k);
    const v = el('video', { preload: 'auto', playsinline: true });
    if (src.kind === 'media') v.src = srcUrl(src); else bindPlayable(v, src.name);
    pool.set(k, v); return v;
  }
  function imgEl(file) { if (!imgs.has(file)) imgs.set(file, Object.assign(new Image(), { src: '/api/studio/media/' + encodeURIComponent(file) })); return imgs.get(file); }
  function audEl(c) { if (!auds.has(c.id)) auds.set(c.id, Object.assign(new Audio('/api/studio/media/' + encodeURIComponent(c.file)), { preload: 'auto' })); return auds.get(c.id); }
  function toggle() { playing ? stop() : play(); }
  function play() { if (t >= duration(P) - 0.05) t = 0; playing = true; clock = { t0: t, p0: performance.now() }; ui.play.replaceChildren(icon('pause')); }
  function stop() { playing = false; for (const v of pool.values()) v.pause(); for (const a of auds.values()) a.pause(); ui.play?.replaceChildren(icon('play')); }
  function seek(x) { t = clamp(x, 0, duration(P)); if (playing) clock = { t0: t, p0: performance.now() }; }
  function loop() {
    cancelAnimationFrame(raf);
    const step = () => {
      if (!P) return;
      if (playing) { t = clock.t0 + (performance.now() - clock.p0) / 1000; if (t >= duration(P)) { t = duration(P); stop(); } }
      drawPreview(); syncMedia(); updateHead();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  function syncMedia() {
    const L = layout(P.video), act = new Set();
    for (const e of L) {
      if (!(t >= e.start - 0.001 && t < e.end) && !(t >= e.start - 0.3 && t < e.start && playing)) continue;
      const c = e.clip, v = videoEl(c.src), want = c.in + Math.max(0, t - e.start) * (c.speed || 1);
      if (act.has(v)) continue; act.add(v);
      v.volume = c.mute ? 0 : clamp(c.vol ?? 1, 0, 1); v.playbackRate = c.speed || 1;
      if (playing) { if (Math.abs(v.currentTime - want) > 0.25) v.currentTime = want; if (v.paused && t >= e.start) v.play().catch(() => {}); }
      else if (Math.abs(v.currentTime - want) > 0.02 && !v.seeking) v.currentTime = want;
    }
    for (const v of pool.values()) if (!act.has(v) && !v.paused) v.pause();
    for (const c of P.audio) {
      const a = audEl(c), loc = t - c.start, on = playing && loc >= 0 && loc < c.out - c.in;
      if (on) { const fi = c.fadeIn ? clamp(loc / c.fadeIn, 0, 1) : 1, fo = c.fadeOut ? clamp((c.out - c.in - loc) / c.fadeOut, 0, 1) : 1; a.volume = clamp((c.vol ?? 0.6) * Math.min(fi, fo), 0, 1); if (Math.abs(a.currentTime - (c.in + loc)) > 0.25) a.currentTime = c.in + loc; if (a.paused) a.play().catch(() => {}); }
      else if (!a.paused) a.pause();
    }
  }
  function drawClip(g, c, e, W, H, alpha = 1) {
    const v = videoEl(c.src); if (!v.videoWidth) return;
    const k = clipLen(c) > 0 ? clamp((t - e.start) / clipLen(c), 0, 1) : 0, r = frameRect(v.videoWidth, v.videoHeight, W, H, c, k);
    g.save(); g.globalAlpha = alpha;
    if (c.fit === 'contain' && (c.zoom || 1) <= 1) { const b = frameRect(v.videoWidth, v.videoHeight, W, H, { fit: 'cover' }); g.filter = `blur(${Math.round(W / 60)}px) brightness(.8)`; g.drawImage(v, b.x, b.y, b.w, b.h); g.filter = 'none'; }
    g.drawImage(v, r.x, r.y, r.w, r.h); g.restore();
  }
  function drawPreview() {
    const g = ui.g, W = ui.canvas.width, H = ui.canvas.height, S = W / FORMATS[P.format][0], T = duration(P);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const L = layout(P.video);
    for (let i = 0; i < L.length; i++) {
      const e = L[i]; if (t < e.start || t >= e.end + 1e-6) continue;
      const nx = L[i + 1], inTrans = nx && nx.trans > 0 && t >= nx.start;
      if (inTrans) {
        const p = (t - nx.start) / nx.trans, ty = nx.clip.trans.type;
        if (ty === 'fadeblack' || ty === 'fadewhite') { if (p < 0.5) drawClip(g, e.clip, e, W, H, 1); else drawClip(g, nx.clip, nx, W, H, 1); g.fillStyle = ty === 'fadeblack' ? '#000' : '#fff'; g.globalAlpha = 1 - Math.abs(p - 0.5) * 2; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
        else { drawClip(g, e.clip, e, W, H, 1); drawClip(g, nx.clip, nx, W, H, p); }
        break;
      }
      drawClip(g, e.clip, e, W, H); break;
    }
    g.save(); g.scale(S, S);
    const FW = FORMATS[P.format][0], FH = FORMATS[P.format][1];
    ui.boxes = [];
    for (const o of P.image) if (t >= o.start && t < o.start + o.dur) { const im = imgEl(o.file); if (im.complete && im.naturalWidth) { const b = drawImage(g, o, im, FW, FH, animState(o, t - o.start)); if (b) ui.boxes.push({ b, type: 'image', id: o.id }); } }
    for (const o of P.text) if (t >= o.start && t < o.start + o.dur) { const b = drawText(g, o, FW, FH, animState(o, t - o.start)); if (b) ui.boxes.push({ b, type: 'text', id: o.id }); }
    const s = find(sel);
    for (const x of ui.boxes) if (s && x.id === s.id) { g.strokeStyle = '#ff66ab'; g.lineWidth = 4; g.setLineDash([14, 10]); g.strokeRect(x.b.x - 10, x.b.y - 10, x.b.w + 20, x.b.h + 20); g.setLineDash([]); }
    g.restore();
    const gi = Math.min(P.fadeIn || 0, T / 3), go = Math.min(P.fadeOut || 0, T / 3), fa = gi && t < gi ? 1 - t / gi : go && t > T - go ? 1 - (T - t) / go : 0;
    if (fa > 0) { g.fillStyle = `rgba(0,0,0,${fa})`; g.fillRect(0, 0, W, H); }
    if (!L.length) { g.fillStyle = '#8d8c86'; g.font = `${Math.round(W / 34)}px Nunito, sans-serif`; g.textAlign = 'center'; g.fillText('Ajoute une vidéo depuis la bibliothèque à gauche', W / 2, H / 2); }
    ui.time.textContent = `${fmt(t)} / ${fmt(T)}`;
  }
  // déplacer un texte ou une image directement dans l'aperçu
  function canvasDrag() {
    ui.canvas.addEventListener('pointerdown', ev => {
      const r = ui.canvas.getBoundingClientRect(), FW = FORMATS[P.format][0], FH = FORMATS[P.format][1], x = (ev.clientX - r.left) / r.width * FW, y = (ev.clientY - r.top) / r.height * FH;
      const hit = [...(ui.boxes || [])].reverse().find(({ b }) => x >= b.x - 10 && x <= b.x + b.w + 10 && y >= b.y - 10 && y <= b.y + b.h + 10);
      if (!hit) { sel = null; render(); return; }
      sel = { type: hit.type, id: hit.id }; const o = find(sel), before = snap(), ox = o.x ?? 0.5, oy = o.y ?? 0.5;
      const move = m => { o.x = clamp(ox + (m.clientX - ev.clientX) / r.width, 0, 1); o.y = clamp(oy + (m.clientY - ev.clientY) / r.height, 0, 1); };
      const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); commit(before); };
      addEventListener('pointermove', move); addEventListener('pointerup', up); render();
    });
  }

  // ---------- timeline
  const LANES = [['text', 'Texte'], ['image', 'Image'], ['video', 'Vidéo'], ['audio', 'Musique']];
  function renderTimeline() {
    const T = Math.max(duration(P), ...P.text.map(o => o.start + o.dur), ...P.image.map(o => o.start + o.dur), ...P.audio.map(o => o.start + o.out - o.in), 10) + 5;
    const px = s => s * zoom, wTot = px(T);
    const ruler = el('div', { class: 'st-ruler', style: `width:${wTot}px` });
    const stepS = zoom > 120 ? 1 : zoom > 40 ? 2 : zoom > 20 ? 5 : 10;
    for (let s = 0; s <= T; s += stepS) ruler.append(el('span', { style: `left:${px(s)}px` }, fmt(s).replace(/\.0$/, '')));
    ruler.addEventListener('pointerdown', ev => { const r = ruler.getBoundingClientRect(); const mv = m => seek((m.clientX - r.left) / zoom); mv(ev); const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); });
    const lanes = LANES.map(([type, label]) => {
      const lane = el('div', { class: 'st-lane st-' + type, style: `width:${wTot}px` });
      if (type === 'video') for (const e of layout(P.video)) lane.append(block('video', e.clip, e.start, e.end - e.start, srcName(e.clip.src), e.trans));
      else if (type === 'audio') for (const c of P.audio) lane.append(block('audio', c, c.start, c.out - c.in, c.label || c.file));
      else for (const c of P[type]) lane.append(block(type, c, c.start, c.dur, type === 'text' ? c.text.split('\n')[0] : 'Image'));
      lane.addEventListener('pointerdown', ev => { if (ev.target === lane) { sel = null; const r = lane.getBoundingClientRect(); seek((ev.clientX - r.left) / zoom); render(); } });
      return el('div', { class: 'st-row' }, el('div', { class: 'st-lab' }, label), lane);
    });
    ui.head = el('i', { class: 'st-head' });
    const scroller = el('div', { class: 'st-scroll' }, el('div', { class: 'st-rows' }, el('div', { class: 'st-row' }, el('div', { class: 'st-lab' }), ruler), ...lanes, ui.head));
    const prev = ui.tl.querySelector('.st-scroll')?.scrollLeft || 0;
    ui.tl.replaceChildren(scroller); scroller.scrollLeft = prev; updateHead();
  }
  function updateHead() { if (ui.head) ui.head.style.left = `calc(var(--st-lab) + ${t * zoom}px)`; }
  function block(type, c, start, len, label, trans) {
    const on = sel?.id === c.id;
    const b = el('div', { class: 'st-clip' + (on ? ' on' : ''), style: `left:${start * zoom}px;width:${Math.max(6, len * zoom)}px`, title: label },
      el('i', { class: 'st-h l' }), el('span', {}, label), el('i', { class: 'st-h r' }), trans ? el('em', { class: 'st-trans', style: `width:${trans * zoom}px`, title: TRANSITIONS[c.trans.type] }) : null);
    b.addEventListener('pointerdown', ev => {
      ev.stopPropagation(); sel = { type, id: c.id };
      const side = ev.target.classList.contains('l') ? 'l' : ev.target.classList.contains('r') ? 'r' : 'm', x0 = ev.clientX, before = snap(), o = structuredClone(c);
      const snapT = s => { const pts = [t, 0, ...layout(P.video).flatMap(e => [e.start, e.end]), ...P.text.flatMap(x => [x.start, x.start + x.dur]), ...P.image.flatMap(x => [x.start, x.start + x.dur])]; const m = pts.find(p => Math.abs(p - s) * zoom < 7); return m ?? s; };
      let reorder = null;
      const move = m => {
        const ds = (m.clientX - x0) / zoom;
        if (type === 'video') {
          const sp = c.speed || 1, max = c.srcDur || Infinity;
          if (side === 'l') c.in = clamp(o.in + ds * sp, 0, o.out - 0.2);
          else if (side === 'r') c.out = clamp(o.out + ds * sp, o.in + 0.2, max);
          else reorder = ds;
        } else if (type === 'audio') {
          if (side === 'l') { const d = clamp(ds, -o.in, o.out - o.in - 0.2); c.in = o.in + d; c.start = Math.max(0, o.start + d); }
          else if (side === 'r') c.out = clamp(o.out + ds, o.in + 0.2, c.srcDur || Infinity);
          else c.start = Math.max(0, snapT(o.start + ds));
        } else {
          if (side === 'l') { const ns = clamp(snapT(o.start + ds), 0, o.start + o.dur - 0.2); c.dur = o.dur + (o.start - ns); c.start = ns; }
          else if (side === 'r') c.dur = Math.max(0.2, snapT(o.start + o.dur + ds) - o.start);
          else c.start = Math.max(0, snapT(o.start + ds));
        }
        if (side !== 'm' || type !== 'video') renderTimeline();
        else b.style.transform = `translateX(${ds * zoom}px)`;
      };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up);
        if (type === 'video' && side === 'm' && reorder != null) {
          const L = layout(P.video), mid = L.find(e => e.clip === c), target = (mid.start + mid.end) / 2 + reorder;
          const rest = P.video.filter(x => x !== c), idx = layout(rest).findIndex(e => target < (e.start + e.end) / 2);
          rest.splice(idx < 0 ? rest.length : idx, 0, c); P.video = rest; if (P.video[0]) delete P.video[0].trans;
        }
        commit(before);
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up); renderInspector(); renderTimeline();
    });
    return b;
  }

  // ---------- inspecteur
  const num = (label, val, min, max, step, set, unit = '') => { const out = el('b', {}, (+val).toFixed(step < 1 ? (step < 0.1 ? 2 : 1) : 0) + unit); let before; const pc = v => `--p:${((v - min) / (max - min) * 100).toFixed(1)}%`; return el('label', { class: 'st-f' }, el('span', {}, label, out), el('input', { type: 'range', min, max, step, value: val, style: pc(val), onpointerdown: () => { before = snap(); }, oninput: e => { e.target.style.cssText = pc(+e.target.value); set(+e.target.value); out.textContent = (+e.target.value).toFixed(step < 1 ? (step < 0.1 ? 2 : 1) : 0) + unit; scheduleSave(); }, onchange: () => commit(before) })); };
  const pick = (label, val, items, set) => el('label', { class: 'st-f' }, el('span', {}, label), el('select', { onchange: e => change(() => set(e.target.value)) }, Object.entries(items).map(([k, v]) => { const o = el('option', { value: k }, v); if (k === val) o.selected = true; return o; })));
  const check = (label, val, set) => el('label', { class: 'st-f st-check' }, el('input', { type: 'checkbox', checked: !!val, onchange: e => change(() => set(e.target.checked)) }), el('span', {}, label));
  function renderInspector() {
    const c = find(sel);
    if (!c) return ui.insp.replaceChildren(el('h3', {}, 'Projet'),
      num('Fondu d’ouverture', P.fadeIn || 0, 0, 3, 0.1, v => { P.fadeIn = v; }, ' s'), num('Fondu de fin', P.fadeOut || 0, 0, 3, 0.1, v => { P.fadeOut = v; }, ' s'),
      el('p', { class: 'muted st-help' }, 'Clique un clip pour le régler. Espace : lecture · S : couper · Suppr : supprimer · Ctrl+Z / Ctrl+Y · ← → : image par image.'));
    const h = { video: 'Clip vidéo', text: 'Texte', image: 'Image', audio: 'Musique' }[sel.type], kids = [el('h3', {}, h)];
    if (sel.type === 'video') {
      const i = P.video.indexOf(c);
      kids.push(el('div', { class: 'muted st-src' }, srcName(c.src)),
        num('Vitesse', c.speed || 1, 0.25, 4, 0.05, v => { c.speed = v; renderTimeline(); }, '×'),
        num('Volume', c.vol ?? 1, 0, 2, 0.05, v => { c.vol = v; }), check('Couper le son', c.mute, v => { c.mute = v; }),
        pick('Cadrage', c.fit || 'cover', { cover: 'Remplir (recadré)', contain: 'Entier, fond flou' }, v => { c.fit = v; }),
        num('Zoom', c.zoom || 1, 1, 3, 0.05, v => { c.zoom = v; }, '×'), check('Zoom progressif (Ken Burns)', c.kb, v => { c.kb = v; }),
        num('Cadre horizontal', c.fx ?? 0.5, 0, 1, 0.01, v => { c.fx = v; }), num('Cadre vertical', c.fy ?? 0.5, 0, 1, 0.01, v => { c.fy = v; }),
        num('Fondu du son (début)', c.fadeIn || 0, 0, 3, 0.1, v => { c.fadeIn = v; }, ' s'), num('Fondu du son (fin)', c.fadeOut || 0, 0, 3, 0.1, v => { c.fadeOut = v; }, ' s'));
      if (i > 0) kids.push(el('h3', {}, 'Transition d’entrée'), pick('Type', c.trans?.type || 'none', TRANSITIONS, v => { c.trans = { type: v, d: c.trans?.d || 0.5 }; }),
        c.trans?.type && c.trans.type !== 'none' ? num('Durée', c.trans.d || 0.5, 0.1, 2, 0.05, v => { c.trans.d = v; renderTimeline(); }, ' s') : null);
    } else if (sel.type === 'text') {
      const ta = el('textarea', { rows: 3 }, c.text); let before = null;
      ta.addEventListener('focus', () => { before = snap(); }); ta.addEventListener('input', () => { c.text = ta.value; scheduleSave(); }); ta.addEventListener('change', () => commit(before));
      const color = (label, k, def) => { let b; return el('label', { class: 'st-f st-color' }, el('span', {}, label), el('input', { type: 'color', value: c[k] || def, onfocus: () => { b = snap(); }, oninput: e => { c[k] = e.target.value; }, onchange: () => commit(b) })); };
      kids.push(ta, num('Taille', c.size || 72, 20, 260, 1, v => { c.size = v; }, ' px'), color('Couleur', 'color', '#ffffff'),
        pick('Police', c.font || 'nunito', { nunito: 'Nunito (arrondie)', serif: 'Serif', mono: 'Mono' }, v => { c.font = v; }),
        pick('Animation', c.anim || 'fade', TEXT_ANIMS, v => { c.anim = v; }), check('Bandeau derrière', c.box, v => { c.box = v; }), check('Contour', c.stroke !== false, v => { c.stroke = v; }),
        num('Début', c.start, 0, Math.max(1, duration(P)), 0.1, v => { c.start = v; renderTimeline(); }, ' s'), num('Durée', c.dur, 0.2, 30, 0.1, v => { c.dur = v; renderTimeline(); }, ' s'),
        el('p', { class: 'muted st-help' }, 'Glisse le texte dans l’aperçu pour le placer.'));
    } else if (sel.type === 'image') {
      kids.push(num('Taille', c.w || 0.3, 0.05, 1, 0.01, v => { c.w = v; }), num('Opacité', c.opacity ?? 1, 0.1, 1, 0.05, v => { c.opacity = v; }), pick('Animation', c.anim || 'fade', TEXT_ANIMS, v => { c.anim = v; }),
        num('Début', c.start, 0, Math.max(1, duration(P)), 0.1, v => { c.start = v; renderTimeline(); }, ' s'), num('Durée', c.dur, 0.2, 60, 0.1, v => { c.dur = v; renderTimeline(); }, ' s'));
    } else {
      kids.push(el('div', { class: 'muted st-src' }, c.label || c.file), num('Volume', c.vol ?? 0.6, 0, 1.5, 0.05, v => { c.vol = v; }),
        num('Fondu d’entrée', c.fadeIn || 0, 0, 5, 0.1, v => { c.fadeIn = v; }, ' s'), num('Fondu de sortie', c.fadeOut || 0, 0, 8, 0.1, v => { c.fadeOut = v; }, ' s'),
        num('Début dans le montage', c.start, 0, Math.max(1, duration(P)), 0.1, v => { c.start = v; renderTimeline(); }, ' s'),
        el('button', { class: 'btn ghost sm', onclick: () => change(() => { c.out = Math.min(c.srcDur || c.out, c.in + Math.max(0.5, duration(P) - c.start)); }) }, 'Caler la fin sur celle du montage'));
    }
    kids.push(el('button', { class: 'btn ghost sm st-del', onclick: remove }, icon('x'), 'Supprimer'));
    ui.insp.replaceChildren(...kids.filter(Boolean));
  }
  function render() { if (!P || !ui.tl) return; renderTimeline(); renderInspector(); }

  function onKey(e) {
    if (!P || root.hidden || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === ' ') { e.preventDefault(); toggle(); }
    else if (k === 's' && !e.ctrlKey) split();
    else if (k === 'delete' || k === 'backspace') remove();
    else if (k === 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (k === 'y' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); redo(); }
    else if (k === 'arrowleft') seek(t - (e.shiftKey ? 1 : 1 / 60));
    else if (k === 'arrowright') seek(t + (e.shiftKey ? 1 : 1 / 60));
    else if (k === 'escape') { sel = null; render(); }
  }

  // ---------- export
  async function doExport() {
    if (!P.video.length) return toast('Ajoute au moins une vidéo.', true);
    stop(); await flushSave();
    try { await api('/api/studio/export', { project: P }); } catch (e) { return toast(e.message, true); }
    const bar = el('i'), lab = el('span', {}, 'Export… 0 %'), box = el('div', { class: 'st-export' }, lab, el('div', { class: 'pub-bar' }, bar), el('button', { class: 'btn ghost sm', onclick: () => api('/api/studio/cancel', {}) }, 'Annuler'));
    ui.exportBtn.replaceWith(box);
    const tick = async () => {
      const j = await api('/api/studio/job').catch(() => ({}));
      bar.style.width = Math.round((j.progress || 0) * 100) + '%'; lab.textContent = `Export… ${Math.round((j.progress || 0) * 100)} %`;
      if (j.running) { pollT = setTimeout(tick, 700); return; }
      box.replaceWith(ui.exportBtn);
      if (j.error) toast(j.error, true); else { toast('Montage exporté : ' + j.name); onExported?.(j.name); }
    };
    tick();
  }

  return { open, close };
}
