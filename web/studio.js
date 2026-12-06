// Studio de montage multipiste (inspiré d'OpenCut) : vidéos rendues ou importées, textes animés, images, musiques.
import { tr } from './i18n.js';
// Aperçu en direct dans un canvas, timeline avec découpe / déplacement / poignées, transitions, vitesse, cadrage et zoom,
// annuler / rétablir, enregistrement automatique ; l'export final est fait par ffmpeg côté serveur (studio.mjs).
import { FORMATS, TRANSITIONS, TEXT_ANIMS, layout, duration, clipLen, frameRect, animState, drawText, drawImage, newProject, LOOKS, hasColor, cssColor } from './studio-draw.js';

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

export function createStudio({ el, icon, api, toast, root, videos, bindPlayable, onExported, win }) {
  let P = null, sel = null, t = 0, playing = false, clock = null, raf = 0, saveT = 0, zoom = 60, hist = [], fut = [], keys, pollT;
  let snapOn = true, guides = false, clip = null, dragging = false, tlRaf = 0, restoreWin = false;
  const pool = new Map(), imgs = new Map(), auds = new Map(), thumbs = new Map(), waves = new Map(), thumbQ = [];
  const srcKey = s => s.kind === 'media' ? 'm:' + s.file : 'v:' + s.name;
  const srcUrl = s => s.kind === 'media' ? '/api/studio/media/' + encodeURIComponent(s.file) : '/videos/' + encodeURIComponent(s.name);
  const srcName = s => (s.kind === 'media' ? s.label || s.file : s.name).replace(/\.(mp4|mov|mkv|webm)$/i, '');
  const lane = k => (P.lanes ||= {})[k] ||= {};
  const ZMIN = 2, ZMAX = 600, zToR = z => Math.round(Math.log(z / ZMIN) / Math.log(ZMAX / ZMIN) * 1000), rToZ = r => ZMIN * Math.pow(ZMAX / ZMIN, r / 1000);
  const queueTl = () => { if (!tlRaf) tlRaf = requestAnimationFrame(() => { tlRaf = 0; if (P && ui.tl && !dragging) renderTimeline(); }); };

  // ---------- fenêtre : le studio occupe tout l'écran
  async function maximize() { if (!win) return; try { if (!(await win.isMaximized())) { restoreWin = true; await win.toggleMaximize(); } } catch { } }
  function unmaximize() { if (restoreWin && win) win.toggleMaximize().catch?.(() => {}); restoreWin = false; }
  function toggleFull() { if (document.fullscreenElement) document.exitFullscreen(); else root.requestFullscreen?.().catch(() => toast('Plein écran indisponible ici.', true)); }
  const winBtns = () => win ? [el('button', { class: 'icon-btn', title: 'Réduire', onclick: () => win.minimize() }, icon('winmin')), el('button', { class: 'icon-btn', title: 'Agrandir / restaurer', onclick: () => win.toggleMaximize() }, icon('winmax'))] : [];
  const dragBar = bar => { if (!win) return bar; const inter = e => e.target.closest('button, input, select, textarea, label'); bar.addEventListener('mousedown', e => { if (e.button === 0 && !inter(e) && e.detail === 1) win.startDragging(); }); bar.addEventListener('dblclick', e => { if (!inter(e)) win.toggleMaximize(); }); return bar; };

  // ---------- projets
  async function open(startWith) {
    if (root.hidden) maximize();
    root.hidden = false; root.replaceChildren(el('div', { class: 'st-win st-home' }, el('div', { class: 'az-loading' }, el('div', { class: 'spinner' }), 'Chargement…')));
    removeEventListener('keydown', keys); keys = e => onKey(e); addEventListener('keydown', keys);
    if (startWith) return start(newWith(startWith));
    const list = await api('/api/studio/projects').catch(() => []);
    const fmtSel = el('div', { class: 'seg' }, Object.keys(FORMATS).map((k, i) => el('button', { class: i === 0 ? 'on' : '', 'data-f': k, onclick: e => { fmtSel.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } }, k === '16:9' ? '16:9 YouTube' : k === '9:16' ? '9:16 TikTok' : '1:1 carré')));
    root.replaceChildren(el('div', { class: 'st-win st-home' },
      dragBar(el('header', { class: 'st-top' }, el('b', {}, icon('film'), ' Studio de montage'), el('span', { class: 'grow' }), ...winBtns(), el('button', { class: 'icon-btn', onclick: close, 'aria-label': 'Fermer' }, icon('x')))),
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
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    for (const v of pool.values()) { v.pause(); v.removeAttribute('src'); v.load(); } pool.clear();
    for (const a of auds.values()) { a.pause(); a.removeAttribute('src'); } auds.clear();
    root.hidden = true; root.replaceChildren(); P = null; ui = {}; unmaximize();
  }

  // ---------- état, historique, enregistrement
  const snap = () => JSON.stringify(P);
  function commit(before) { if (before !== undefined && before !== snap()) { hist.push(before); if (hist.length > 100) hist.shift(); fut = []; } scheduleSave(); render(); }
  function change(fn) { const b = snap(); fn(); commit(b); }
  function undo() { if (!hist.length) return; fut.push(snap()); P = JSON.parse(hist.pop()); sel = null; scheduleSave(); render(); }
  function redo() { if (!fut.length) return; hist.push(snap()); P = JSON.parse(fut.pop()); sel = null; scheduleSave(); render(); }
  const saved = txt => { if (ui.saved) ui.saved.textContent = txt; };
  function scheduleSave() { clearTimeout(saveT); saveT = setTimeout(flushSave, 800); saved('Modifications en cours…'); }
  async function flushSave() { clearTimeout(saveT); if (!P) return; try { const r = await api('/api/studio/save', { project: P }); P.id = r.id; saved('Enregistré'); } catch (e) { saved('Non enregistré'); toast(e.message, true); } }

  // ---------- éditeur
  let ui = {};
  async function start(p) {
    P = p; P.lanes ||= {}; sel = null; t = 0; hist = []; fut = [];
    // durée des clips ajoutés sans durée connue (vidéo de départ)
    for (const c of P.video.filter(c => c.pending)) { const d = await mediaDuration(c.src); c.out = d || 10; c.srcDur = d || undefined; c.fit = autoFit(c.src); delete c.pending; }
    build(); render(); requestAnimationFrame(fitZoom); scheduleSave(); loop();
  }
  const aspects = new Map();
  const mediaDuration = src => new Promise(ok => { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => { if (v.videoWidth) aspects.set(srcKey(src), v.videoWidth / v.videoHeight); ok(v.duration); v.removeAttribute('src'); v.load(); }; v.onerror = () => ok(0); v.src = srcUrl(src); });
  // Cadrage par défaut : la vidéo entière (fond flou) dès que son format diffère de celui du montage, sinon plein cadre
  const autoFit = (src, format = P.format) => { const [W, H] = FORMATS[format], a = aspects.get(srcKey(src)) || 16 / 9; return Math.abs(a / (W / H) - 1) < 0.05 ? 'cover' : 'contain'; };
  async function setFormat(f) {
    await Promise.all(P.video.filter(c => !aspects.has(srcKey(c.src))).map(c => mediaDuration(c.src)));
    change(() => { P.format = f; for (const c of P.video) Object.assign(c, { fit: autoFit(c.src, f), zoom: 1, kb: false, fx: 0.5, fy: 0.5 }); });
    build(); render();
  }

  const tool = (ic, title, fn, cls = '') => el('button', { class: 'icon-btn st-tool ' + cls, title, 'aria-label': title, onclick: fn }, icon(ic));
  function build() {
    const [W, H] = FORMATS[P.format];
    const name = el('input', { class: 'st-name', value: P.name, maxlength: 80, onchange: e => change(() => { P.name = e.target.value.trim() || 'Mon montage'; }) });
    const fsel = el('select', { title: 'Format', onchange: e => setFormat(e.target.value) }, Object.keys(FORMATS).map(k => { const o = el('option', { value: k }, k); if (k === P.format) o.selected = true; return o; }));
    ui.canvas = el('canvas', { class: 'st-canvas', width: W / 2, height: H / 2 }); ui.g = ui.canvas.getContext('2d');
    ui.time = el('span', { class: 'st-time' });
    ui.play = el('button', { class: 'st-play', title: 'Lecture (Espace)', onclick: toggle }, icon('play'));
    ui.bin = el('div', { class: 'st-bin' }); ui.insp = el('div', { class: 'st-insp' }); ui.tl = el('div', { class: 'st-tl' });
    ui.zoomIn = el('input', { type: 'range', min: 0, max: 1000, value: zToR(zoom), title: 'Zoom de la timeline (molette)', oninput: e => setZoom(rToZ(+e.target.value)) });
    ui.snap = tool('magnet', 'Magnétisme (N)', () => { snapOn = !snapOn; ui.snap.classList.toggle('on', snapOn); }, snapOn ? 'on' : '');
    ui.grid = tool('grid', 'Repères (G)', () => { guides = !guides; ui.grid.classList.toggle('on', guides); }, guides ? 'on' : '');
    ui.exportBtn = el('button', { class: 'btn primary', onclick: exportDialog }, icon('film'), 'Exporter');
    ui.saved = el('span', { class: 'st-saved' }, 'Enregistré');
    ui.view = el('div', { class: 'st-view', 'data-f': P.format }, ui.canvas);
    root.replaceChildren(el('div', { class: 'st-win' },
      dragBar(el('header', { class: 'st-top' }, el('button', { class: 'icon-btn', title: 'Mes montages', onclick: () => { flushSave(); open(); } }, icon('folder')), name, fsel,
        ui.saved, el('span', { class: 'grow' }), tool('keys', 'Raccourcis clavier (?)', shortcuts), tool('full', 'Plein écran (F11)', toggleFull), ui.exportBtn, el('i', { class: 'st-sep' }), ...winBtns(), el('button', { class: 'icon-btn', onclick: close, title: 'Fermer le studio', 'aria-label': 'Fermer' }, icon('x')))),
      el('div', { class: 'st-main' }, ui.bin,
        el('div', { class: 'st-stage' }, ui.view,
          el('div', { class: 'st-ctrl' }, ui.time, el('span', { class: 'grow' }),
            tool('prev', 'Début (Origine)', () => seek(0)), tool('chev', 'Image précédente (←)', () => seek(t - 1 / 60), 'flip'), ui.play, tool('chev', 'Image suivante (→)', () => seek(t + 1 / 60)), tool('next', 'Fin (Fin)', () => seek(duration(P))),
            el('span', { class: 'grow' }), ui.grid, el('span', { class: 'st-fmt' }, P.format))),
        ui.insp),
      el('div', { class: 'st-tlbar' },
        tool('undo', 'Annuler (Ctrl+Z)', undo), tool('redo', 'Rétablir (Ctrl+Y)', redo), el('i', { class: 'st-sep' }),
        tool('scissors', 'Couper au curseur (S / Ctrl+B)', split), tool('trimL', 'Supprimer à gauche du curseur (Q)', () => trimAt('l')), tool('trimR', 'Supprimer à droite du curseur (W)', () => trimAt('r')),
        tool('copy', 'Dupliquer (Ctrl+D)', duplicate), tool('x', 'Supprimer (Suppr)', remove), el('i', { class: 'st-sep' }), ui.snap,
        el('span', { class: 'grow' }),
        tool('minus', 'Dézoomer (-)', () => setZoom(zoom / 1.4)), ui.zoomIn, tool('plus', 'Zoomer (+)', () => setZoom(zoom * 1.4)), tool('fit', 'Ajuster à la fenêtre (Maj+Z)', fitZoom)),
      ui.tl));
    canvasDrag(); dropZone(); bin(ui.tab || 'video');
  }

  // ---------- bibliothèque de médias
  function bin(tab) {
    ui.tab = tab;
    const tabs = el('div', { class: 'st-tabs' }, [['video', 'film', 'Vidéos'], ['text', 'sparkles', 'Textes'], ['image', 'image', 'Images'], ['audio', 'radio', 'Musique']].map(([k, ic, l]) => el('button', { class: k === tab ? 'on' : '', onclick: () => bin(k) }, icon(ic), el('span', {}, l))));
    const file = (accept, fn) => { const i = el('input', { type: 'file', accept, multiple: true, hidden: true, onchange: async e => { for (const f of e.target.files) await fn(f); } }); return [i, el('button', { class: 'btn ghost sm st-import', onclick: () => i.click() }, icon('upload'), 'Importer')]; };
    let body;
    if (tab === 'video') {
      const [inp, btn] = file('video/mp4,video/quicktime,video/webm,.mkv', f => importFile(f));
      body = [inp, btn, el('div', { class: 'st-items' }, videos().filter(v => !/\(aperçu\)/.test(v.name)).map(v => el('button', { class: 'st-item', title: v.name + ' — clic ou glisser sur la timeline', draggable: true, ondragstart: e => e.dataTransfer.setData('text/x-st', JSON.stringify({ video: v.name })), onclick: () => addVideo({ name: v.name }) }, icon('film'), el('span', {}, v.name.replace(/\.mp4$/i, '')), el('b', {}, '+'))))];
      if (!videos().length) body.push(el('p', { class: 'muted' }, 'Tes vidéos rendues apparaîtront ici.'));
    } else if (tab === 'text') {
      body = [el('div', { class: 'st-items' }, TEXT_PRESETS.map(pr => el('button', { class: 'st-item st-textpre', draggable: true, ondragstart: e => e.dataTransfer.setData('text/x-st', JSON.stringify({ text: TEXT_PRESETS.indexOf(pr) })), onclick: () => addText(pr) }, el('span', { style: `color:${pr.color};font-weight:700` }, pr.label), el('b', {}, '+'))))];
    } else if (tab === 'image') {
      const [inp, btn] = file('image/png,image/jpeg,image/webp,image/gif', f => importFile(f));
      body = [inp, btn, el('p', { class: 'muted' }, 'Logo, avatar, sticker : posé par-dessus la vidéo, déplaçable dans l’aperçu. Tu peux aussi glisser tes fichiers dans le studio.')];
    } else {
      const [inp, btn] = file('audio/*', f => importFile(f));
      body = [inp, btn, el('p', { class: 'muted' }, 'MP3, OGG, WAV, M4A… La musique se mélange au son du replay ; règle son volume et ses fondus.')];
    }
    ui.bin.replaceChildren(tabs, el('div', { class: 'st-binbody' }, ...body));
  }
  const atEnd = () => duration(P);
  const here = at => at ?? clamp(t, 0, Math.max(0, atEnd() - 1));
  async function addVideo(src, at) {
    const d = await mediaDuration(src); if (!d) return toast('Vidéo illisible dans l’aperçu.', true);
    change(() => {
      const c = { id: uid(), src, in: 0, out: d, srcDur: d, speed: 1, vol: 1, fit: autoFit(src), zoom: 1, fx: 0.5, fy: 0.5, trans: P.video.length ? { type: 'fade', d: 0.5 } : undefined };
      const i = at == null ? -1 : layout(P.video).findIndex(e => at < (e.start + e.end) / 2);
      P.video.splice(i < 0 ? P.video.length : i, 0, c); if (P.video[0]) delete P.video[0].trans; sel = { type: 'video', id: c.id };
    });
  }
  function addText(pr, at) { change(() => { const o = { id: uid(), start: here(at), dur: 3, x: 0.5, ...pr }; delete o.label; P.text.push(o); sel = { type: 'text', id: o.id }; }); }
  function addImage(file, at) { change(() => { const o = { id: uid(), file, start: here(at), dur: 4, x: 0.82, y: 0.16, w: 0.22, anim: 'fade', opacity: 1 }; P.image.push(o); sel = { type: 'image', id: o.id }; }); }
  function addAudio(file, label, dur, at) { change(() => { const o = { id: uid(), file, label, start: at ?? 0, in: 0, out: dur, srcDur: dur, vol: 0.6, fadeIn: 1, fadeOut: 2 }; P.audio.push(o); sel = { type: 'audio', id: o.id }; }); }
  const upload = (blob, name) => api('/api/studio/media', blob, { 'x-name': encodeURIComponent(name), 'content-type': 'application/octet-stream' });
  // import d'un fichier (bouton Importer ou glisser-déposer), posé à l'instant « at » s'il est donné
  async function importFile(f, at) {
    try {
      if (/^video\/|\.(mkv|mov)$/i.test(f.type || f.name)) { toast('Import de ' + f.name + '…'); const r = await upload(f, f.name); await addVideo({ kind: 'media', file: r.file, label: f.name }, at); }
      else if (/^image\//.test(f.type)) { const r = await upload(f, f.name); addImage(r.file, at); }
      else if (/^audio\//.test(f.type)) { toast('Préparation de ' + f.name + '…'); const { blob, dur } = await toWav(f); const r = await upload(blob, f.name.replace(/\.\w+$/, '') + '.wav'); addAudio(r.file, f.name, dur, at); }
      else toast('Format non pris en charge : ' + f.name, true);
    } catch (e) { toast(e.message, true); }
  }
  // fichiers glissés n'importe où dans le studio, éléments de la bibliothèque glissés sur la timeline
  function dropZone() {
    const win = root.querySelector('.st-win'), timeAt = ev => { const sc = ui.tl.querySelector('.st-scroll'); if (!sc || !ui.tl.contains(ev.target)) return undefined; return Math.max(0, (ev.clientX - sc.getBoundingClientRect().left - labW() + sc.scrollLeft) / zoom); };
    win.addEventListener('dragover', ev => { ev.preventDefault(); win.classList.add('st-dropping'); });
    win.addEventListener('dragleave', ev => { if (ev.target === win || !win.contains(ev.relatedTarget)) win.classList.remove('st-dropping'); });
    win.addEventListener('drop', async ev => {
      ev.preventDefault(); win.classList.remove('st-dropping'); const at = timeAt(ev), x = ev.dataTransfer.getData('text/x-st');
      if (x) { const d = JSON.parse(x); if (d.video) addVideo({ name: d.video }, at); else if (d.text != null) addText(TEXT_PRESETS[d.text], at); return; }
      for (const f of ev.dataTransfer.files) await importFile(f, at);
    });
  }

  // ---------- édition
  const find = s => s && P[s.type]?.find(c => c.id === s.id);
  const locked = type => !!lane(type).lock;
  function remove() { const c = find(sel); if (!c || locked(sel.type)) return; change(() => { P[sel.type] = P[sel.type].filter(x => x !== c); if (sel.type === 'video' && P.video[0]) delete P.video[0].trans; sel = null; }); }
  // clip visé : la sélection, sinon le clip vidéo sous le curseur
  function target() {
    if (sel && find(sel)) return sel;
    const e = layout(P.video).find(e => t > e.start && t < e.end); return e ? { type: 'video', id: e.clip.id } : null;
  }
  const span = (type, c) => type === 'video' ? (({ start, end }) => [start, end])(layout(P.video).find(e => e.clip === c)) : type === 'audio' ? [c.start, c.start + c.out - c.in] : [c.start, c.start + c.dur];
  // coupe le clip à l'instant t ; renvoie [gauche, droite] ou null
  function cutAt(type, c) {
    const [a, b] = span(type, c); if (!(t > a + 0.05 && t < b - 0.05)) return null;
    if (type === 'video') { const cut = c.in + (t - a) * (c.speed || 1), r = { ...structuredClone(c), id: uid(), in: cut, trans: undefined }; c.out = cut; P.video.splice(P.video.indexOf(c) + 1, 0, r); return [c, r]; }
    if (type === 'audio') { const cut = c.in + (t - a), r = { ...structuredClone(c), id: uid(), in: cut, start: t, fadeIn: 0 }; c.out = cut; c.fadeOut = 0; P.audio.push(r); return [c, r]; }
    const r = { ...structuredClone(c), id: uid(), start: t, dur: b - t }; c.dur = t - a; P[type].push(r); return [c, r];
  }
  function split() {
    const s = target(), c = find(s); if (!c) return toast('Place le curseur sur un clip.', true);
    if (locked(s.type)) return toast('Piste verrouillée.', true);
    change(() => { const r = cutAt(s.type, c); if (r) sel = { type: s.type, id: r[1].id }; });
  }
  // Q / W : coupe et retire la partie gauche ou droite (la piste vidéo se resserre)
  function trimAt(side) {
    const s = target(), c = find(s); if (!c || locked(s.type)) return;
    change(() => {
      const r = cutAt(s.type, c); if (!r) return;
      const drop = side === 'l' ? r[0] : r[1], keep = side === 'l' ? r[1] : r[0];
      P[s.type] = P[s.type].filter(x => x !== drop);
      if (side === 'l' && s.type === 'video') { keep.trans = drop.trans; seek(span('video', keep)[0]); }
      if (s.type === 'video' && P.video[0]) delete P.video[0].trans;
      sel = { type: s.type, id: keep.id };
    });
  }
  function duplicate() {
    const c = find(sel); if (!c || locked(sel.type)) return;
    change(() => { const d = { ...structuredClone(c), id: uid() };
      if (sel.type === 'video') { d.trans = undefined; P.video.splice(P.video.indexOf(c) + 1, 0, d); }
      else { d.start = span(sel.type, c)[1]; P[sel.type].push(d); }
      sel = { type: sel.type, id: d.id }; });
  }
  function copy() { const c = find(sel); if (c) clip = { type: sel.type, data: structuredClone(c) }; }
  function paste() {
    if (!clip || locked(clip.type)) return;
    change(() => { const d = { ...structuredClone(clip.data), id: uid() };
      if (clip.type === 'video') { d.trans = undefined; const e = layout(P.video).find(e => t >= e.start && t < e.end); P.video.splice(e ? P.video.indexOf(e.clip) + 1 : P.video.length, 0, d); }
      else { d.start = t; P[clip.type].push(d); }
      sel = { type: clip.type, id: d.id }; });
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
  function seek(x) { t = clamp(x, 0, Math.max(duration(P), tlEnd())); if (playing) clock = { t0: t, p0: performance.now() }; }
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
    const L = layout(P.video), act = new Set(), vmute = lane('video').mute;
    for (const e of L) {
      if (!(t >= e.start - 0.001 && t < e.end) && !(t >= e.start - 0.3 && t < e.start && playing)) continue;
      const c = e.clip, v = videoEl(c.src), want = c.in + Math.max(0, t - e.start) * (c.speed || 1);
      if (act.has(v)) continue; act.add(v);
      v.volume = c.mute || vmute ? 0 : clamp(c.vol ?? 1, 0, 1); v.playbackRate = c.speed || 1;
      if (playing) { if (Math.abs(v.currentTime - want) > 0.25) v.currentTime = want; if (v.paused && t >= e.start) v.play().catch(() => {}); }
      else if (Math.abs(v.currentTime - want) > 0.02 && !v.seeking) v.currentTime = want;
    }
    for (const v of pool.values()) if (!act.has(v) && !v.paused) v.pause();
    for (const c of P.audio) {
      const a = audEl(c), loc = t - c.start, on = playing && !lane('audio').mute && loc >= 0 && loc < c.out - c.in;
      if (on) { const fi = c.fadeIn ? clamp(loc / c.fadeIn, 0, 1) : 1, fo = c.fadeOut ? clamp((c.out - c.in - loc) / c.fadeOut, 0, 1) : 1; a.volume = clamp((c.vol ?? 0.6) * Math.min(fi, fo), 0, 1); if (Math.abs(a.currentTime - (c.in + loc)) > 0.25) a.currentTime = c.in + loc; if (a.paused) a.play().catch(() => {}); }
      else if (!a.paused) a.pause();
    }
  }
  function drawClip(g, c, e, W, H, alpha = 1) {
    const v = videoEl(c.src); if (!v.videoWidth) return;
    const k = clipLen(c) > 0 ? clamp((t - e.start) / clipLen(c), 0, 1) : 0, r = frameRect(v.videoWidth, v.videoHeight, W, H, c, k), col = hasColor(c) ? cssColor(c) : '';
    g.save(); g.globalAlpha = alpha;
    if (c.fit === 'contain' && (c.zoom || 1) <= 1) { const b = frameRect(v.videoWidth, v.videoHeight, W, H, { fit: 'cover' }); g.filter = `blur(${Math.round(W / 60)}px) brightness(.8) ${col}`; g.drawImage(v, b.x, b.y, b.w, b.h); }
    g.filter = col || 'none'; g.drawImage(v, r.x, r.y, r.w, r.h); g.restore();
  }
  function drawPreview() {
    const g = ui.g, W = ui.canvas.width, H = ui.canvas.height, S = W / FORMATS[P.format][0], T = duration(P);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const L = layout(P.video);
    for (let i = 0; i < L.length && !lane('video').hide; i++) {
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
    if (!lane('image').hide) for (const o of P.image) if (t >= o.start && t < o.start + o.dur) { const im = imgEl(o.file); if (im.complete && im.naturalWidth) { const b = drawImage(g, o, im, FW, FH, animState(o, t - o.start)); if (b) ui.boxes.push({ b, type: 'image', id: o.id }); } }
    if (!lane('text').hide) for (const o of P.text) if (t >= o.start && t < o.start + o.dur) { const b = drawText(g, o, FW, FH, animState(o, t - o.start)); if (b) ui.boxes.push({ b, type: 'text', id: o.id }); }
    const s = find(sel);
    for (const x of ui.boxes) if (s && x.id === s.id) { g.strokeStyle = '#ff66ab'; g.lineWidth = 4; g.setLineDash([14, 10]); g.strokeRect(x.b.x - 10, x.b.y - 10, x.b.w + 20, x.b.h + 20); g.setLineDash([]); }
    g.restore();
    const gi = Math.min(P.fadeIn || 0, T / 3), go = Math.min(P.fadeOut || 0, T / 3), fa = gi && t < gi ? 1 - t / gi : go && t > T - go ? 1 - (T - t) / go : 0;
    if (fa > 0) { g.fillStyle = `rgba(0,0,0,${fa})`; g.fillRect(0, 0, W, H); }
    if (guides) { // tiers et zone sûre (non exportés)
      g.save(); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath();
      for (const k of [1, 2]) { g.moveTo(W * k / 3, 0); g.lineTo(W * k / 3, H); g.moveTo(0, H * k / 3); g.lineTo(W, H * k / 3); }
      g.stroke(); g.setLineDash([6, 6]); g.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9); g.restore();
    }
    if (!L.length) { g.fillStyle = '#8d8c86'; g.font = `${Math.round(W / 34)}px Geist, sans-serif`; g.textAlign = 'center'; g.fillText('Ajoute une vidéo depuis la bibliothèque à gauche', W / 2, H / 2); }
    ui.time.replaceChildren(el('b', {}, fmt(t)), ' / ' + fmt(T));
  }
  // déplacer un texte ou une image dans l'aperçu ; molette sur l'élément sélectionné : taille
  function canvasDrag() {
    const pos = ev => { const r = ui.canvas.getBoundingClientRect(); return [r, (ev.clientX - r.left) / r.width * FORMATS[P.format][0], (ev.clientY - r.top) / r.height * FORMATS[P.format][1]]; };
    const hitAt = (x, y) => [...(ui.boxes || [])].reverse().find(({ b }) => x >= b.x - 10 && x <= b.x + b.w + 10 && y >= b.y - 10 && y <= b.y + b.h + 10);
    ui.canvas.addEventListener('pointerdown', ev => {
      const [r, x, y] = pos(ev), hit = hitAt(x, y);
      if (!hit) { sel = null; render(); return; }
      sel = { type: hit.type, id: hit.id }; if (locked(hit.type)) return render();
      const o = find(sel), before = snap(), ox = o.x ?? 0.5, oy = o.y ?? 0.5;
      const move = m => { let nx = clamp(ox + (m.clientX - ev.clientX) / r.width, 0, 1), ny = clamp(oy + (m.clientY - ev.clientY) / r.height, 0, 1); if (snapOn && Math.abs(nx - 0.5) < 0.012) nx = 0.5; if (snapOn && Math.abs(ny - 0.5) < 0.012) ny = 0.5; o.x = nx; o.y = ny; };
      const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); commit(before); };
      addEventListener('pointermove', move); addEventListener('pointerup', up); render();
    });
    let wheelT = 0, wheelB;
    ui.canvas.addEventListener('wheel', ev => {
      const o = find(sel); if (!o || !(sel.type === 'text' || sel.type === 'image') || locked(sel.type)) return;
      const [, x, y] = pos(ev); if (!hitAt(x, y)) return;
      ev.preventDefault(); if (!wheelB) wheelB = snap();
      const k = Math.exp(-ev.deltaY * 0.0015);
      if (sel.type === 'text') o.size = clamp((o.size || 72) * k, 20, 400); else o.w = clamp((o.w || 0.3) * k, 0.03, 1.5);
      clearTimeout(wheelT); wheelT = setTimeout(() => { const b = wheelB; wheelB = null; commit(b); }, 300);
    }, { passive: false });
  }

  // ---------- vignettes et formes d'onde de la timeline
  function thumbsFor(src) {
    const k = srcKey(src); let e = thumbs.get(k);
    if (!e) { e = { frames: [], step: 1 }; thumbs.set(k, e); thumbQ.push([src, e]); pumpThumbs(); }
    return e;
  }
  let thumbBusy = false;
  async function pumpThumbs() {
    if (thumbBusy || !thumbQ.length) return; thumbBusy = true;
    const [src, e] = thumbQ.shift(), v = document.createElement('video'); v.muted = true; v.preload = 'auto';
    const wait = (ev, ms) => new Promise((ok, ko) => { const tm = setTimeout(() => ko(Error('délai')), ms); v.addEventListener(ev, () => { clearTimeout(tm); ok(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(tm); ko(Error('vidéo')); }, { once: true }); });
    try {
      const ready = wait('loadeddata', 20000);
      if (src.kind === 'media') v.src = srcUrl(src); else bindPlayable(v, src.name);
      await ready;
      const d = v.duration, n = clamp(Math.ceil(d / 1.5), 1, 90); e.step = d / n;
      const cv = document.createElement('canvas'); cv.height = 44; cv.width = Math.round(44 * (v.videoWidth / v.videoHeight || 16 / 9)); const g = cv.getContext('2d');
      for (let i = 0; i < n && P; i++) {
        const sk = wait('seeked', 8000); v.currentTime = Math.min(d - 0.05, (i + 0.5) * e.step); await sk;
        g.drawImage(v, 0, 0, cv.width, cv.height); e.frames[i] = cv.toDataURL('image/jpeg', 0.6); e.ratio = cv.width / cv.height;
        if (i % 8 === 7) queueTl();
      }
      queueTl();
    } catch { } finally { v.removeAttribute('src'); v.load(); thumbBusy = false; if (P) pumpThumbs(); }
  }
  function waveFor(file) {
    let w = waves.get(file); if (w) return w;
    waves.set(file, w = { peaks: null, rate: 60 });
    fetch('/api/studio/media/' + encodeURIComponent(file)).then(r => r.arrayBuffer()).then(async b => {
      const ctx = new AudioContext(), buf = await ctx.decodeAudioData(b); ctx.close();
      const ch = buf.getChannelData(0), per = Math.max(1, Math.floor(buf.sampleRate / w.rate)), out = new Float32Array(Math.ceil(ch.length / per));
      for (let i = 0; i < out.length; i++) { let m = 0; for (let j = i * per, e = Math.min(ch.length, j + per); j < e; j += 16) { const a = Math.abs(ch[j]); if (a > m) m = a; } out[i] = m; }
      w.peaks = out; queueTl();
    }).catch(() => {});
    return w;
  }
  function filmstrip(c, len) {
    const e = thumbsFor(c.src); if (!e.frames.length) return null;
    const tw = Math.round(40 * (e.ratio || 16 / 9)), n = Math.min(160, Math.ceil(len * zoom / tw)), box = el('div', { class: 'st-film' });
    for (let j = 0; j < n; j++) { const s = c.in + (j * tw + tw / 2) / zoom * (c.speed || 1), f = e.frames[clamp(Math.floor(s / e.step), 0, e.frames.length - 1)]; if (f) box.append(el('img', { src: f, alt: '', style: `left:${j * tw}px;width:${tw}px` })); }
    return box;
  }
  function waveform(c, len) {
    const w = waveFor(c.file); if (!w.peaks) return null;
    const W = Math.min(8000, Math.max(2, Math.round(len * zoom))), H = 28, cv = el('canvas', { class: 'st-wave', width: W, height: H }), g = cv.getContext('2d');
    g.fillStyle = 'rgba(255,255,255,.55)';
    for (let x = 0; x < W; x += 2) { const a = Math.floor((c.in + x / zoom) * w.rate), b = Math.max(a + 1, Math.floor((c.in + (x + 2) / zoom) * w.rate)); let m = 0; for (let i = a; i < b && i < w.peaks.length; i++) m = Math.max(m, w.peaks[i]); const h = Math.max(1, m * H * (c.vol ?? 0.6) * 1.4); g.fillRect(x, (H - Math.min(H, h)) / 2, 1.5, Math.min(H, h)); }
    return cv;
  }

  // ---------- timeline
  const LANES = [['text', 'Texte', 'hide'], ['image', 'Image', 'hide'], ['video', 'Vidéo', 'mute'], ['audio', 'Musique', 'mute']];
  const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  const tlEnd = () => Math.max(duration(P), ...P.text.map(o => o.start + o.dur), ...P.image.map(o => o.start + o.dur), ...P.audio.map(o => o.start + o.out - o.in), 1);
  const labW = () => parseFloat(getComputedStyle(root).getPropertyValue('--st-lab')) || 120;
  function setZoom(z, anchorX) {
    const sc = ui.tl.querySelector('.st-scroll'); z = clamp(z, ZMIN, ZMAX);
    const ax = anchorX ?? (t * zoom - (sc?.scrollLeft || 0)), at = ((sc?.scrollLeft || 0) + ax) / zoom;
    zoom = z; ui.zoomIn.value = zToR(z); renderTimeline();
    const sc2 = ui.tl.querySelector('.st-scroll'); if (sc2) sc2.scrollLeft = Math.max(0, at * zoom - ax);
  }
  function fitZoom() { if (!P || !ui.tl) return; const w = ui.tl.clientWidth - labW() - 40; setZoom(w / Math.max(5, tlEnd()), 0); const sc = ui.tl.querySelector('.st-scroll'); if (sc) sc.scrollLeft = 0; }
  function renderTimeline() {
    const view = Math.max(400, ui.tl.clientWidth - labW()), T = Math.max(tlEnd() + 3, view * 1.5 / zoom);
    const px = s => s * zoom, wTot = Math.ceil(px(T));
    const ruler = el('div', { class: 'st-ruler', style: `width:${wTot}px` });
    const major = STEPS.find(s => s * zoom >= 90) || 600, minor = major / (major >= 60 || major === 15 ? 3 : major === 0.2 || major === 2 ? 4 : 5);
    const rl = s => major < 1 ? fmt(s) : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
    for (let k = 0, n = Math.round(major / minor); k * minor <= T; k++) ruler.append(k % n ? el('i', { style: `left:${px(k * minor)}px` }) : el('span', { style: `left:${px(k * minor)}px` }, rl(k * minor)));
    for (const m of P.markers || []) ruler.append(el('b', { class: 'st-mark', style: `left:${px(m)}px`, title: 'Marqueur ' + fmt(m) + ' (clic droit : supprimer)', onpointerdown: e => { e.stopPropagation(); seek(m); }, oncontextmenu: e => menu(e, [['Aller au marqueur', '', () => seek(m)], ['Supprimer le marqueur', '', () => change(() => { P.markers = P.markers.filter(x => x !== m); })]]) }));
    ruler.addEventListener('contextmenu', ev => menu(ev, [['Ajouter un marqueur', 'M', toggleMarker]]));
    ruler.addEventListener('pointerdown', ev => { if (ev.button) return; const r = ruler.getBoundingClientRect(); const mv = m => seek((m.clientX - r.left) / zoom); mv(ev); const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); });
    const lanes = LANES.map(([type, label, flag]) => {
      const st = lane(type), ln = el('div', { class: `st-lane st-${type}${st.hide || st.mute ? ' dim' : ''}${st.lock ? ' locked' : ''}`, style: `width:${wTot}px` });
      if (type === 'video') for (const e of layout(P.video)) ln.append(block('video', e.clip, e.start, e.end - e.start, srcName(e.clip.src), e.trans));
      else if (type === 'audio') for (const c of P.audio) ln.append(block('audio', c, c.start, c.out - c.in, c.label || c.file));
      else for (const c of P[type]) ln.append(block(type, c, c.start, c.dur, type === 'text' ? c.text.split('\n')[0] : 'Image'));
      ln.addEventListener('contextmenu', ev => { if (ev.target !== ln) return; const r = ln.getBoundingClientRect(); seek((ev.clientX - r.left) / zoom);
        menu(ev, [clip?.type === type ? ['Coller ici', 'Ctrl+V', paste] : null, ['Ajouter un marqueur', 'M', toggleMarker], type === 'text' ? ['Ajouter un titre ici', '', () => addText(TEXT_PRESETS[0], t)] : null]); });
      ln.addEventListener('pointerdown', ev => { if (ev.button) return; if (ev.target === ln) { sel = null; const r = ln.getBoundingClientRect(); seek((ev.clientX - r.left) / zoom); render(); } });
      const flagBtn = el('button', { class: 'st-lb' + (st[flag] ? ' on' : ''), title: flag === 'hide' ? (st.hide ? 'Afficher la piste' : 'Masquer la piste') : (st.mute ? 'Réactiver le son' : 'Couper le son de la piste'), onclick: () => change(() => { st[flag] = !st[flag]; }) }, icon(flag === 'hide' ? (st.hide ? 'eyeoff' : 'eye') : (st.mute ? 'mute' : 'vol')));
      const lockBtn = el('button', { class: 'st-lb' + (st.lock ? ' on' : ''), title: st.lock ? 'Déverrouiller la piste' : 'Verrouiller la piste', onclick: () => change(() => { st.lock = !st.lock; }) }, icon(st.lock ? 'lock' : 'unlock'));
      return el('div', { class: 'st-row' }, el('div', { class: 'st-lab' }, el('span', {}, label), flagBtn, lockBtn), ln);
    });
    ui.head = el('i', { class: 'st-head' });
    const scroller = el('div', { class: 'st-scroll' }, el('div', { class: 'st-rows' }, el('div', { class: 'st-row st-rulerrow' }, el('div', { class: 'st-lab' }), ruler), ...lanes, ui.head));
    // molette : zoom centré sur le pointeur (comme CapCut) ; Maj+molette ou pavé tactile horizontal : défilement
    scroller.addEventListener('wheel', ev => {
      if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) { ev.preventDefault(); scroller.scrollLeft += ev.deltaX || ev.deltaY; return; }
      if (ev.altKey) return; // Alt+molette : défilement vertical des pistes
      ev.preventDefault();
      const r = scroller.getBoundingClientRect(), ax = Math.max(0, ev.clientX - r.left - labW());
      setZoom(zoom * Math.exp(-ev.deltaY * (ev.deltaMode ? 0.05 : 0.0018)), ax);
    }, { passive: false });
    const prev = ui.tl.querySelector('.st-scroll'), sl = prev?.scrollLeft || 0, stp = prev?.scrollTop || 0;
    ui.tl.replaceChildren(scroller); scroller.scrollLeft = sl; scroller.scrollTop = stp; updateHead();
  }
  function updateHead() {
    if (!ui.head) return; const x = t * zoom; ui.head.style.left = `calc(var(--st-lab) + ${x}px)`;
    if (playing) { const sc = ui.head.closest('.st-scroll'); if (sc) { const vw = sc.clientWidth - labW(); if (x < sc.scrollLeft || x > sc.scrollLeft + vw - 30) sc.scrollLeft = Math.max(0, x - 40); } }
  }
  function block(type, c, start, len, label, trans) {
    const on = sel?.id === c.id, w = Math.max(6, len * zoom);
    const b = el('div', { class: 'st-clip' + (on ? ' on' : ''), style: `left:${start * zoom}px;width:${w}px`, title: label },
      type === 'video' ? filmstrip(c, len) : type === 'audio' ? waveform(c, len) : null,
      el('i', { class: 'st-h l' }), el('span', {}, label, type === 'video' && (c.speed || 1) !== 1 ? el('small', {}, ` ${(c.speed).toFixed(2).replace(/0$/, '')}×`) : null), el('i', { class: 'st-h r' }),
      trans ? el('em', { class: 'st-trans', style: `width:${trans * zoom}px`, title: TRANSITIONS[c.trans.type] }) : null);
    b.addEventListener('contextmenu', ev => { ev.stopPropagation(); sel = { type, id: c.id }; renderInspector(); const lk = locked(type);
      menu(ev, [lk ? null : ['Couper au curseur', 'S', split], lk ? null : ['Dupliquer', 'Ctrl+D', duplicate], ['Copier', 'Ctrl+C', copy], clip && !lk ? ['Coller au curseur', 'Ctrl+V', paste] : null,
        type === 'video' && !lk ? ['Vitesse normale', '', () => change(() => { c.speed = 1; })] : null, type !== 'video' && type !== 'audio' && !lk ? ['Étendre jusqu’à la fin', '', () => change(() => { c.dur = Math.max(0.2, duration(P) - c.start); })] : null,
        ['Aller au début du clip', '', () => seek(span(type, c)[0])], lk ? null : ['Supprimer', 'Suppr', remove]]); });
    b.addEventListener('pointerdown', ev => {
      ev.stopPropagation(); sel = { type, id: c.id };
      if (ev.button) { renderInspector(); return; }
      if (locked(type)) { renderInspector(); renderTimeline(); return; }
      const side = ev.target.classList.contains('l') ? 'l' : ev.target.classList.contains('r') ? 'r' : 'm', x0 = ev.clientX, before = snap(), o = structuredClone(c);
      const pts = () => [t, 0, ...(P.markers || []), ...layout(P.video).flatMap(e => [e.start, e.end]), ...P.text.filter(x => x !== c).flatMap(x => [x.start, x.start + x.dur]), ...P.image.filter(x => x !== c).flatMap(x => [x.start, x.start + x.dur]), ...P.audio.filter(x => x !== c).flatMap(x => [x.start, x.start + x.out - x.in])];
      const snapT = s => { if (!snapOn) return s; let best = null; for (const p of pts()) if (Math.abs(p - s) * zoom < 8 && (best == null || Math.abs(p - s) < Math.abs(best - s))) best = p; return best ?? s; };
      let reorder = null; dragging = true;
      const move = m => {
        const ds = (m.clientX - x0) / zoom;
        if (type === 'video') {
          const sp = c.speed || 1, max = c.srcDur || Infinity;
          if (side === 'l') c.in = clamp(o.in + ds * sp, 0, o.out - 0.2);
          else if (side === 'r') c.out = clamp(o.out + ds * sp, o.in + 0.2, max);
          else reorder = ds;
        } else if (type === 'audio') {
          const L0 = o.out - o.in;
          if (side === 'l') { const d = clamp(snapT(o.start + ds) - o.start, -o.in, L0 - 0.2); c.in = o.in + d; c.start = Math.max(0, o.start + d); }
          else if (side === 'r') c.out = clamp(snapT(o.start + L0 + ds) - o.start + o.in, o.in + 0.2, c.srcDur || Infinity);
          else { let ns = snapT(o.start + ds); const ne = snapT(o.start + ds + L0); if (ne !== o.start + ds + L0 && ns === o.start + ds) ns = ne - L0; c.start = Math.max(0, ns); }
        } else {
          if (side === 'l') { const ns = clamp(snapT(o.start + ds), 0, o.start + o.dur - 0.2); c.dur = o.dur + (o.start - ns); c.start = ns; }
          else if (side === 'r') c.dur = Math.max(0.2, snapT(o.start + o.dur + ds) - o.start);
          else { let ns = snapT(o.start + ds); const ne = snapT(o.start + ds + o.dur); if (ne !== o.start + ds + o.dur && ns === o.start + ds) ns = ne - o.dur; c.start = Math.max(0, ns); }
        }
        if (side !== 'm' || type !== 'video') { dragging = false; renderTimeline(); dragging = true; }
        else { b.style.transform = `translateX(${ds * zoom}px)`; b.classList.add('drag'); }
      };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up); dragging = false;
        if (type === 'video' && side === 'm' && reorder != null) {
          const L = layout(P.video), mid = L.find(e => e.clip === c), tg = (mid.start + mid.end) / 2 + reorder;
          const rest = P.video.filter(x => x !== c), idx = layout(rest).findIndex(e => tg < (e.start + e.end) / 2);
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
  const sec = (title, ...kids) => el('details', { class: 'st-sec', open: true }, el('summary', {}, title), ...kids.filter(Boolean));
  const looks = Object.fromEntries(Object.entries(LOOKS).map(([k, v]) => [k, v.label]));
  const lookOf = c => Object.keys(LOOKS).find(k => k !== 'none' && ['bri', 'con', 'sat'].every(p => (LOOKS[k][p] ?? (p === 'bri' ? 0 : 1)) === (c[p] ?? (p === 'bri' ? 0 : 1)))) || 'none';
  function renderInspector() {
    const c = find(sel);
    if (!c) return ui.insp.replaceChildren(el('h3', {}, 'Projet'),
      sec('Fondus', num('Fondu d’ouverture', P.fadeIn || 0, 0, 3, 0.1, v => { P.fadeIn = v; }, ' s'), num('Fondu de fin', P.fadeOut || 0, 0, 3, 0.1, v => { P.fadeOut = v; }, ' s')),
      el('p', { class: 'muted st-help' }, 'Clique un clip pour le régler. Molette sur la timeline : zoom. Raccourcis : bouton clavier en haut, ou touche ?.'));
    const h = { video: 'Clip vidéo', text: 'Texte', image: 'Image', audio: 'Musique' }[sel.type], kids = [el('h3', {}, h, locked(sel.type) ? el('small', { class: 'muted' }, ' · piste verrouillée') : null)];
    const timing = (max) => sec('Durée', num('Début', c.start, 0, Math.max(1, tlEnd()), 0.1, v => { c.start = v; renderTimeline(); }, ' s'), num('Durée', c.dur, 0.2, max, 0.1, v => { c.dur = v; renderTimeline(); }, ' s'));
    const place = () => sec('Transformation', num('Position X', c.x ?? 0.5, 0, 1, 0.01, v => { c.x = v; }), num('Position Y', c.y ?? 0.5, 0, 1, 0.01, v => { c.y = v; }),
      num('Rotation', c.rot || 0, -180, 180, 1, v => { c.rot = v; }, '°'), num('Opacité', c.opacity ?? 1, 0.1, 1, 0.05, v => { c.opacity = v; }),
      sel.type === 'text' ? num('Taille', c.size || 72, 20, 400, 1, v => { c.size = v; }, ' px') : num('Taille', c.w || 0.3, 0.03, 1.5, 0.01, v => { c.w = v; }),
      el('button', { class: 'btn ghost sm', onclick: () => change(() => { c.x = 0.5; c.y = 0.5; c.rot = 0; }) }, 'Centrer'));
    if (sel.type === 'video') {
      const i = P.video.indexOf(c);
      kids.push(el('div', { class: 'muted st-src' }, srcName(c.src)),
        sec('Vitesse et son', num('Vitesse', c.speed || 1, 0.25, 4, 0.05, v => { c.speed = v; renderTimeline(); }, '×'),
          el('div', { class: 'st-chips' }, [0.5, 1, 1.5, 2].map(s => el('button', { class: (c.speed || 1) === s ? 'on' : '', onclick: () => change(() => { c.speed = s; }) }, s + '×'))),
          num('Volume', c.vol ?? 1, 0, 2, 0.05, v => { c.vol = v; }), check('Couper le son', c.mute, v => { c.mute = v; }),
          num('Fondu du son (début)', c.fadeIn || 0, 0, 3, 0.1, v => { c.fadeIn = v; }, ' s'), num('Fondu du son (fin)', c.fadeOut || 0, 0, 3, 0.1, v => { c.fadeOut = v; }, ' s')),
        sec('Cadrage', pick('Mode', c.fit || 'cover', { cover: 'Remplir (recadré)', contain: 'Entier, fond flou' }, v => { c.fit = v; }),
          num('Zoom', c.zoom || 1, 1, 3, 0.05, v => { c.zoom = v; }, '×'), check('Zoom progressif (Ken Burns)', c.kb, v => { c.kb = v; }),
          num('Cadre horizontal', c.fx ?? 0.5, 0, 1, 0.01, v => { c.fx = v; }), num('Cadre vertical', c.fy ?? 0.5, 0, 1, 0.01, v => { c.fy = v; })),
        sec('Couleur', pick('Filtre', lookOf(c), looks, v => { const l = LOOKS[v]; c.bri = l.bri || 0; c.con = l.con ?? 1; c.sat = l.sat ?? 1; }),
          num('Luminosité', c.bri || 0, -0.3, 0.3, 0.01, v => { c.bri = v; }), num('Contraste', c.con ?? 1, 0.5, 2, 0.01, v => { c.con = v; }, '×'), num('Saturation', c.sat ?? 1, 0, 2, 0.01, v => { c.sat = v; }, '×')));
      if (i > 0) kids.push(sec('Transition d’entrée', pick('Type', c.trans?.type || 'none', TRANSITIONS, v => { c.trans = { type: v, d: c.trans?.d || 0.5 }; }),
        c.trans?.type && c.trans.type !== 'none' ? num('Durée', c.trans.d || 0.5, 0.1, 2, 0.05, v => { c.trans.d = v; renderTimeline(); }, ' s') : null));
    } else if (sel.type === 'text') {
      const ta = el('textarea', { rows: 3 }, c.text); let before = null;
      ta.addEventListener('focus', () => { before = snap(); }); ta.addEventListener('input', () => { c.text = ta.value; scheduleSave(); }); ta.addEventListener('change', () => commit(before));
      const color = (label, k, def) => { let b; return el('label', { class: 'st-f st-color' }, el('span', {}, label), el('input', { type: 'color', value: c[k] || def, onfocus: () => { b = snap(); }, oninput: e => { c[k] = e.target.value; }, onchange: () => commit(b) })); };
      kids.push(ta, sec('Style', color('Couleur', 'color', '#ffffff'),
        pick('Police', c.font || 'nunito', { nunito: 'Nunito (arrondie)', serif: 'Serif', mono: 'Mono' }, v => { c.font = v; }),
        pick('Graisse', String(c.weight || 800), { 500: 'Normale', 700: 'Grasse', 800: 'Très grasse', 900: 'Noire' }, v => { c.weight = +v; }),
        check('Bandeau derrière', c.box, v => { c.box = v; }), check('Contour', c.stroke !== false, v => { c.stroke = v; }), check('Ombre', c.shadow !== false, v => { c.shadow = v; })),
        place(), sec('Animation', pick('Entrée et sortie', c.anim || 'fade', TEXT_ANIMS, v => { c.anim = v; })), timing(60));
    } else if (sel.type === 'image') {
      kids.push(place(), sec('Animation', pick('Entrée et sortie', c.anim || 'fade', TEXT_ANIMS, v => { c.anim = v; })), timing(600));
    } else {
      kids.push(el('div', { class: 'muted st-src' }, c.label || c.file), sec('Son', num('Volume', c.vol ?? 0.6, 0, 1.5, 0.05, v => { c.vol = v; renderTimeline(); }),
        num('Fondu d’entrée', c.fadeIn || 0, 0, 5, 0.1, v => { c.fadeIn = v; }, ' s'), num('Fondu de sortie', c.fadeOut || 0, 0, 8, 0.1, v => { c.fadeOut = v; }, ' s')),
        sec('Position', num('Début dans le montage', c.start, 0, Math.max(1, tlEnd()), 0.1, v => { c.start = v; renderTimeline(); }, ' s'),
          el('button', { class: 'btn ghost sm', onclick: () => change(() => { c.out = Math.min(c.srcDur || c.out, c.in + Math.max(0.5, duration(P) - c.start)); }) }, 'Caler la fin sur celle du montage')));
    }
    kids.push(el('div', { class: 'st-actions' }, el('button', { class: 'btn ghost sm', onclick: duplicate }, icon('copy'), 'Dupliquer'), el('button', { class: 'btn ghost sm st-del', onclick: remove }, icon('x'), 'Supprimer')));
    ui.insp.replaceChildren(...kids.filter(Boolean));
  }
  function render() { if (!P || !ui.tl) return; renderTimeline(); renderInspector(); }

  function menu(ev, items) {
    ev.preventDefault(); root.querySelector('.st-menu')?.remove();
    const m = el('div', { class: 'st-menu', role: 'menu', style: `left:${ev.clientX}px;top:${ev.clientY}px` }, items.filter(Boolean).map(([l, k, fn]) => el('button', { role: 'menuitem', onclick: () => { m.remove(); fn(); } }, el('span', {}, l), k ? el('kbd', {}, k) : null)));
    root.append(m); const r = m.getBoundingClientRect();
    if (r.right > innerWidth) m.style.left = innerWidth - r.width - 6 + 'px'; if (r.bottom > innerHeight) m.style.top = innerHeight - r.height - 6 + 'px';
    const off = e => { if (!m.contains(e.target)) { m.remove(); removeEventListener('pointerdown', off, true); } }; setTimeout(() => addEventListener('pointerdown', off, true));
  }
  function toggleMarker() { change(() => { const ms = P.markers ||= [], i = ms.findIndex(m => Math.abs(m - t) * zoom < 6); if (i >= 0) ms.splice(i, 1); else { ms.push(+t.toFixed(3)); ms.sort((a, b) => a - b); } }); }
  const KEYS = [['Espace', 'Lecture / pause'], ['← →', 'Image précédente / suivante (Maj : 1 s)'], ['Origine / Fin', 'Début / fin du montage'], ['S ou Ctrl+B', 'Couper au curseur'], ['Q / W', 'Supprimer à gauche / à droite du curseur'],
    ['Suppr', 'Supprimer le clip'], ['Ctrl+C / Ctrl+V', 'Copier / coller au curseur'], ['Ctrl+D', 'Dupliquer'], ['Ctrl+Z / Ctrl+Y', 'Annuler / rétablir'], ['Molette', 'Zoomer la timeline autour du pointeur'],
    ['Maj+molette', 'Faire défiler la timeline'], ['+ / -', 'Zoomer / dézoomer'], ['Maj+Z', 'Ajuster la timeline à la fenêtre'], ['N', 'Magnétisme'], ['G', 'Repères dans l’aperçu'], ['F11', 'Plein écran'], ['M', 'Ajouter / retirer un marqueur'], ['J / K / L', 'Reculer de 2 s / pause / lecture'], ['Clic droit', 'Menu du clip, de la piste ou de la règle'], ['Échap', 'Désélectionner']];
  function shortcuts() {
    const box = el('div', { class: 'st-keys', onclick: e => { if (e.target === box) box.remove(); } }, el('div', { class: 'st-keysbox' }, el('header', {}, el('b', {}, 'Raccourcis clavier'), el('button', { class: 'icon-btn', onclick: () => box.remove(), 'aria-label': 'Fermer' }, icon('x'))),
      el('dl', {}, KEYS.flatMap(([k, d]) => [el('dt', {}, el('kbd', {}, k)), el('dd', {}, d)]))));
    root.querySelector('.st-keys')?.remove(); root.append(box);
  }

  function onKey(e) {
    if (!P || root.hidden || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase(), ctl = e.ctrlKey || e.metaKey;
    const act = {
      ' ': toggle, delete: remove, backspace: remove, escape: () => { const o = root.querySelector('.st-menu, .st-keys'); if (o) o.remove(); else { sel = null; render(); } },
      arrowleft: () => seek(t - (e.shiftKey ? 1 : 1 / 60)), arrowright: () => seek(t + (e.shiftKey ? 1 : 1 / 60)), home: () => seek(0), end: () => seek(duration(P)), f11: toggleFull, '?': shortcuts,
    }[k] || (ctl ? { z: () => (e.shiftKey ? redo() : undo()), y: redo, c: copy, v: paste, d: duplicate, b: split, x: () => { copy(); remove(); } }[k]
      : { s: split, q: () => trimAt('l'), w: () => trimAt('r'), n: () => ui.snap.click(), m: toggleMarker, j: () => seek(t - 2), k: stop, l: () => playing || play(), g: () => ui.grid.click(), '+': () => setZoom(zoom * 1.4), '=': () => setZoom(zoom * 1.4), '-': () => setZoom(zoom / 1.4), z: () => e.shiftKey && fitZoom() }[k]);
    if (act) { e.preventDefault(); act(); }
  }

  // ---------- export
  const QUALITY = { fast: 'Rapide (fichier léger)', std: 'Standard', high: 'Haute (fichier lourd)' };
  function exportDialog() {
    if (!P.video.length) return toast('Ajoute au moins une vidéo.', true);
    const ex = P.export ||= {}, [W, H] = FORMATS[P.format], k = ex.res === '720' ? 2 / 3 : 1;
    const seg = (key, items, def) => el('div', { class: 'seg' }, Object.entries(items).map(([v, l]) => el('button', { class: String(ex[key] ?? def) === v ? 'on' : '', onclick: e => { ex[key] = /^\d+$/.test(v) && key === 'fps' ? +v : v; scheduleSave(); exportDialog(); } }, l)));
    const box = el('div', { class: 'st-keys', onclick: e => { if (e.target === box) box.remove(); } }, el('div', { class: 'st-keysbox st-exp' },
      el('header', {}, el('b', {}, 'Exporter le montage'), el('button', { class: 'icon-btn', onclick: () => box.remove(), 'aria-label': 'Fermer' }, icon('x'))),
      el('label', { class: 'st-f' }, el('span', {}, 'Nom du fichier'), el('input', { value: P.name, maxlength: 80, onchange: e => { P.name = e.target.value.trim() || 'Mon montage'; scheduleSave(); } })),
      el('div', { class: 'st-f' }, el('span', {}, 'Résolution'), seg('res', { 1080: `${W}×${H} (Full HD)`, 720: `${Math.round(W * 2 / 3)}×${Math.round(H * 2 / 3)} (HD)` }, '1080')),
      el('div', { class: 'st-f' }, el('span', {}, 'Images par seconde'), seg('fps', { 60: '60 i/s', 30: '30 i/s' }, '60')),
      el('div', { class: 'st-f' }, el('span', {}, 'Qualité'), seg('q', QUALITY, 'std')),
      el('p', { class: 'muted st-help' }, `${P.format} · ${fmt(duration(P))} · ${Math.round(W * k)}×${Math.round(H * k)} · H.264 + AAC (MP4). Le fichier arrive dans tes vidéos.`),
      el('div', { class: 'st-actions' }, el('span', { class: 'grow' }), el('button', { class: 'btn ghost', onclick: () => box.remove() }, 'Annuler'), el('button', { class: 'btn primary', onclick: () => { box.remove(); doExport(); } }, icon('film'), 'Exporter'))));
    root.querySelector('.st-keys')?.remove(); root.append(box);
  }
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
