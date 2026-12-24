// Overlay en jeu : branche le moteur web/hud.js sur les vraies données de tosu (/websocket/v2 et /websocket/v2/precise).
// Chargé par web/overlay.html, copié dans tosu par installTosu() (dancing-server.mjs) :
//   - overlay complet : une petite toile par élément, chacune accrochée à son bord d'écran ;
//   - élément seul (window.DANCING_PART) : l'élément remplit la fenêtre que tosu lui donne.
// Cadence et résolution suivent le réglage « Performance en jeu » (hud-config.json, relu toutes les 4 s).
import { HUD, sortBoard, modList, BOX, PART_PAD, viewRect } from './hud.js';

const norm = t => { try { return JSON.stringify(JSON.parse(t)); } catch { return ''; } };
const cfgText = norm(await fetch('hud-config.json', { cache: 'no-store' }).then(r => r.text()).catch(() => '{}')), cfg = JSON.parse(cfgText || '{}');
// Un seul élément (overlays « Dancing! Tournoi - … ») : window.DANCING_PART = 'board', 'keys'… ; sinon l'overlay complet.
const PART = typeof window !== 'undefined' && BOX[window.DANCING_PART] ? window.DANCING_PART : null;
if (PART) {
  for (const k of Object.keys(BOX)) cfg['show' + { top: 'Top', bottom: 'Bottom', hiterror: 'HitError', board: 'Board', graph: 'Graph', keys: 'Keys' }[k]] = k === PART;
  cfg.layout = {}; cfg.scale = 1;   // position et taille : réglées par la fenêtre de l'overlay dans tosu
}
await Promise.all(['600', '700', '800'].map(w => document.fonts.load(`${w} 24px Nunito`))).catch(() => {});
const host = location.host || '127.0.0.1:24050';
// Performance (réglage « Overlay en jeu » de Dancing!) : images par seconde et résolution de dessin.
// Tout ce que l'overlay redessine est recopié dans osu! : moins d'images et moins de pixels = moins de latence.
const PERF = { light: [30, .75], balanced: [60, 1], smooth: [120, 1] }[cfg.ingamePerf] || [60, 1];
const SHOW = { top: 'Top', bottom: 'Bottom', hiterror: 'HitError', board: 'Board', graph: 'Graph', keys: 'Keys' };
const assets = {};
// Une petite toile par élément (au lieu d'une toile plein écran) : seuls les pixels des éléments sont redessinés.
// Chaque élément a son propre HUD (ses animations ont leur propre horloge).
const views = (PART ? [PART] : Object.keys(BOX).filter(k => cfg['show' + SHOW[k]] !== false && (cfg.layout || {})[k]?.show !== false)).map(key => {
  const canvas = document.createElement('canvas'); document.body.append(canvas);
  const one = { ...cfg }; for (const k of Object.keys(BOX)) one['show' + SHOW[k]] = k === key;
  return { key, canvas, g: canvas.getContext('2d'), hud: new HUD(one, assets) };
});
const hud = views[0]?.hud || new HUD(cfg, assets);   // tri du classement, réglages communs
let VW = 0, VH = 0, DPR = 1;
function fit() {
  DPR = Math.min(1.5, window.devicePixelRatio || 1) * PERF[1]; VW = window.innerWidth || 1920; VH = window.innerHeight || 1080;
  // overlay complet : tosu lui donne la taille de l'écran ; si sa fenêtre est plus grande, on se cale sur l'écran réel
  if (!PART && screen.width && screen.height) { VW = Math.min(VW, screen.width); VH = Math.min(VH, screen.height); }
  for (const v of views) {
    const [x, y, w, h] = PART ? [0, 0, VW, VH] : viewRect(v.hud.cfg, v.key, { W: VW, H: VH });
    Object.assign(v.canvas.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    v.canvas.width = Math.max(1, Math.round(w * DPR)); v.canvas.height = Math.max(1, Math.round(h * DPR));
    v.rect = [x, y, w, h];
    if (!PART) v.hud.view = { W: VW, H: VH, dpr: DPR, ox: x, oy: y };
  }
}
fit(); window.addEventListener('resize', fit);
// Réglages changés dans Dancing! (style, performance) : l'overlay se recharge tout seul
setInterval(() => fetch('hud-config.json', { cache: 'no-store' }).then(r => r.text()).then(t => { const n = norm(t); if (n && n !== cfgText) location.reload(); }).catch(() => { }), 4000);
let d = null, precise = null, lastMap = '', lastPlayer = '';
const errors = [], lanes = { k1: [], k2: [] }, counts = { k1: 0, k2: 0 }, down = { k1: false, k2: false };
let seenErrors = 0;

function connect(path, onMsg) {
  const ws = new WebSocket(`ws://${host}${path}`);
  ws.onmessage = e => { try { onMsg(JSON.parse(e.data)); } catch { } };
  ws.onclose = () => setTimeout(() => connect(path, onMsg), 1500);
}
connect('/websocket/v2', m => { d = m; });
// flux « précis » (touches, erreurs de frappe, très fréquent) : seulement pour les éléments qui s'en servent
if (!PART || PART === 'keys' || PART === 'hiterror') connect('/websocket/v2/precise', m => { precise = m; laneUpdate(performance.now()); });

const loadImg = src => new Promise(r => { if (!src) return r(null); const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
const flag = cc => cc && /^[A-Z]{2}$/i.test(cc) ? `https://osu.ppy.sh/assets/images/flags/${[...cc.toUpperCase()].map(c => (0x1f1e6 + c.charCodeAt(0) - 65).toString(16)).join('-')}.svg` : null;

// Touches : lues à chaque message du flux « précis » de tosu (bien plus fréquent que l'affichage), datées avec l'horloge
// locale (le temps de la map n'arrive que toutes les ~150 ms). Un appui trop bref pour être vu entre deux messages est
// quand même compté et affiché grâce au compteur de tosu.
let laneMap = '';
function laneUpdate(now) {
  const k = precise?.keys || d?.keys || {};
  for (const [lane, a, b] of [['k1', 'k1', 'm1'], ['k2', 'k2', 'm2']]) {
    const isDown = !!(k[a]?.isPressed || k[b]?.isPressed), L = lanes[lane], n = (k[a]?.count || 0) + (k[b]?.count || 0);
    if (isDown && !down[lane]) L.push([now, null]);
    if (!isDown && down[lane] && L.length) L.at(-1)[1] = now;
    // appuis manqués (relâchés avant le message suivant) : le compteur a avancé sans qu'on voie la touche enfoncée
    const seen = n - counts[lane] - (isDown && !down[lane] ? 1 : 0);
    if (counts[lane] && seen > 0 && seen < 8) for (let i = seen; i > 0; i--) L.push([now - i * 25 - 30, now - i * 25]);
    down[lane] = isDown; counts[lane] = n;
    while (L.length > 24) L.shift();
  }
}

// Vie : tosu l'envoie sur 0-200, 0-100 ou 0-1 selon les versions. L'échelle est fixée par la plus grande valeur vue
// sur la map (la vie commence pleine), pour que la barre ne saute pas d'une échelle à l'autre.
let hpMax = 0;
const hpOf = v => { if (v == null) return 1; hpMax = Math.max(hpMax, v); const k = hpMax > 100 ? 200 : hpMax > 1.5 ? 100 : 1; return Math.max(0, Math.min(1, v / k)); };

function state(now) {
  const b = d.beatmap || {}, p = d.play || {}, perf = d.performance || {};
  const t = b.time?.live ?? 0;
  const mapKey = b.checksum || b.title;
  if (mapKey !== lastMap) { lastMap = mapKey; errors.length = 0; seenErrors = 0; lanes.k1 = []; lanes.k2 = []; hpMax = 0; }
  const he = precise?.hitErrors || p.hitErrorArray || [];
  if (he.length < seenErrors) seenErrors = 0;
  for (let i = seenErrors; i < he.length; i++) errors.push({ t, e: he[i] });
  seenErrors = he.length; while (errors.length > 64) errors.shift();
  if (!precise) laneUpdate(now);   // sans flux précis : à chaque image
  const keys = {};
  for (const k of ['k1', 'k2']) {
    const L = lanes[k], last = L.slice(-5).map(x => x[0]);
    const iv = last.length >= 2 ? (last.at(-1) - last[0]) / (last.length - 1) : 0;
    keys[k] = { presses: L, count: counts[k], down: down[k], bpm: iv > 0 && now - last.at(-1) < 1000 ? 30000 / iv : 0 };
  }
  const hits = p.hits || {}, od = b.stats?.od?.converted ?? b.stats?.od?.original ?? 8;
  const rate = p.mods?.rate || (/DT|NC/.test(p.mods?.name || '') ? 1.5 : /HT/.test(p.mods?.name || '') ? 0.75 : 1);
  const series = perf.graph?.series || [], xa = perf.graph?.xaxis || [];
  const pick = n => series.find(s => s.name === n)?.data || [];
  const name = p.playerName || d.profile?.name || '';
  if (name !== lastPlayer) {
    lastPlayer = name;
    const id = d.profile?.id; loadImg(cfg.avatarURL || (id ? `https://a.ppy.sh/${id}` : null)).then(i => assets.avatar = i);
    loadImg(flag(cfg.country || d.profile?.countryCode?.name || d.profile?.countryCode)).then(i => assets.flag = i);
  }
  const recent = errors.slice(-30);
  const st = {
    t, player: name, stars: b.stats?.stars?.live ?? b.stats?.stars?.total ?? 0, bpm: b.stats?.bpm?.realtime ?? b.stats?.bpm?.common ?? 0,
    score: p.score || 0, acc: p.accuracy ?? 100, grade: p.rank?.current || 'X', combo: p.combo?.current || 0, maxCombo: p.combo?.max || 0,
    pp: p.pp?.current || 0, fc: p.pp?.fc || perf.accuracy?.[100] || 0, ss: perf.accuracy?.[100] || 0, ur: p.unstableRate || 0,
    n100: hits['100'] || 0, n50: hits['50'] || 0, nmiss: hits['0'] || 0, nsb: hits.sliderBreaks || 0,
    hit50: (199.5 - 10 * od), hit100: (139.5 - 8 * od), hit300: (79.5 - 6 * od),
    errors, avgError: recent.length ? recent.reduce((a, e) => a + e.e, 0) / recent.length : 0,
    events: [], strains: { aim: pick('aim'), speed: pick('speed'), start: xa[0] || 0, section: xa.length > 1 ? xa[1] - xa[0] : 400 * rate },
    end: b.time?.lastObject || b.time?.mp3Length || 1, keys, keyT: now,   // touches datées en temps réel
    countryRank: cfg.countryRank || d.profile?.countryRank, globalRank: cfg.globalRank || d.profile?.globalRank,
    hp: hpOf(p.healthBar?.normal ?? p.healthBar?.smooth),
  };
  const lb = (d.leaderboard || []).map((e, i) => ({ key: e.isPlayer ? 'me' : 'l' + (e.name || i), name: e.name, player: !!e.isPlayer, score: e.score || 0, combo: e.maxCombo || e.combo?.max || 0, acc: e.accuracy || 0, pp: e.pp ?? null, grade: e.rank || 'A', misses: e.hits?.['0'] || 0, mods: modList(e.mods?.name), avatarImg: e.isPlayer ? assets.avatar : null }));
  if (lb.length && !lb.some(e => e.player)) lb.push({ key: 'me', name, player: true, score: st.score, combo: st.maxCombo, acc: st.acc, pp: st.pp, grade: st.grade, misses: st.nmiss, mods: modList(p.mods?.name), avatarImg: assets.avatar });
  for (const e of lb) if (e.player) Object.assign(e, { score: st.score, combo: st.maxCombo, acc: st.acc, pp: st.pp, grade: st.grade });
  st.board = sortBoard(lb, lb.some(e => !e.player && e.pp != null) ? hud.cfg.boardSort : 'score');
  return st;
}

// Pas d'effacement brutal : un état « hors jeu » de quelques instants (chargement, données en retard) garde l'image,
// l'overlay ne disparaît en fondu qu'après 1,5 s hors jeu.
// Économe pour ne pas peser sur osu! : images par seconde limitées (réglage Performance), plus rien à dessiner hors
// partie une fois l'overlay effacé, et chaque toile n'est vidée que si elle contient quelque chose.
let last = null, lastAt = -1e9, prev = -1e9, dirty = true;
const STEP = 1000 / PERF[0] - 1;
function clearAll() { for (const v of views) { v.g.setTransform(1, 0, 0, 1, 0, 0); v.g.clearRect(0, 0, v.canvas.width, v.canvas.height); } }
function frame(now) {
  requestAnimationFrame(frame);
  if (now - prev < STEP) return;
  prev = now;
  const playing = d && (d.state?.name === 'play' || d.state?.name === 'resultScreen' || d.state?.number === 2 || d.state?.number === 7);
  const fade = playing ? 1 : Math.max(0, 1 - (now - lastAt - 1500) / 400);
  if (!playing && fade <= 0) { if (dirty) { clearAll(); dirty = false; } return; }
  if (playing) { try { last = state(now); lastAt = now; } catch (e) { console.error(e); } }
  clearAll(); dirty = true;
  if (!last || fade <= 0) return;
  for (const v of views) {
    if (PART) {   // l'élément remplit la fenêtre de son overlay, sans se déformer
      const [bx, by, bw, bh] = BOX[PART], [mx, my] = PART_PAD(PART), s = Math.min(VW / (bw + 2 * mx), VH / (bh + 2 * my));
      v.g.setTransform(DPR * s, 0, 0, DPR * s, DPR * ((VW - (bw + 2 * mx) * s) / 2 - (bx - mx) * s), DPR * ((VH - (bh + 2 * my) * s) / 2 - (by - my) * s));
    }
    v.hud.cfg.opacity = (cfg.opacity ?? 1) * fade; v.hud.draw(v.g, last, now);
  }
}
requestAnimationFrame(frame);
