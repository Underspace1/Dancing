// Dancing! Live : rend dynamique n'importe quel widget importé (HTML, CSS, PHP converti, image, GIF).
// Copié dans chaque widget importé ; marche dans Dancing! (aperçu et vidéo) comme en jeu avec tosu.
//   {{pp}} {{acc}} {{combo}}… dans le texte ou les attributs   -> remplacés par les valeurs live
//   <span data-live="pp">                                      -> texte remplacé
//   id ou classe connus (pp, acc, combo, score, miss…)          -> rempli automatiquement (éléments sans enfants)
//   variables CSS sur :root : --dl-progress, --dl-hp, --dl-acc (0..1), --dl-combo, --dl-pp
//   classes sur <body> : dl-playing, dl-hit (à chaque note), dl-miss (à chaque miss), dl-fc (aucun miss)
//   window.dancing.on(d => …) : tes propres scripts reçoivent les mêmes valeurs, plus d.errors (derniers écarts de frappe
//   en ms, pour une barre UR) et d.keys ({ k1, k2, m1, m2 } : { down, count }) ; classes dl-k1 / dl-k2 sur <body> touche enfoncée
(() => {
  const ALIAS = { pp: 'pp', fc: 'fc', acc: 'acc', accuracy: 'acc', combo: 'combo', maxcombo: 'maxcombo', score: 'score', miss: 'miss', misses: 'miss', x: 'miss',
    h300: 'h300', count300: 'h300', h100: 'h100', count100: 'h100', h50: 'h50', count50: 'h50', sb: 'sb', sliderbreaks: 'sb', ur: 'ur', grade: 'grade', rank: 'grade',
    title: 'title', artist: 'artist', diff: 'diff', difficulty: 'diff', version: 'diff', mapper: 'mapper', creator: 'mapper', player: 'player', username: 'player', name: 'player',
    sr: 'sr', stars: 'sr', bpm: 'bpm', time: 'time', length: 'length', progress: 'progress', hp: 'hp', mods: 'mods', state: 'state' };
  const fmt = { pp: v => Math.round(v), fc: v => Math.round(v), acc: v => (+v).toFixed(2), score: v => Math.round(v).toLocaleString('fr-FR'), ur: v => (+v).toFixed(1), sr: v => (+v).toFixed(2),
    bpm: v => Math.round(v), progress: v => Math.round(v * 100), hp: v => Math.round(v * 100) };
  const mmss = ms => { ms = Math.max(0, ms || 0) / 1000; return Math.floor(ms / 60) + ':' + String(Math.floor(ms % 60)).padStart(2, '0'); };
  const listeners = [];
  let last = null, raw = null, pre = {};

  function pick(m) {
    const p = m.play || {}, b = m.beatmap || {}, h = p.hits || {}, t = b.time || {};
    const len = Math.max(1, (t.lastObject || 0) - (t.firstObject || 0));
    return {
      pp: p.pp?.current || 0, fc: p.pp?.fc || 0, acc: p.accuracy ?? 100, combo: p.combo?.current || 0, maxcombo: p.combo?.max || 0, score: p.score || 0,
      miss: h['0'] || 0, h300: h['300'] || 0, h100: h['100'] || 0, h50: h['50'] || 0, sb: h.sliderBreaks || 0, ur: p.unstableRate || 0, grade: p.rank?.current || '',
      title: b.title || '', artist: b.artist || '', diff: b.version || '', mapper: b.mapper || '', player: p.playerName || m.profile?.name || '',
      sr: b.stats?.stars?.live || b.stats?.stars?.total || 0, bpm: b.stats?.bpm?.realtime || 0, time: mmss((t.live || 0) - (t.firstObject || 0)), length: mmss(len),
      progress: Math.min(1, Math.max(0, ((t.live || 0) - (t.firstObject || 0)) / len)), hp: (p.healthBar?.normal ?? 200) / 200, mods: p.mods?.name || '', state: m.state?.name || '',
      errors: (pre.errors || p.hitErrorArray || []).slice(-60), keys: pre.keys || {},
    };
  }
  const show = (k, d) => { const v = d[k]; return v === undefined ? '' : fmt[k] ? fmt[k](v) : String(v); };
  const fill = (tpl, d) => tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, k) => { const key = ALIAS[k.toLowerCase()]; return key ? show(key, d) : all; });

  // modèles : textes et attributs contenant {{…}}, mémorisés une fois
  let texts = null, attrs = null, autos = null;
  function scan() {
    texts = []; attrs = []; autos = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) if (/\{\{\s*\w+\s*\}\}/.test(n.nodeValue)) texts.push([n, n.nodeValue]);
    for (const e of document.body.querySelectorAll('*')) {
      for (const a of [...e.attributes]) if (/\{\{\s*\w+\s*\}\}/.test(a.value)) attrs.push([e, a.name, a.value]);
      if (e.hasAttribute('data-live') || e.children.length || e.closest('[data-live-off]')) continue;
      const names = [e.id, ...e.classList].map(s => String(s).toLowerCase()), key = names.map(n => ALIAS[n]).find(Boolean);
      if (key && !/\{\{/.test(e.textContent)) autos.push([e, key]);
    }
  }
  function render(d) {
    if (!document.body) return;
    if (!texts) scan();
    for (const [n, tpl] of texts) { const v = fill(tpl, d); if (n.nodeValue !== v) n.nodeValue = v; }
    for (const [e, a, tpl] of attrs) { const v = fill(tpl, d); if (e.getAttribute(a) !== v) e.setAttribute(a, v); }
    for (const e of document.querySelectorAll('[data-live]')) { const k = ALIAS[e.dataset.live.toLowerCase()]; if (k) { const v = show(k, d); if (e.textContent !== v) e.textContent = v; } }
    for (const [e, k] of autos) { const v = show(k, d); if (e.textContent !== v) e.textContent = v; }
    const r = document.documentElement.style;
    r.setProperty('--dl-progress', d.progress.toFixed(4)); r.setProperty('--dl-hp', d.hp.toFixed(3)); r.setProperty('--dl-acc', (d.acc / 100).toFixed(4));
    r.setProperty('--dl-combo', d.combo); r.setProperty('--dl-pp', Math.round(d.pp));
    const cl = document.body.classList;
    cl.toggle('dl-playing', d.state === 'play'); cl.toggle('dl-fc', d.miss === 0 && d.sb === 0);
    for (const k of ['k1', 'k2', 'm1', 'm2']) cl.toggle('dl-' + k, !!d.keys[k]?.down);
    if (last) {
      if (d.miss > last.miss) flash('dl-miss', 420);
      if (d.combo > last.combo) flash('dl-hit', 160);
    }
    last = d;
    for (const f of listeners) { try { f(d); } catch (e) { console.error(e); } }
  }
  const timers = {};
  function flash(c, ms) { const cl = document.body.classList; cl.remove(c); void document.body.offsetWidth; cl.add(c); clearTimeout(timers[c]); timers[c] = setTimeout(() => cl.remove(c), ms); }

  // réactions prêtes à l'emploi : class="dl-pulse" (grossit à chaque note), "dl-shake" (tremble au miss), "dl-glow"
  const css = document.createElement('style');
  css.textContent = `@keyframes dl-pulse{0%{transform:scale(1)}40%{transform:scale(1.06)}100%{transform:scale(1)}}
@keyframes dl-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-6px) rotate(-1deg)}40%{transform:translateX(5px) rotate(1deg)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}
@keyframes dl-red{0%{filter:none}30%{filter:drop-shadow(0 0 14px #ff3b55) saturate(1.4) hue-rotate(-20deg)}100%{filter:none}}
.dl-hit .dl-pulse{animation:dl-pulse .16s ease-out}.dl-miss .dl-shake{animation:dl-shake .42s ease-out}.dl-miss .dl-redflash{animation:dl-red .42s ease-out}
.dl-glow{filter:drop-shadow(0 0 calc(min(var(--dl-combo,0),400) * .04px) rgba(255,255,255,.9))}
.dl-hide-idle{transition:opacity .4s}body:not(.dl-playing) .dl-hide-idle{opacity:0}`;
  (document.head || document.documentElement).append(css);

  let ws;
  function connect() {
    try { ws = new WebSocket(`ws://${location.host}/websocket/v2`); } catch { return setTimeout(connect, 2000); }
    ws.onmessage = e => { try { raw = JSON.parse(e.data); render(pick(raw)); } catch (err) { console.error(err); } };
    ws.onclose = () => setTimeout(connect, 1500);
  }
  // touches et écarts de frappe : socket « precise » de tosu
  function connectPrecise() {
    let w; try { w = new WebSocket(`ws://${location.host}/websocket/v2/precise`); } catch { return setTimeout(connectPrecise, 3000); }
    w.onmessage = e => { try { const m = JSON.parse(e.data), k = m.keys || {}; pre = { errors: m.hitErrors, keys: Object.fromEntries(['k1', 'k2', 'm1', 'm2'].map(n => [n, { down: !!k[n]?.isPressed, count: k[n]?.count || 0 }])) }; if (raw) render(pick(raw)); } catch { } };
    w.onclose = () => setTimeout(connectPrecise, 3000);
  }
  window.dancing = { on: f => { listeners.push(f); if (last) f(last); }, rescan: () => { texts = null; } };
  const go = () => { connect(); connectPrecise(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
