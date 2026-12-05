// Mode VS : plusieurs replays de la même map, côte à côte.
// - comparaison dans l'appli : score estimé objet par objet (combo compris), précision, combo et classement au fil de la map,
//   recalé pour finir exactement sur le vrai score de chaque replay ; dépassements (qui passe devant qui, et quand) ;
// - rendu : le mode knockout de danser (-knockout2), tous les curseurs sur la même map avec le classement en direct.
import { analyzeReplay } from './analyzer.mjs';

export const VS_COLORS = ['#ff5d8f', '#4dd2ff', '#ffd23f', '#7cff6b', '#c18cff', '#ff9a3d', '#3dffc5', '#ff6b6b', '#8fa8ff', '#f0f0f0'];
const MOD_MULT = { HD: 1.06, HR: 1.06, DT: 1.12, NC: 1.12, FL: 1.12, EZ: 0.5, NF: 0.5, HT: 0.3, SO: 0.9 };
export const VS_MAX = 10;
const HIT = [0, 50, 100, 300];

// Courbes d'un joueur : score estimé (scoreV1 : valeur × (1 + combo × mult / 25)), précision et combo après chaque objet.
export function curves(objs, mods = [], realScore = 0) {
  const mult = mods.reduce((m, k) => m * (MOD_MULT[k] || 1), 1);
  let combo = 0, max = 0, score = 0, pts = 0, n = 0, miss = 0;
  const out = [];
  for (const o of [...objs].sort((a, b) => a.t - b.t)) {
    const v = o.r > 3 ? o.r : HIT[o.r ?? 0] ?? 0;   // analyseur : 3/2/1/0 = 300/100/50/miss
    score += v + v * (Math.max(combo - 1, 0) * mult) / 25;
    combo = v ? combo + 1 : 0; max = Math.max(max, combo); if (!v) miss++;
    pts += v; n++;
    out.push({ t: o.end || o.t, score, acc: pts / (300 * n), combo, max, miss });
  }
  const k = realScore > 0 && score > 0 ? realScore / score : 1;
  for (const p of out) p.score *= k;
  return out;
}

// Valeur d'une courbe au temps t (dernier objet passé).
function at(c, t) {
  let lo = 0, hi = c.length - 1, best = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].t <= t) { best = m; lo = m + 1; } else hi = m - 1; }
  return best < 0 ? { score: 0, acc: 1, combo: 0, max: 0, miss: 0 } : c[best];
}

export function compare(players, samples = 160) {
  const start = Math.min(...players.map(p => p.curve[0]?.t ?? 0)), end = Math.max(...players.map(p => p.curve.at(-1)?.t ?? 0));
  const times = Array.from({ length: samples }, (_, i) => Math.round(start + (end - start) * i / (samples - 1)));
  const rows = times.map(t => players.map(p => at(p.curve, t)));
  const rankOf = vals => { const order = vals.map((v, i) => i).sort((a, b) => vals[b].score - vals[a].score || vals[b].acc - vals[a].acc); const r = []; order.forEach((i, k) => { r[i] = k + 1; }); return r; };
  const ranks = rows.map(rankOf);
  // dépassements : sur la vraie suite d'objets, pas seulement les échantillons
  const events = [], all = [...new Set(players.flatMap(p => p.curve.map(c => c.t)))].sort((a, b) => a - b);
  let prev = null;
  for (const t of all) {
    const r = rankOf(players.map(p => at(p.curve, t)));
    if (prev) for (let i = 0; i < r.length; i++) if (r[i] < prev[i]) {
      const passed = players.map((_, j) => j).filter(j => prev[j] < prev[i] && r[j] > r[i]);
      if (passed.length) events.push({ t, who: i, over: passed, rank: r[i] });
    }
    prev = r;
  }
  const lead = ranks.map(r => r.indexOf(1));
  const leadTime = players.map((_, i) => lead.filter(x => x === i).length / samples);
  return { start, end, times, score: players.map((_, i) => rows.map(r => Math.round(r[i].score))), acc: players.map((_, i) => rows.map(r => +(r[i].acc * 100).toFixed(2))),
    combo: players.map((_, i) => rows.map(r => r[i].combo)), ranks: players.map((_, i) => ranks.map(r => r[i])), events: events.slice(0, 200), leadTime };
}

// files : chemins des .osr ; infos : readOsr de chacun. Vérifie que c'est la même map en osu!standard.
export async function vsCompare(files, infos, opts) {
  if (files.length < 2) throw Error('Choisis au moins 2 replays pour un VS.');
  if (files.length > VS_MAX) throw Error(`${VS_MAX} replays au maximum dans un VS.`);
  if (infos.some(i => i.mode !== 0)) throw Error('Le mode VS est réservé à osu!standard (danser ne rend pas le mania en knockout).');
  if (new Set(infos.map(i => i.md5)).size > 1) throw Error('Ces replays ne sont pas sur la même version de la map.');
  const players = [];
  for (const [k, file] of files.entries()) {
    const a = await analyzeReplay(file, opts), info = infos[k];
    players.push({ name: info.player, mods: info.mods, score: info.score, acc: +info.acc.toFixed(2), combo: info.combo, miss: info.miss, n100: info.n100, n50: info.n50,
      date: info.date, color: VS_COLORS[k % VS_COLORS.length], ur: a.stats.ur, curve: curves(a.objs, info.mods, info.score), meta: a.meta });
  }
  const m = players[0].meta, cmp = compare(players);
  const final = players.map((p, i) => i).sort((a, b) => players[b].score - players[a].score);
  return {
    map: { title: m.title, artist: m.artist, version: m.version, creator: m.creator, md5: infos[0].md5 },
    players: players.map(({ curve, meta, ...p }, i) => ({ ...p, rank: final.indexOf(i) + 1, maxCombo: curve.at(-1)?.max ?? p.combo })), ...cmp,
  };
}

// Réglages danser du rendu VS. mode : auto | showcase | 1v1 | elimination | maxcombo | ssorquit
export function knockoutSettings(vs = {}, count = 2) {
  const MODE = { elimination: 0, maxcombo: 1, showcase: 2, '1v1': 3, ssorquit: 4 };
  const mode = MODE[vs.mode] ?? (count === 2 ? 3 : 2);
  return {
    Mode: mode, LiveSort: vs.liveSort !== false, SortBy: ['Score', 'PP', 'Accuracy'].includes(vs.sortBy) ? vs.sortBy : 'Score',
    HideOverlayOnBreaks: !!vs.hideOnBreaks, MinCursorSize: +vs.minCursor || 3, MaxCursorSize: +vs.maxCursor || 7, SmokeEnabled: false,
    RevivePlayersAtEnd: vs.revive !== false, MinPlayers: 1, GraceEndTime: -10, BubbleMinimumCombo: 200, HideMods: vs.hideMods || '', AddDanser: false,
  };
}
