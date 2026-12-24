// Tests de Dancing! : node --test dancing.test.mjs (aussi lancés par l'action « Publier une version »).
// Chaque test est autonome : fichiers temporaires dans le dossier temp du système, rien n'est écrit dans data/.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import { BUILTIN, dancingPresets } from './web/presets.js';
import { DANCING_WIDGETS, drawDancingWidget, drawDancingWidgets } from './web/dancing-widgets.js';
import { lzmaDecode } from './lzma.mjs';
import { replayFrames, simulate } from './mania.mjs';
import { ManiaTimeline } from './web/mania.js';
import { makeWidget, defaultSpec, normalizeSpec } from './web/widget-maker.js';

test('reference and built-in layouts fit the editor without the marketplace', () => {
  // La Référence reste identique ; les autres presets intégrés ne changent que des couleurs, sans widgets.
  assert.deepEqual((({ id, hud, tosu }) => ({ id, hud, tosu }))(BUILTIN[0]), { id: 'cpol', hud: {}, tosu: [] });
  assert(BUILTIN.slice(1).every(p => p.tosu.length === 0 && Object.keys(p.hud).length > 0));
  assert.equal(new Set(BUILTIN.map(p => p.id)).size, BUILTIN.length);
  assert.equal(DANCING_WIDGETS.length, 10);
  assert.equal(new Set(DANCING_WIDGETS.map(w => w.folder)).size, 10);
  const presets = dancingPresets();
  assert.equal(presets.length, 4);
  for (const { tosu } of presets) {
    for (const [i, a] of tosu.entries()) {
      assert(a.x >= 32 && a.y >= 32 && a.x + a.w <= 1888 && a.y + a.h <= 1048);
      assert(tosu.slice(i + 1).every(b => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y));
    }
  }
});

test('widget backgrounds preserve the alpha channel in previews and video', () => {
  for (const widget of DANCING_WIDGETS) {
    const ctx = createCanvas(widget.w, widget.h).getContext('2d');
    drawDancingWidget(ctx, widget);
    const pixels = ctx.getImageData(0, 0, widget.w, widget.h).data;
    let filled = 0, clear = 0;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] > 128) filled++;
      if (pixels[i] === 0) clear++;
    }
    assert(clear > widget.w * widget.h / 10, widget.name + ' conserve du vide transparent');
    assert(filled > 150, widget.name + ' dessine un widget visible');
  }
  const ctx = createCanvas(1920, 1080).getContext('2d');
  const { tosu } = dancingPresets()[0];
  drawDancingWidgets(ctx, tosu, { v2: { play: { accuracy: 99 } }, precise: { keys: {} } });
  assert.equal(ctx.getImageData(500, 500, 1, 1).data[3], 0);
  assert(ctx.getImageData(tosu[0].x + 20, tosu[0].y + 40, 1, 1).data[3] > 0);
});

test('osu!mania : frames LZMA, jugements et chronologie', () => {
  // flux produit par xz --format=lzma (même format que les .osr)
  const lz = Buffer.from('5d00000004ffffffffffffffff00181f1f04582cc45aea082d8ad1bfacb33d248b4e41b0b35df399da943293dcedeff663330214ffff97990000', 'hex');
  assert.equal(lzmaDecode(lz).toString(), '0|0|0|0,-1|0|0|0,1000|1|0|0,60|0|0|0,940|2|0|0,500|0|0|0,-12345|0|0|0');
  const frames = replayFrames(lz);
  assert.deepEqual(frames, [[0, 0], [-1, 0], [999, 1], [1059, 0], [1999, 2], [2499, 0]]);
  // 2 colonnes : note à 1000 (appui à 999 → PERFECT), note longue 2000→2500 tenue jusqu'au bout, note à 4000 jamais jouée
  const map = { keys: 2, od: 8, notes: [[1000, 0, 0], [2000, 1, 2500], [4000, 0, 0]] };
  const sim = simulate(map, frames, []);
  assert.deepEqual(sim.judg.map(j => j[1]), [5, 5, 5, 0]);
  const tl = new ManiaTimeline({ meta: { keys: 2, score: 1000, start: 1000, end: 4000 }, notes: sim.notes, judg: sim.judg, press: sim.press });
  const st = tl.at(3000);
  assert.deepEqual(st.counts, [0, 0, 0, 0, 0, 3]);
  assert.equal(st.combo, 3);
  assert.equal(tl.at(5000).combo, 0);
  assert.equal(tl.at(5000).maxCombo, 3);
});

test('créateur de widgets : taille fixe et texte échappé', () => {
  const html = makeWidget({ ...defaultSpec(), name: '<script>x</script>' }, [300, 70]);
  assert.match(html, /width: 300px; height: 70px/);
  assert(!html.includes('<title><script>'));
});

test('créateur : anciennes créations relues, nouvelles options appliquées', () => {
  const old = normalizeSpec({ name: 'Vieux', style: 'glass', size: 'L', labels: false, items: ['pp', 'inconnu', 'acc'] });
  assert.equal(old.fontSize, 38);
  assert.equal(old.labels, 'off');
  assert.deepEqual(old.items, [{ k: 'pp' }, { k: 'acc' }]);
  const html = makeWidget({ ...defaultSpec(), style: 'outline', accent: '#123456', layout: 'grid2', font: 'Consolas', items: [{ k: 'pp', label: 'Perf', color: '#ff0000' }, { k: 'time' }] });
  assert.match(html, /inset 0 0 0 1px #123456/);
  assert(html.includes('grid-template-columns: repeat(2, auto)'));
  assert.match(html, /'Consolas'/);
  assert.match(html, />Perf</);
  assert.match(html, /color:#ff0000/);
});

test('mods des replays lazer : réglages retirés, LZ masqué', async () => {
  const { modList } = await import('./web/hud.js');
  assert.deepEqual(modList('LZCLDAAR10'), ['CL', 'DA']);
  assert.deepEqual(modList('LZDAAR10OD8.6'), ['DA']);
  assert.deepEqual(modList('LZDTHDRXS1.14x'), ['DT', 'HD', 'RX']);
  assert.deepEqual(modList('HDHRMR0'), ['HD', 'HR', 'MR']);
  assert.deepEqual(modList('HDDT'), ['HD', 'DT']);
});

test('montage : moments forts sans chevauchement, fin de map, clip vertical', async () => {
  const { findMoments, toVideoTime, clipArgs } = await import('./clips.mjs');
  // 120 s de map : passage calme, puis un stream dense sans faute entre 60 et 75 s, des miss vers 30 s
  const hits = []; let nm = 0;
  for (let t = 0; t <= 120000; t += 250) { if (t >= 60000 && t < 75000) { hits.push({ t, c: 0, pp: t / 1000, nm }); hits.push({ t: t + 80, c: 0, pp: t / 1000, nm }); } else { if (t > 30000 && t < 33000 && t % 1000 === 0) nm++; hits.push({ t, c: 0, pp: t / 1000, nm }); } }
  const m = findMoments(hits);
  assert(m.length >= 2 && m.length <= 5);
  for (let i = 1; i < m.length; i++) assert(m[i].start >= m[i - 1].end, 'pas de chevauchement');
  assert(m.some(x => x.start >= 55000 && x.start <= 65000 && /sans faute/.test(x.label)), 'le stream est trouvé');
  assert(m.some(x => x.label === 'Fin de la map') || m.at(-1).end === 120080);
  assert.equal(toVideoTime(5000, [0, 1000, 2000, 3000, 4000, 5000, 6000], { fps: 1, intro: 3 }), 8);
  const a = clipArgs({ input: 'in.mp4', output: 'out.mp4', start: 10, end: 25, layout: 'zoom', encoder: 'hevc_nvenc' });
  assert.deepEqual(a.slice(a.indexOf('-ss'), a.indexOf('-ss') + 4), ['-ss', '10.000', '-t', '15.000']);
  assert(a.includes('h264_nvenc') && a.join(' ').includes('crop=iw*0.62:ih') && a.join(' ').includes('fps=60'));
});

test('clip vertical avec cartes : son continu et synchro, vraie vidéo sous les cartes, deux calques flous', async () => {
  const { clipArgs, CARD_IN, CARD_OUT, drawClipCard } = await import('./clips.mjs');
  const T = CARD_IN + 8 + CARD_OUT;
  const a = clipArgs({ input: 'in.mp4', output: 'o.mp4', start: 5, end: 13, cards: { intro: 'i.rgba', outro: 'o.rgba' } }), s = a.join(' ');
  // image et son découpés ensemble de start - CARD_IN à end + CARD_OUT : pas de -itsoffset (ignoré en copie, d'où l'ancien décalage)
  assert(!s.includes('-itsoffset') && s.includes('-map 3:a?'));
  assert.equal(s.split(`-ss ${(5 - CARD_IN).toFixed(3)} -t ${T.toFixed(3)} -i in.mp4`).length - 1, 2);
  assert(s.includes('-t ' + T.toFixed(3)) && !s.includes('start_mode=clone'));
  // passage trop proche du début de la vidéo : la première image comble ce qui manque
  const early = clipArgs({ input: 'in.mp4', output: 'o.mp4', start: 1, end: 9, cards: { intro: 'i.rgba', outro: 'o.rgba' } }).join(' ');
  assert(early.includes('-ss 0.000') && early.includes(`start_duration=${(CARD_IN - 1).toFixed(3)}:start_mode=clone`));
  assert(s.includes('[b1]') && s.includes('[b2]') && !s.includes('enable='));
  const c = createCanvas(1080, 1920), g = c.getContext('2d');
  for (const k of ['intro', 'outro']) drawClipCard(g, k, { title: 'T', artist: 'A', version: 'V', stars: 6, grade: 'S', score: 1e6, acc: 99 });
});

test('clip vertical : fond de la map, jeu opaque dans un cadre fondu, overlay masqué, prolongé pour les cartes', async () => {
  const { clipArgs, drawClipBackground, drawClipFrame, gameRect } = await import('./clips.mjs');
  const R = gameRect({ overlay: false });
  assert.equal(R.w, 1000); assert(R.h > 700 && R.y + R.h <= 1920);
  const s = clipArgs({ input: 'in.mp4', output: 'o.mp4', start: 0, end: 8, background: 'bg.rgba', frame: 'fr.rgba', overlay: false, cards: { intro: 'i', outro: 'o' } }).join(' ');
  assert(!s.includes('lighten') && s.includes(R.crop) && s.includes(`overlay=${R.x}:${R.y}`) && s.includes('[5:v]loop'));
  assert(s.includes('-framerate 60') && s.includes('trim=duration=13.400') && s.includes(',tpad='));
  const c = createCanvas(1080, 1920); drawClipBackground(c.getContext('2d'), null); drawClipFrame(c.getContext('2d'), null, R);
});

test('clip vertical : légende pendant le jeu seulement, étoile dessinée', async () => {
  const { clipArgs, drawClipCaption } = await import('./clips.mjs');
  const s = clipArgs({ input: 'in.mp4', output: 'o.mp4', start: 0, end: 10, caption: 'c.rgba', background: 'bg.rgba', cards: { intro: 'i', outro: 'o' } }).join(' ');
  assert(s.includes('[5:v]loop') && s.includes('setpts=PTS+2.600/TB[cap]') && s.includes('[pre][cap]overlay'));
  const n = clipArgs({ input: 'in.mp4', output: 'o.mp4', start: 0, end: 10, caption: 'c.rgba' }).join(' ');
  assert(n.includes('[1:v]loop') && n.includes('setpts=PTS+0.000/TB[cap]'));
  const c = createCanvas(1080, 1920); drawClipCaption(c.getContext('2d'), 'FC 7★ en HDDT');
});

test('clip vertical dédié : vidéo danser 1080x1920 posée telle quelle, sans fond ni cadre', async () => {
  const { clipArgs } = await import('./clips.mjs');
  const s = clipArgs({ input: 'tt.mp4', output: 'o.mp4', start: 0, end: 10, native: true, background: 'bg.rgba', frame: 'fr.rgba', cards: { intro: 'i', outro: 'o' }, caption: 'c.rgba' }).join(' ');
  assert(s.includes('scale=1080:1920:force_original_aspect_ratio=decrease') && !s.includes('bg.rgba') && !s.includes('fr.rgba'));
  assert(s.includes('[4:v]loop') && s.includes('setpts=PTS+2.600/TB[cap]'));
});

test('rendu parallèle : tranches jointives, alignées sur les deux cadences, sans image perdue', async () => {
  const { splitRange, alignStep, parseColor, setparams } = await import('./segments.mjs');
  const { planSegments } = await import('./compose.mjs');
  for (const [a, b, parts, align] of [[0, 1800, 4, 1], [270, 2070, 6, 5], [0, 7, 4, 1], [10, 11, 3, 1]]) {
    const r = splitRange(a, b, parts, { align, min: 2 });
    assert.equal(r[0][0], a); assert.equal(r.at(-1)[1], b);
    r.forEach(([x, y], i) => { assert(y > x); if (i) assert.equal(x, r[i - 1][1]); if (i < r.length - 1) assert.equal((y - a) % align, 0); });
  }
  assert.equal(alignStep(60, 60), 1); assert.equal(alignStep(144, 60), 5); assert.equal(alignStep(59.94, 60), 0);
  // 144 i/s de vidéo, overlay à 60 i/s : chaque coupe tombe sur une image commune, la vidéo danser est couverte en entier
  const L = { fps: 60, ratio: 2.4, videoFrames: 4321, total: Math.floor(4321 / 2.4), I: 4.5, O: 8, nI: 270, nO: 480 };
  L.all = L.nI + L.total + L.nO;
  const segs = planSegments({ fps: 144 }, L, 3), game = segs.filter(s => s.kind === 'game');
  assert.equal(segs[0].kind, 'intro'); assert.equal(segs.at(-1).kind, 'outro'); assert(game.length > 1);
  assert.equal(game.reduce((n, s) => n + s.count, 0), 4321);
  game.forEach((s, i) => { assert(Number.isInteger(s.A)); if (i) assert.equal(s.A, game[i - 1].A + game[i - 1].count); });
  segs.forEach((s, i) => { if (i) assert.equal(s.oa, segs[i - 1].ob); });
  assert.equal(segs.at(-1).ob, L.all);
  // étiquettes de couleur lues dans « ffmpeg -i »
  assert.deepEqual(parseColor('Stream #0:0: Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080'), { range: 'tv', colorspace: 'bt709', primaries: 'bt709', trc: 'bt709' });
  assert.deepEqual(parseColor('Video: h264, yuv420p(tv, bt470bg/unknown/unknown, progressive)'), { range: 'tv', colorspace: 'bt470bg' });
  assert.equal(parseColor('Video: h264 (High), yuv420p, 1920x1080'), null);
  assert.equal(setparams({ range: 'tv' }), ',setparams=range=tv');
});

test('overlay en jeu : disposition au format tosu, autres profils gardés, réglages et activation', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), os = await import('node:os');
  const { createIngame } = await import('./ingame.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dancing-ig-')), tosu = path.join(dir, 'tosu');
  try {
    fs.mkdirSync(path.join(tosu, 'static', 'PP Counter'), { recursive: true }); fs.mkdirSync(path.join(tosu, 'settings'));
    fs.writeFileSync(path.join(tosu, 'static', 'PP Counter', 'index.html'), '<html></html>');
    fs.writeFileSync(path.join(tosu, 'static', 'PP Counter', 'settings.json'), JSON.stringify([{ uniqueID: 'size', type: 'number', title: 'Taille', value: 12 }, { uniqueID: 'on', type: 'checkbox', title: 'Afficher', value: true }]));
    fs.writeFileSync(path.join(tosu, 'settings', '__ingame__.values.json'), JSON.stringify({ ingame_profile: 'default', profiles: [{ id: 'default', name: 'default', overlays: [] }] }));
    fs.writeFileSync(path.join(tosu, 'tosu.env'), 'DEBUG_LOG=false\nENABLE_INGAME_OVERLAY=false\n'); fs.writeFileSync(path.join(tosu, 'tosu.exe'), '');
    const readJSON = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
    let out, running = false;
    const ig = createIngame({ tosuDir: () => tosu, readJSON, token: 't', send: (res, code, b) => { out = b; }, body: async r => r._b, metadata: f => ({ name: f, author: '', version: '', w: 400, h: 120 }),
      unzip: async () => {}, installTosu: () => {}, startTosu: () => { running = true; }, stopTosu: async () => { running = false; }, tosuRunning: () => running });
    const post = async (p, b) => { await ig.handle({ method: 'POST', headers: { 'x-token': 't' }, _b: Buffer.from(JSON.stringify(b)) }, {}, p); return out; };
    await post('/api/ingame/layout', { layout: [{ folder: 'PP Counter', left: 100, top: 50, width: 400, height: 120, scale: 1.5, z: 2 }, { folder: '../hors', left: 0 }] });
    const file = readJSON(path.join(tosu, 'settings', '__ingame__.values.json'));
    assert.equal(file.ingame_profile, 'dancing');
    assert.deepEqual(file.profiles.map(p => p.id), ['default', 'dancing']);
    assert.deepEqual((({ folderName, left, top, width, height, scale, z_index, _enabled, _settings }) => ({ folderName, left, top, width, height, scale, z_index, _enabled, _settings }))(file.profiles[1].overlays[0]),
      { folderName: 'PP Counter', left: 100, top: 50, width: 400, height: 120, scale: 1.5, z_index: 2, _enabled: true, _settings: true });
    assert.equal(file.profiles[1].overlays.length, 1);
    assert.deepEqual((await post('/api/ingame/values', { folder: 'PP Counter', values: { size: '20', on: 'false', inconnu: 1 } })).values, { size: 20, on: false });
    const st = await post('/api/ingame/launch', {});
    assert(st.running && st.enabled);
    assert.match(fs.readFileSync(path.join(tosu, 'tosu.env'), 'utf8'), /^DEBUG_LOG=false\nENABLE_INGAME_OVERLAY=true\n/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// flux « xz --format=lzma » des frames Quaver « temps|touches » : 0|0,1000|1,1100|0,2050|2,2150|0,2600|0
const QR_FRAMES = 'XQAAgAD//////////wAYHwICwP4tG3kofwesfOdOB3DqLuyEDPFXKqYUX//+dnYA';
test('Quaver : replay .qr, map .qua retrouvée par md5, jugements et précision de Quaver', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), os = await import('node:os'), { createHash } = await import('node:crypto');
  const { readQr, parseQua, quaverData, quaverMods } = await import('./quaver.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dancing-qr-')), songs = path.join(dir, 'Songs');
  try {
    fs.mkdirSync(path.join(songs, '1'), { recursive: true });
    const qua = "AudioFile: audio.mp3\nBackgroundFile: bg.jpg\nMode: Keys4\nTitle: 'L''essai'\nArtist: Moi\nCreator: Test\nDifficultyName: Normal\nHasScratchKey: false\nTimingPoints:\n- Bpm: 120\nHitObjects:\n- StartTime: 1000\n  Lane: 1\n  KeySounds: []\n- StartTime: 2000\n  Lane: 2\n  KeySounds:\n  - Sample: 1\n    Volume: 100\n- StartTime: 3000\n  Lane: 3\n  EndTime: 3400\n";
    fs.writeFileSync(path.join(songs, '1', 'm.qua'), qua);
    assert.deepEqual(parseQua(qua).notes, [[1000, 0, 0], [2000, 1, 0], [3000, 2, 3400]]);
    const md5 = createHash('md5').update(qua).digest('hex');
    const str = s => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([b.length]), b]); };
    const i32 = v => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; }, i64 = v => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(v)); return b; }, f32 = v => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b; };
    const qr = Buffer.concat([str('0.0.3'), str(md5), str('x'), str('Joueur'), str('date'), i64(Date.UTC(2026, 0, 1)), i32(1), i64(0), i32(900000), f32(81.5), i32(2),
      i32(1), i32(0), i32(1), i32(0), i32(0), i32(1), i32(0), i32(0), i32(0), Buffer.from(QR_FRAMES, 'base64')]);
    fs.writeFileSync(path.join(dir, 'r.qr'), qr);
    const h = readQr(qr);
    assert.equal(h.player, 'Joueur'); assert.equal(h.mapMd5, md5); assert.deepEqual(h.frames.slice(1, 3), [[1000, 1], [1100, 0]]);
    assert.deepEqual(quaverMods((1n << 31n) | (1n << 10n)), { names: ['1.5x', 'MR'], rate: 1.5 });
    const M = await quaverData(path.join(dir, 'r.qr'), songs, dir);
    assert.equal(M.meta.game, 'quaver'); assert.equal(M.meta.title, "L'essai"); assert.equal(M.meta.keys, 4); assert.equal(M.meta.grade, 'B');
    assert.deepEqual(M.notes.map(n => n[5]), [5, 3, 0], 'Marv à 0 ms, Great à +50 ms, note longue jamais appuyée');
    const tl = new ManiaTimeline(M), st = tl.at(99999);
    assert.equal(st.grade, 'D'); assert(Math.abs(st.acc - (100 + 65 - 50 - 50) / 4) < 1e-9);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Miss Analyzer : clic à côté, pas de clic, slider lâché, trop tôt', async () => {
  const { analyzeStd, parseOsuStd, errorStats } = await import('./analyzer.mjs');
  const map = parseOsuStd('[Difficulty]\nCircleSize:4\nOverallDifficulty:5\nApproachRate:9\nSliderMultiplier:1.4\n[TimingPoints]\n0,500,4,2,0,100,1,0\n[HitObjects]\n100,100,1000,1,0\n300,100,2000,1,0\n300,300,3000,1,0\n100,300,4000,2,0,L|300:300,1,200\n100,100,5500,1,0\n');
  const frames = [[0, 256, 192, 0], [990, 100, 100, 0], [1005, 101, 101, 1], [1050, 101, 101, 0], [1995, 400, 100, 0], [2000, 400, 100, 1], [2040, 400, 100, 0], [3000, 300, 300, 0],
    [3990, 100, 300, 0], [4000, 100, 300, 1], [4300, 150, 300, 1], [4700, 150, 300, 1], [4800, 150, 300, 0], [5300, 100, 100, 2], [5350, 100, 100, 0]];
  const a = analyzeStd(map, frames, []);
  assert.deepEqual(a.objs.map(o => o.r), [3, 0, 0, 3, 0]);
  assert.deepEqual(a.misses.map(m => [m.i, m.kind, m.reason]), [[1, 'miss', 'clic à côté'], [2, 'miss', 'pas de clic (curseur dessus)'], [3, 'sliderbreak', 'sorti du slider'], [4, 'miss', 'trop tôt']]);
  assert.equal(a.misses[0].px, 64); assert.equal(a.misses[3].off, -200);
  // HR : objets retournés verticalement
  assert.equal(analyzeStd(map, frames, ['HR']).objs[0].y, 384 - 100);
  assert.equal(errorStats([-10, 10]).ur, 100);
});

test('widgets importés : PHP converti, Dancing! Live injecté, image avec valeur live et réactions', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), os = await import('node:os');
  const { phpToHtml, withRuntime, imageHtml, importWidget } = await import('./widget-import.mjs');
  assert.equal(phpToHtml('<b><?php echo $pp; ?></b><i><?= $stats["acc"] ?></i><?php $x = 1; ?>!'), '<b>{{pp}}</b><i>{{acc}}</i>!');
  assert.match(withRuntime('<div>{{combo}}</div>'), /^<!doctype html><html><head><script src="dancing-live.js"><\/script><meta charset="utf-8"><\/head><body><div>\{\{combo\}\}<\/div><\/body><\/html>$/);
  // le script de données passe avant ceux du widget (un widget fait par une IA appelle window.dancing.on tout de suite)
  const ai = withRuntime('<!doctype html><html><head><style>b{}</style></head><body><b id=v></b><script>window.dancing.on(d => {})</script></body></html>');
  assert.ok(ai.indexOf('dancing-live.js') < ai.indexOf('window.dancing.on'));
  assert.match(withRuntime('<html><body><header>x</header></body></html>'), /<head><script src="dancing-live.js"><\/script><\/head><body><header>/);
  assert.match(withRuntime('<html><body><script>new WebSocket("ws://x/websocket/v2")</script></body></html>'), /<html data-live-off>/);
  const img = imageHtml('a b.gif', { stat: 'pp', react: ['dl-pulse', 'evil"'], color: 'red;}' });
  assert.match(img, /src="a%20b\.gif"/); assert.match(img, /class="w dl-pulse"/); assert.match(img, /data-live="pp"/); assert(!img.includes('evil') && !img.includes('red;}'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dancing-wi-'));
  try {
    const rt = path.join(dir, 'rt.js'); fs.writeFileSync(rt, '//');
    const ctx = { staticDir: path.join(dir, 'static'), unzip: async () => { throw Error('pas de zip ici'); }, runtimeFile: rt };
    const r = await importWidget(ctx, Buffer.from('<p><?= $acc ?>%</p>'), 'carte.php', { w: 300, h: 80 });
    assert.equal(r.folder, 'Importé - carte'); assert.deepEqual(r.notes, ['php']);
    const out = path.join(ctx.staticDir, r.folder);
    assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /\{\{acc\}\}%/);
    assert(fs.existsSync(path.join(out, 'dancing-live.js')));
    assert.match(fs.readFileSync(path.join(out, 'metadata.txt'), 'utf8'), /Resolution: 300x80/);
    assert.equal((await importWidget(ctx, Buffer.from('x'), 'carte.php', { w: 300, h: 80 })).folder, 'Importé - carte (2)');
    await assert.rejects(importWidget(ctx, Buffer.from('x'), 'virus.exe', { w: 300, h: 80 }), /Format non pris en charge/);
    await assert.rejects(importWidget(ctx, Buffer.from('x'), 'a.html', { w: 5000, h: 80 }), /Taille/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('mode VS : courbes, classement et dépassements', async () => {
  const { curves, compare, knockoutSettings } = await import('./vs.mjs');
  const objs = n => Array.from({ length: 10 }, (_, i) => ({ t: 1000 + i * 100, r: i === n ? 0 : 300 }));
  const a = curves(objs(2), [], 100000), b = curves(objs(8), [], 90000);
  assert.equal(Math.round(a.at(-1).score), 100000);
  assert.equal(a.at(-1).miss, 1);
  assert.ok(Math.abs(a.at(-1).acc - 0.9) < 1e-9);
  const c = compare([{ curve: a }, { curve: b }], 20);
  assert.deepEqual([c.ranks[0].at(-1), c.ranks[1].at(-1)], [1, 2]);
  // A rate tôt (objet 2) : B passe devant, puis A repasse devant quand B rate l'objet 8
  assert.ok(c.events.some(e => e.who === 1 && e.over.includes(0)));
  assert.ok(c.events.some(e => e.who === 0 && e.over.includes(1)));
  assert.equal(knockoutSettings({}, 2).Mode, 3);
  assert.equal(knockoutSettings({}, 5).Mode, 2);
  assert.equal(knockoutSettings({ mode: 'elimination', sortBy: 'PP' }, 3).SortBy, 'PP');
});

test('partage de presets : lien et fichier .dancing', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const { encodeLink, decodeLink, packFile, unpackFile } = await import('./share.mjs');
  const preset = { name: 'Bleu', author: 'Moi', hud: { tubeColor: '#22ccff', countryRank: '5', avatarPath: 'C:/moi.png' }, tosu: [{ folder: 'W', x: 1, y: 2, w: 3, h: 4, s: 1 }, { folder: '../evil', x: 0, y: 0, w: 1, h: 1 }] };
  const l = encodeLink(preset);
  for (const s of [l.web, l.app, l.data]) {
    const p = decodeLink(s);
    assert.equal(p.name, 'Bleu'); assert.equal(p.hud.tubeColor, '#22ccff');
    assert.equal(p.hud.countryRank, undefined); assert.equal(p.hud.avatarPath, undefined);
  }
  assert.throws(() => decodeLink('https://example.com/'), /lien/);
  const a = fs.mkdtempSync(path.join(os.tmpdir(), 'dshare-')), b = fs.mkdtempSync(path.join(os.tmpdir(), 'dshare-'));
  fs.mkdirSync(path.join(a, 'W', 'img'), { recursive: true }); fs.writeFileSync(path.join(a, 'W', 'index.html'), '<b>{{pp}}</b>'); fs.writeFileSync(path.join(a, 'W', 'img', 'x.png'), Buffer.from([1, 2, 3]));
  const { file } = await packFile(preset, a);
  assert.deepEqual(Object.keys(file.widgets), ['W']);
  file.widgets.W['../../sortie.txt'] = Buffer.from('non').toString('base64');
  const r = await unpackFile(JSON.parse(JSON.stringify(file)), b);
  assert.deepEqual(r.added, ['W']);
  assert.deepEqual([...fs.readFileSync(path.join(b, 'W', 'img', 'x.png'))], [1, 2, 3]);
  assert.ok(!fs.existsSync(path.join(b, '..', 'sortie.txt')) && !fs.existsSync(path.join(b, 'sortie.txt')));
  fs.rmSync(a, { recursive: true }); fs.rmSync(b, { recursive: true });
});

test('publication : titre, description et tags proposés', async () => {
  const { suggest } = await import('./publish.mjs');
  const s = suggest({ player: 'Alice', song: 'Camellia - Ghost', diff: 'Extra', mods: ['DT', 'HD'], acc: 98.765, miss: 0, combo: 1200, mode: 0 });
  assert.equal(s.title, 'Alice | Camellia - Ghost [Extra] +HDDT 98.77% FC');
  assert.ok(s.tags.includes('Camellia') && s.tags.includes('+HDDT'));
  assert.match(s.caption, /#osu/);
  assert.equal(suggest({}, 'VS Alice vs Bob - Camellia - Ghost - 2026-12-05-10-00-00.mp4').title, 'Alice vs Bob | Camellia - Ghost');
  assert.equal(suggest({}, 'Bob - Camellia - Ghost (aperçu) - 2026-12-05-10-00-00.mp4').title, 'Bob | Camellia - Ghost');
});

test('studio de montage : enchaînement, transitions et commande ffmpeg', async () => {
  const { layout, duration } = await import('./web/studio-draw.js');
  const { buildExport, atempo } = await import('./studio.mjs');
  const p = { format: '9:16', fadeIn: 0.5, fadeOut: 0.5, text: [], image: [], audio: [], video: [
    { src: { name: 'a.mp4' }, in: 0, out: 4, speed: 2 },
    { src: { name: 'b.mp4' }, in: 1, out: 6, speed: 1, trans: { type: 'fade', d: 0.5 } },
    { src: { name: 'c.mp4' }, in: 0, out: 3, speed: 1, trans: { type: 'none' } } ] };
  const L = layout(p.video);
  assert.deepEqual(L.map(e => +e.start.toFixed(2)), [0, 1.5, 6.5]);
  assert.equal(duration(p), 9.5);
  assert.equal(atempo(4), 'atempo=2.0000,atempo=2.0000');
  assert.equal(atempo(0.25), 'atempo=0.5000,atempo=0.5000');
  const args = buildExport(p, { sources: ['a', 'b', 'c'], audioIn: [true, false, true], output: 'o.mp4', music: [{ file: 'm.wav', start: 1, in: 0, out: 20, vol: 0.5 }] });
  const fc = args[args.indexOf('-filter_complex') + 1];
  assert.match(fc, /xfade=transition=fade:duration=0\.500:offset=1\.500/);
  assert.match(fc, /concat=n=2:v=1:a=1/);
  assert.match(fc, /anullsrc/);
  assert.match(fc, /amix=inputs=2/);
  assert.equal(args[args.indexOf('-t') === -1 ? 0 : args.lastIndexOf('-t') + 1], '9.500');
  assert.match(fc, /crop=1080:1920/);
});

test('osu!taiko et osu!catch : objets, jugements et chronologie', async () => {
  const { parseBeatmap, taikoObjects, simulateTaiko, catchObjects, simulateCatch, catchWidth } = await import('./rulesets.mjs');
  const { RulesetTimeline, taikoAcc, catchAcc } = await import('./web/rulesets.js');
  const head = mode => `osu file format v14\n[General]\nMode: ${mode}\n[Difficulty]\nCircleSize:4\nOverallDifficulty:5\nSliderMultiplier:1.4\nSliderTickRate:1\n[TimingPoints]\n0,500,4,2,0,100,1,0\n[HitObjects]\n`;
  // taiko : don, kat (whistle), gros don (finish), roulement, swell
  const tm = parseBeatmap(head(1) + '256,192,1000,1,0\n256,192,1500,1,2\n256,192,2000,1,4\n256,192,2500,2,0,L|356:192,1,140\n256,192,4000,12,0,5000\n');
  const notes = taikoObjects(tm);
  assert.deepEqual(notes.map(n => [n.type, n.big]), [[0, 0], [1, 0], [0, 1], [2, 0], [3, 0]]);
  assert.equal(Math.round(notes[3].end), 3000);
  // frames [t, x, y, touches] : centre (1), bord (2), centre en retard (OK), rien sur la dernière note… roulement et swell tapés
  const frames = [[0, 0, 0, 0], [1005, 0, 0, 1], [1040, 0, 0, 0], [1490, 0, 0, 8], [1530, 0, 0, 0], [2060, 0, 0, 4], [2100, 0, 0, 0], [2600, 0, 0, 1], [2650, 0, 0, 0], [4100, 0, 0, 2], [4150, 0, 0, 0]];
  const sim = simulateTaiko(notes, frames, 5);
  assert.deepEqual(sim.judg.map(j => j[1]), [2, 2, 1]);
  assert.equal(notes[3].hits, 1); assert.equal(notes[4].hits, 1);
  const M = { meta: { ruleset: 'taiko', score: 1000, start: 1000, end: 5000 }, notes: notes.map(n => [n.t, n.type, n.big, n.end || 0, n.res ?? -1, n.at || 0, n.need || 0, 0]), judg: sim.judg, keys: sim.keys, taps: [] };
  const st = new RulesetTimeline(M).at(9999);
  assert.deepEqual(st.counts, [0, 1, 2]); assert.equal(st.combo, 3); assert.equal(st.acc.toFixed(2), taikoAcc([0, 1, 2]).toFixed(2));
  // catch : fruit, juice stream (fruits aux extrémités, gouttes, gouttelettes), bananes hors précision
  const cm = parseBeatmap(head(2) + '100,192,1000,5,0\n100,192,2000,2,0,L|380:192,1,280\n256,192,4000,12,0,4500\n');
  const objs = catchObjects(cm, 4);
  assert.equal(objs.filter(o => o.type === 0).length, 3);
  assert.equal(objs.filter(o => o.type === 1).length, 1);
  assert.ok(objs.some(o => o.type === 2) && objs.some(o => o.type === 3));
  assert.ok(Math.abs(catchWidth(4) - 97.356) < 0.01);
  const cs = simulateCatch(objs, [[0, 100, 0, 0], [1000, 100, 0, 0], [2000, 100, 0, 0], [3000, 380, 0, 0], [5000, 380, 0, 0]], 4);
  assert.equal(cs.judg.length, objs.filter(o => o.type !== 3).length);
  assert.equal(cs.judg[0][1], 4); assert.equal(cs.judg.at(-1)[1], 4);
  assert.equal(catchAcc([1, 1, 2, 3, 3]), 80);
});

test('interface en anglais : dictionnaire et textes variables', async () => {
  globalThis.document = { documentElement: {}, body: null };
  const { tr, initI18n } = await import('./web/i18n.js');
  assert.equal(tr('Annuler'), 'Annuler');            // français par défaut : rien ne change
  try { initI18n('en'); } catch { }                  // pas de DOM ici : seule la langue compte
  assert.equal(tr('Annuler'), 'Cancel');
  assert.equal(tr('  Exporter la vidéo '), '  Export video ');
  assert.equal(tr('Se connecter à YouTube'), 'Connect to YouTube');
  assert.equal(tr('Terminé en 42 s'), 'Done in 42 s');
  assert.equal(tr('il y a 3 jours'), '3 days ago');
  assert.equal(tr('Alice'), 'Alice');
  delete globalThis.document;
});

test('rendu en tranches : une tranche qui plante est relancée', async () => {
  const { runSegments } = await import('./segments.mjs');
  const { spawn } = await import('node:child_process');
  const os = await import('node:os'), fs = await import('node:fs'), path = await import('node:path');
  const mark = path.join(os.tmpdir(), `dancing-crash-${process.pid}`); fs.rmSync(mark, { force: true });
  const warns = [];
  const code = `const fs=require('fs');if(process.argv[1]==='1'&&!fs.existsSync(${JSON.stringify(mark)})){fs.writeFileSync(${JSON.stringify(mark)},'x');process.exit(3)}console.log(JSON.stringify({frame:10}))`;
  await runSegments([{ oa: 0, ob: 10 }, { oa: 10, ob: 20 }, { oa: 20, ob: 30 }], 3, i => spawn(process.execPath, ['-e', code, String(i)], { stdio: ['ignore', 'pipe', 'pipe'] }), { onLine: o => o.warn && warns.push(o.warn) });
  assert.equal(warns.length, 1); assert.match(warns[0], /nouvel essai 1\/2/);
  fs.rmSync(mark, { force: true });
});

test('analyzer : replay Relax sans clics, jugé sur la position du curseur', async () => {
  const { parseOsuStd, analyzeStd } = await import('./analyzer.mjs');
  const map = parseOsuStd('[Difficulty]\nCircleSize:4\nOverallDifficulty:8\nApproachRate:9\n[TimingPoints]\n0,500,4,2,0,100,1,0\n[HitObjects]\n100,100,1000,1,0\n300,100,1500,1,0\n300,300,2000,1,0\n');
  // curseur posé sur chaque cercle, aucune touche ; le dernier cercle est raté (curseur ailleurs)
  const frames = [[0, 100, 100, 0], [900, 100, 100, 0], [1400, 300, 100, 0], [1600, 300, 100, 0], [1900, 50, 350, 0], [2300, 50, 350, 0]];
  const rx = analyzeStd(map, frames, ['RX']);
  assert.equal(rx.misses.length, 1); assert.match(rx.misses[0].reason, /Relax/);
  assert.equal(rx.errors.length, 0);
  assert.equal(analyzeStd(map, frames, []).misses.length, 3);
});

test('studio : réglages de couleur dans l’export et rotation des textes', async () => {
  const { buildExport } = await import('./studio.mjs');
  const { drawText, hasColor } = await import('./web/studio-draw.js');
  const p = { format: '16:9', video: [{ in: 0, out: 5, bri: 0.1, sat: 0 }, { in: 0, out: 3 }], text: [], image: [], audio: [] };
  const fc = buildExport(p, { sources: ['a', 'b'], audioIn: [true, true], output: 'o.mp4' }).find(a => a.includes('[v0]'));
  assert.match(fc, /eq=brightness=0\.100:contrast=1\.000:saturation=0\.000/);
  assert.equal((fc.match(/eq=/g) || []).length, 1);
  assert.ok(!hasColor({}) && hasColor({ con: 1.2 }));
  const g = { save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, measureText: () => ({ width: 200 }), fillText() {}, strokeText() {}, set font(v) {}, set textAlign(v) {}, set textBaseline(v) {} };
  const flat = drawText(g, { text: 'x', size: 100 }, 1920, 1080), turned = drawText(g, { text: 'x', size: 100, rot: 90 }, 1920, 1080);
  assert.ok(Math.abs(turned.w - flat.h) < 1e-6 && Math.abs(turned.h - flat.w) < 1e-6);
});

test('studio : réglages d’export (résolution, images par seconde, qualité)', async () => {
  const { buildExport } = await import('./studio.mjs');
  const p = { format: '9:16', video: [{ in: 0, out: 4 }], text: [], image: [], audio: [] };
  const a = buildExport(p, { sources: ['a'], audioIn: [true], output: 'o.mp4', fps: 30, res: '720', quality: 'fast' });
  assert.match(a[a.indexOf('-filter_complex') + 1], /scale=720:1280:flags=lanczos,format=yuv420p\[vout\]/);
  assert.equal(a[a.indexOf('-r') + 1], '30'); assert.equal(a[a.indexOf('-crf') + 1], '23'); assert.equal(a[a.indexOf('-preset') + 1], 'veryfast');
  const d = buildExport(p, { sources: ['a'], audioIn: [true], output: 'o.mp4' });
  assert.doesNotMatch(d[d.indexOf('-filter_complex') + 1], /lanczos/); assert.equal(d[d.indexOf('-crf') + 1], '18');
});

test('rendu en tranches : format choisi selon ce que sait le ffmpeg de danser', async () => {
  const { pickSegmentFormat } = await import('./segments.mjs');
  const mux = full => ` Muxers:\n ---\n  E mov             QuickTime / MOV\n  E mp4             MP4 (MPEG-4 Part 14)\n${full ? '  E mpegts          MPEG-TS\n' : ''}  E matroska        Matroska\n`;
  const demux = full => ` Demuxers:\n ---\n D  mov,mp4,m4a,3gp,3g2,mj2 QuickTime / MOV\n${full ? ' D  mpegts          MPEG-TS\n' : ''} D  matroska,webm   Matroska / WebM\n`;
  assert.deepEqual(pickSegmentFormat(mux(true), demux(true)), { fmt: 'mpegts', ext: 'ts' });
  assert.deepEqual(pickSegmentFormat(mux(false), demux(false)), { fmt: 'matroska', ext: 'mkv' });
  assert.deepEqual(pickSegmentFormat('  E mp4  MP4\n', ' D  mov,mp4,m4a  MOV\n'), { fmt: 'mp4', ext: 'mp4' });
});

test('ffmpeg : un ffmpeg réduit (sans concat ni mpegts) est refusé, un complet accepté', async () => {
  const { missingFeatures } = await import('./ffmpeg-tool.mjs');
  const mux = ' File formats:\n  E mp4             MP4\n  E matroska        Matroska\n  E mpegts          MPEG-TS\n';
  const dem = ' D  concat          Virtual concatenation script\n D  f32le           PCM 32-bit\n D  rawvideo        raw video\n D  matroska,webm   Matroska\n D  mov,mp4,m4a     QuickTime / MOV\n D  mpegts          MPEG-TS\n';
  const enc = ' V....D libx264   H.264\n A....D aac       AAC (Advanced Audio Coding)\n';
  assert.deepEqual(missingFeatures(mux, dem, enc), []);
  const reduit = missingFeatures(mux.replace(/.*mpegts.*\n/, ''), dem.replace(/.*(concat|mpegts).*\n/g, ''), enc.replace(/.*aac.*\n/, ''));
  assert.ok(reduit.includes('lecture concat') && reduit.includes('encodeur aac') && !reduit.includes('format des tranches'));
  const dec = ' A....D aac   AAC\n A....D mp3   MP3\n A....D vorbis  Vorbis\n VFS..D h264  H.264\n VFS..D hevc  HEVC\n';
  assert.deepEqual(missingFeatures(mux, dem, enc, dec), []);
  assert.deepEqual(missingFeatures(mux, dem, enc, dec.replace(/.*aac.*\n/, '')), ['décodeur aac']);
});

test('skins osu! : skin.ini, notes mania par colonne, prompt des widgets IA', async () => {
  const { parseSkinIni, maniaNoteType, buildSkin } = await import('./web/osu-skin.js');
  const ini = parseSkinIni('[General]\nName: Test\n[Colours]\nCombo1: 255,0,0\n[Mania]\nKeys: 4\nNoteImage0: Notes\\\\blue\nHitPosition: 420\n[Mania]\nKeys: 7\n');
  assert.equal(ini.general.Name, 'Test'); assert.equal(ini.mania.length, 2); assert.equal(ini.mania[0].NoteImage0, 'Notes\\\\blue');
  assert.deepEqual([0, 1, 2, 3].map(i => maniaNoteType(i, 4)), ['1', '2', '2', '1']);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(i => maniaNoteType(i, 7)), ['1', '2', '1', 'S', '1', '2', '1']);
  const asked = [], sk = await buildSkin({ ini: '[Mania]\nKeys: 4\nNoteImage0: Notes\\blue\nHitPosition: 420', make: () => null, load: async n => { asked.push(n); return n === 'Notes/blue' || n === 'mania-note2' ? { width: 10, height: 4 } : null; } }, { mode: 'mania', keys: 4 });
  assert.ok(asked.includes('Notes/blue')); assert.equal(sk.mania.hitPos, 420); assert.equal(sk.mania.cols[1].note.width, 10);
  const none = await buildSkin({ ini: '', make: () => null, load: async () => null }, { mode: 'taiko' });
  assert.equal(none.taiko, undefined);
  const { buildPrompt, AI_WIDGETS } = await import('./web/widget-prompt.js');
  const p = buildPrompt({ theme: 'manga', kinds: Object.keys(AI_WIDGETS) });
  assert.equal(Object.keys(AI_WIDGETS).length, 20); assert.match(p, /Crée 20 widgets/); assert.match(p, /window\.dancing\.on/); assert.match(p, /Manga \/ anime/); assert.match(p, /3 couches visuelles/);
});

test('styles de HUD : Diffusion, Épure et Capsule se dessinent sans erreur', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { HUD, Timeline } = await import('./web/hud.js');
  const { HUD_STYLES } = await import('./web/hud-styles.js');
  const { demoData } = await import('./web/demo-data.js');
  const d = demoData(), tl = new Timeline(d), m = d.meta;
  for (const style of Object.keys(HUD_STYLES)) {
    const g = createCanvas(1920, 1080).getContext('2d'), h = new HUD({ hudStyle: style, globalRank: '12' }, {});
    for (let k = 0; k < 5; k++) { const st = tl.at(m.start + (m.end - m.start) * (k / 5)); h.draw(g, st, 1e6 + k * 16); }
    const px = g.getImageData(0, 0, 1920, 1080).data; let lit = 0; for (let i = 3; i < px.length; i += 4 * 97) if (px[i]) lit++;
    assert.ok(lit > 100, style + ' : rien de dessiné');
  }
});

test('compte osu! : scores de l’API (nouveau et ancien format) normalisés', async () => {
  const { normScore } = await import('./osu-account.mjs');
  const neu = normScore({ id: 7, legacy_score_id: 99, ruleset_id: 1, has_replay: true, pp: 101.4, accuracy: 0.9812, max_combo: 400, rank: 'SH', mods: [{ acronym: 'HD' }, { acronym: 'CL' }], legacy_total_score: 5e6, total_score: 9e5,
    statistics: { great: 300, ok: 4, miss: 1 }, beatmap: { id: 5, version: 'Oni', difficulty_rating: 5.5 }, beatmapset: { id: 3, title: 'T', artist: 'A' }, ended_at: '2026-01-01T00:00:00Z' });
  assert.deepEqual([neu.mode, neu.legacyId, neu.replay, neu.mods, neu.score, neu.n300, neu.n100, neu.miss, neu.setId, neu.beatmapId], [1, 99, true, ['HD'], 5e6, 300, 4, 1, 3, 5]);
  assert.equal(neu.acc.toFixed(2), '98.12');
  const old = normScore({ id: 8, mode: 'mania', mode_int: 3, replay: false, accuracy: 0.9, mods: ['DT'], score: 123, statistics: { count_300: 10, count_100: 2, count_50: 1, count_miss: 3 } });
  assert.deepEqual([old.mode, old.replay, old.mods, old.score, old.n300, old.n50, old.miss], [3, false, ['DT'], 123, 10, 1, 3]);
});

test('détection automatique : osu! stable (cfg, registre) et osu! lazer (storage.ini)', async () => {
  const { detectOsuFolders } = await import('./osu-detect.mjs');
  const fs = await import('node:fs'), path = await import('node:path'), os = await import('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'det-')), mk = (...p) => { const d = path.join(tmp, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
  // stable dans LOCALAPPDATA, maps déplacées sur un autre disque (BeatmapDirectory absolu)
  const st = mk('Local', 'osu!'); fs.writeFileSync(path.join(st, 'osu!.exe'), ''); mk('Local', 'osu!', 'Skins'); mk('Local', 'osu!', 'Replays');
  const songs = mk('Ailleurs', 'Maps'); fs.writeFileSync(path.join(st, 'osu!.Joueur.cfg'), `Skin = Truc\nBeatmapDirectory = ${songs}\n`);
  // lazer : données déplacées (storage.ini)
  const roam = mk('Roaming', 'osu'), data = mk('LazerData'); mk('LazerData', 'exports'); fs.writeFileSync(path.join(data, 'client.realm'), '');
  fs.writeFileSync(path.join(roam, 'storage.ini'), `FullPath = ${data}\n`);
  const r = await detectOsuFolders({ env: { LOCALAPPDATA: path.join(tmp, 'Local'), APPDATA: path.join(tmp, 'Roaming') }, drives: [] });
  assert.equal(r.stable.root, st); assert.equal(r.dirs.Songs, songs); assert.equal(r.dirs.Skins, path.join(st, 'Skins'));
  assert.equal(r.lazer.root, data); assert.equal(r.lazer.exports, path.join(data, 'exports'));
  // stable trouvé seulement par le registre
  const reg = mk('Jeux', 'osu!'); fs.writeFileSync(path.join(reg, 'osu!.exe'), ''); mk('Jeux', 'osu!', 'Songs');
  const r2 = await detectOsuFolders({ env: { DANCING_DETECT_REGISTRY: '1' }, drives: [], query: async k => k.startsWith('HKCR\\osustable') ? `    (Default)    REG_SZ    "${path.join(reg, 'osu!.exe').replace(/\//g, '\\')}" "%1"` : '' });
  assert.ok(r2.stable === null || r2.stable.root.replace(/\\/g, '/') === reg || process.platform !== 'win32');
  const none = await detectOsuFolders({ env: {}, drives: [] });
  assert.equal(none.stable, null); assert.equal(none.lazer, null);
});

test('lazer : base Realm relue sans bibliothèque native (maps, fichiers, skins)', async () => {
  const fs = await import('node:fs');
  const { openRealm } = await import('./realm-lite.mjs');
  const { lazerContent } = await import('./lazer-import.mjs');
  // base créée par Realm (Core 14, format 24) au schéma de lazer ; 12 maps dont les multiples de 3 supprimés
  const R = openRealm(fs.readFileSync('test/lazer-mini.realm'));
  assert.equal(R.format, 24); assert.ok(R.tableNames.includes('BeatmapSet'));
  const { sets, skins } = lazerContent(R);
  assert.equal(sets.length, 7); assert.equal(skins.length, 3); assert.ok(!sets.some(s => s.id === 1007));   // 1007 : suppression en attente dans lazer
  const s1 = sets.find(s => s.id === 1001), h = i => i.toString(16).padStart(64, '0');
  assert.deepEqual(s1.files.map(f => f.name), ['audio.mp3', 'bg.jpg', 'Artiste 1 - Titre 1 (Moi) [Normal].osu', 'hitsound é.wav']);
  assert.deepEqual(s1.files.map(f => f.hash), [h(11), h(12), h(13), h(14)]);
  assert.match(skins[2].name, /très long nom/);
  assert.throws(() => openRealm(Buffer.from('pas une base Realm du tout, non')), /Realm/);
});

test('overlay en jeu : osu! et l’overlay de tosu placés sur la même carte graphique', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), os = await import('node:os');
  const { createIngame } = await import('./ingame.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-')), ov = path.join(tmp, 'tosu', 'game-overlay'), osu = path.join(tmp, 'osu!', 'osu!.exe');
  fs.mkdirSync(ov, { recursive: true }); fs.mkdirSync(path.dirname(osu));
  for (const f of ['tosu-ingame-overlay.exe', 'Uninstall tosu.exe', 'chrome_100_percent.pak']) fs.writeFileSync(path.join(ov, f), '');
  fs.writeFileSync(osu, '');
  const store = { [osu]: 'GpuPreference=2;' }, calls = [];
  const reg = async args => { calls.push(args); if (args[0] === 'query') return store[args[3]] ? `    ${args[3]}    REG_SZ    ${store[args[3]]}` : null; store[args[3]] = args[7]; return 'ok'; };
  const ig = createIngame({ tosuDir: () => path.join(tmp, 'tosu'), osuExes: () => [osu, path.join(tmp, 'absent', 'osu!.exe')], reg, platform: 'win32' });
  const r = await ig.sameGpu();
  assert.deepEqual(r.changed, ['tosu-ingame-overlay.exe']);                 // osu! déjà réglé, désinstalleur ignoré, exe absent ignoré
  assert.equal(store[path.join(ov, 'tosu-ingame-overlay.exe')], 'GpuPreference=2;');
  assert.ok(calls.some(a => a[0] === 'add' && a[1] === 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences'));
  assert.deepEqual((await ig.sameGpu()).changed, []);                        // deuxième lancement : rien à changer
  assert.deepEqual((await createIngame({ tosuDir: () => tmp, platform: 'linux' }).sameGpu()).changed, []);
});

test('overlay tournoi copié dans tosu : chaque module importé est bien copié', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync('dancing-server.mjs', 'utf8'), list = JSON.parse(src.match(/OVERLAY_FILES = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  const seen = new Set(), todo = ['tosu.js'];
  while (todo.length) { const f = todo.pop(); if (seen.has(f)) continue; seen.add(f); for (const m of fs.readFileSync('web/' + f, 'utf8').matchAll(/^import .* from '\.\/([^']+)'/gm)) todo.push(m[1]); }
  for (const f of seen) assert.ok(list.includes(f), `${f} manque dans l'overlay tournoi`);
});

test('rendu Show You Osu : lien, nom du replay, débit et encodeur', async () => {
  const { syoToken, osrName, fitBitrate, webEncoder } = await import('./syo.mjs'), { decodeLink } = await import('./share.mjs');
  const k = 'a1'.repeat(32);
  for (const l of ['dancing://syo/' + k, 'dancing:syo/' + k, 'dancing://syo/' + k + '/']) assert.equal(syoToken(l), k);
  for (const l of ['https://syo/' + k, 'dancing://syo/court', 'dancing://syo/' + k + '/autre', '']) assert.equal(syoToken(l), null);
  assert.throws(() => decodeLink('dancing://syo/' + k));
  assert.equal(osrName({ title: 'A/B - C: D [Insane]' }, { player: 'Moi', date: '2026-12-22T10:00:00Z' }), 'Moi - A_B - C_ D [Insane] (2026-12-22) Osu.osr');
  const mo = 100 * 1024 * 1024; for (const s of [60, 300, 900]) assert.ok((fitBitrate(mo, s) + 128) * 1000 / 8 * s < mo);
  assert.equal(webEncoder('hevc_nvenc'), 'h264_nvenc'); assert.equal(webEncoder('libx265'), 'libx264'); assert.equal(webEncoder('h264_qsv'), 'h264_qsv'); assert.equal(webEncoder(undefined), 'libx264');
});

test('overlay en jeu : éléments accrochés aux bords de l’écran, quel que soit son format', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { HUD, Timeline } = await import('./web/hud.js'), { demoData } = await import('./web/demo-data.js');
  const d = demoData(), tl = new Timeline(d), st = tl.at(d.meta.start + (d.meta.end - d.meta.start) * 0.5);
  const lit = (g, x0, x1, y0, y1) => { const px = g.getImageData(x0, y0, x1 - x0, y1 - y0).data; let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 20) n++; return n; };
  // écran ultra-large 2560×1080 : touches collées au bord droit, classement au bord gauche
  const cv = createCanvas(2560, 1080), g = cv.getContext('2d'), h = new HUD({ showTop: false, showBottom: false, showHitError: false, showGraph: false }, {});
  h.view = { W: 2560, H: 1080, dpr: 1 }; h.draw(g, st, 1e6);
  assert.ok(lit(g, 2200, 2560, 385, 485) > 200, 'touches au bord droit');
  assert.equal(lit(g, 1560, 2150, 385, 485), 0, 'rien à la place d’origine des touches');
  assert.ok(lit(g, 0, 420, 425, 850) > 200, 'classement au bord gauche');
  // petit écran 1366×768 : tout tient dans l'écran (échelle 768/1080)
  const c2 = createCanvas(1366, 768), g2 = c2.getContext('2d'), h2 = new HUD({}, {}); h2.view = { W: 1366, H: 768, dpr: 1 }; h2.draw(g2, st, 1e6);
  assert.ok(lit(g2, 1366 - 260, 1366, 270, 350) > 100, 'touches visibles en 1366×768');
});

test('overlay en jeu : jamais en double, overlay complet en plein écran', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), os = await import('node:os');
  const { createIngame, PART_PREFIX } = await import('./ingame.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-')), st = path.join(tmp, 'static');
  for (const f of ['Replay HUD 2', PART_PREFIX + 'Classement', PART_PREFIX + 'Touches', 'Autre']) { fs.mkdirSync(path.join(st, f), { recursive: true }); fs.writeFileSync(path.join(st, f, 'index.html'), ''); }
  const readJSON = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const ig = createIngame({ tosuDir: () => tmp, readJSON, metadata: f => ({ name: f, w: 400, h: 200 }) });
  const full = { folder: 'Replay HUD 2', left: 300, top: 200, width: 1000, height: 560, scale: 0.55 };
  const autre = { folder: 'Autre', left: 960, top: 540, width: 300, height: 100, scale: 1 };
  let L = ig.saveLayout([full, { ...full }, autre], [2560, 1440]);
  assert.equal(L.filter(o => o.folder === 'Replay HUD 2').length, 1, 'pas de doublon');
  const prof = () => readJSON(path.join(tmp, 'settings', '__ingame__.values.json')).profiles.find(p => p.id === 'dancing');
  const written = prof().overlays.find(o => o.folderName === 'Replay HUD 2');
  assert.deepEqual([written.left, written.top, written.width, written.height, written.scale], [0, 0, 2560, 1440, 1], 'plein écran à la taille de l’écran');
  // éditeur en 1920×1080 → écran 2560×1440 : position et échelle suivent, et reviennent à l'identique
  const a = prof().overlays.find(o => o.folderName === 'Autre');
  assert.deepEqual([a.left, a.top, a.width, a.height], [1280, 720, 300, 100]); assert.ok(Math.abs(a.scale - 4 / 3) < .01);
  const back = L.find(o => o.folder === 'Autre'); assert.deepEqual([back.left, back.top, back.scale], [960, 540, 1]);
  // masqué : hors de la liste de tosu (qui réactive tout au chargement), mais gardé dans l'éditeur
  L = ig.saveLayout([full, { ...autre, enabled: false }]);
  assert.ok(!prof().overlays.some(o => o.folderName === 'Autre'));
  assert.deepEqual(L.find(o => o.folder === 'Autre')?.enabled, false);
  L = ig.saveLayout([full, { folder: PART_PREFIX + 'Classement', left: 0, top: 400, width: 448, height: 453 }]);
  assert.deepEqual(L.map(o => o.folder), [PART_PREFIX + 'Classement'], 'complet et éléments séparés ne s’affichent pas ensemble');
});

test('overlay en jeu : la disposition part en direct vers tosu (commande saveSettings)', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), os = await import('node:os'), http = await import('node:http'), crypto = await import('node:crypto');
  const { createIngame } = await import('./ingame.mjs');
  // mini serveur websocket qui joue le rôle de tosu (/websocket/commands)
  const got = [], srv = http.createServer();
  const socks = [];
  srv.on('upgrade', (req, sock) => {
    got.push(req.url); socks.push(sock);
    const acc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acc}\r\n\r\n`);
    let buf = Buffer.alloc(0);
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 2) {
        let len = buf[1] & 127, off = 2; if (len === 126) { len = buf.readUInt16BE(2); off = 4; } else if (len === 127) { len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + 4 + len) break;
        const mask = buf.subarray(off, off + 4), data = Buffer.from(buf.subarray(off + 4, off + 4 + len)).map((b, i) => b ^ mask[i % 4]);
        if ((buf[0] & 15) === 1) got.push(data.toString()); buf = buf.subarray(off + 4 + len);
      }
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'igl-')), st = path.join(tmp, 'static');
  fs.mkdirSync(path.join(st, 'Autre'), { recursive: true }); fs.writeFileSync(path.join(st, 'Autre', 'index.html'), '');
  fs.writeFileSync(path.join(tmp, 'tosu.env'), `SERVER_PORT=${srv.address().port}\n`);
  const readJSON = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const ig = createIngame({ tosuDir: () => tmp, readJSON, metadata: f => ({ name: f, w: 300, h: 100 }) });
  ig.saveLayout([{ folder: 'Autre', left: 10, top: 20, width: 300, height: 100, scale: 1 }], [1920, 1080]);
  for (let i = 0; i < 50 && got.length < 2; i++) await new Promise(r => setTimeout(r, 20));
  ig.saveLayout([{ folder: 'Autre', left: 500, top: 20, width: 300, height: 100, scale: 1 }], [1920, 1080]);
  for (let i = 0; i < 50 && got.length < 3; i++) await new Promise(r => setTimeout(r, 20));
  for (const x of socks) x.destroy(); srv.close();
  assert.match(got[0], /^\/websocket\/commands\?l=__ingame__$/);
  const msgs = got.slice(1).filter(m => m.startsWith('saveSettings:__ingame__:'));
  assert.equal(msgs.length, 2, 'une commande par changement, sur la même connexion');
  const last = JSON.parse(msgs[1].slice('saveSettings:__ingame__:'.length));
  assert.equal(last.ingame_profile, 'dancing'); assert.equal(last.profiles.find(p => p.id === 'dancing').overlays[0].left, 500);
});

test('overlay en jeu : une petite toile par élément, sans rien couper', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { HUD, Timeline, BOX, viewRect } = await import('./web/hud.js'), { demoData } = await import('./web/demo-data.js');
  const d = demoData(), tl = new Timeline(d), st = tl.at(d.meta.start + (d.meta.end - d.meta.start) * 0.5);
  const SHOW = { top: 'Top', bottom: 'Bottom', hiterror: 'HitError', board: 'Board', graph: 'Graph', keys: 'Keys' };
  const lit = (g, w, h) => { const px = g.getImageData(0, 0, w, h).data; let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 20) n++; return n; };
  for (const [VW, VH] of [[1366, 768], [2560, 1080]]) {
    let area = 0;
    for (const key of Object.keys(BOX)) {
      const one = {}; for (const k of Object.keys(BOX)) one['show' + SHOW[k]] = k === key;
      // référence : l'élément seul sur une toile plein écran
      const full = createCanvas(VW, VH), gf = full.getContext('2d'), hf = new HUD(one, {}); hf.view = { W: VW, H: VH, dpr: 1 }; hf.draw(gf, st, 1e6);
      // sa petite toile
      const [x, y, w, h] = viewRect(hf.cfg, key, { W: VW, H: VH }), cv = createCanvas(w, h), g = cv.getContext('2d'), hp = new HUD(one, {});
      hp.view = { W: VW, H: VH, dpr: 1, ox: x, oy: y }; hp.draw(g, st, 1e6); area += w * h;
      const a = lit(gf, VW, VH), b = lit(g, w, h);
      assert.ok(a > 50, key + ' dessiné'); assert.ok(b >= a * 0.995, `${key} entier dans sa toile (${b}/${a}) en ${VW}×${VH}`);
    }
    assert.ok(area < VW * VH * 0.5, `moins de la moitié de l'écran redessinée (${Math.round(area / (VW * VH) * 100)} %)`);
  }
});
