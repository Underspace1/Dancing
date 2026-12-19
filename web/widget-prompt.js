// Prompt prêt à copier pour faire générer des widgets d'overlay par une IA (ChatGPT, Claude…).
// Les widgets produits s'importent tels quels (Importer un widget) : Dancing! Live (dancing-live.js) leur fournit les données.

export const AI_THEMES = {
  lazer: { name: 'osu!lazer', desc: 'panneaux sombres #1f1a1d légèrement translucides, rose osu! #ff66ab en accent, coins arrondis 10 à 14 px, chiffres larges et gras, petits libellés en capitales espacées, transitions douces' },
  stable: { name: 'osu!stable classique', desc: 'pas de panneau, gros chiffres blancs en italique gras avec un contour sombre et une ombre portée, comme le HUD par défaut d\'osu!stable ; couleurs de jugements 300 bleu #66ccff, 100 vert #88dd44, 50 jaune #ffcc22, miss rouge #ff4444' },
  verre: { name: 'Verre dépoli', desc: 'cartes en verre dépoli (fond blanc à 8-12 % d\'opacité, backdrop-filter blur 16-20 px, liseré blanc à 15 %), reflet discret en haut, texte blanc, accent pastel' },
  neon: { name: 'Néon arcade', desc: 'fond noir, contours et textes néon cyan #22e6ff et magenta #ff2bd6 avec halos (text-shadow / box-shadow), police chasse fixe ou étroite, léger scintillement à chaque note' },
  minimal: { name: 'Minimal', desc: 'aucun fond, texte blanc fin, une seule couleur d\'accent, filets de 1-2 px, beaucoup d\'espace, aucun effet lumineux' },
  tournoi: { name: 'Diffusion de tournoi', desc: 'bandeaux horizontaux bleu nuit #0d1630 et or #f2c94c, angles coupés en biseau, typographie condensée en capitales, comme un habillage de stream de tournoi' },
  pastel: { name: 'Pastel doux', desc: 'tons pastel (lavande #c6b7ff, menthe #9ee5cf, pêche #f8ca8b), fonds crème translucides, coins très arrondis, animations rebondies légères' },
};

export const AI_WIDGETS = {
  pp: 'Compteur de pp en direct, avec le pp si full combo en plus petit',
  acc: 'Précision en % avec le rang actuel (SS, S, A…) coloré',
  combo: 'Combo actuel en grand, qui grossit à chaque note et se vide au miss',
  hits: 'Compteurs 300 / 100 / 50 / miss côte à côte, chacun dans sa couleur',
  ur: 'Barre d\'erreur de frappe (UR) : fenêtres colorées, un trait par note frappée qui s\'estompe, valeur UR au-dessus',
  keys: 'Key overlay K1 / K2 : deux touches qui s\'allument quand elles sont enfoncées, avec leur nombre d\'appuis',
  progress: 'Barre de progression de la map avec temps écoulé / durée totale',
  hp: 'Barre de vie fine qui passe au rouge sous 30 %',
  map: 'Fiche de la map : titre, artiste, difficulté, mappeur, étoiles et BPM',
  score: 'Score avec séparateurs de milliers, chiffres qui défilent',
  mods: 'Badges des mods actifs (HD, HR, DT…)',
  miss: 'Compteur de miss qui tremble et flashe en rouge à chaque miss',
  ppgauge: 'Jauge circulaire du pp actuel par rapport au pp si FC',
  milestone: 'Bandeau qui apparaît aux paliers de combo (100, 250, 500, 1000) puis disparaît',
  sb: 'Compteur de slider breaks',
  grade: 'Gros rang actuel (SS, S, A…) qui change de couleur selon le rang',
  stars: 'Étoiles et BPM en direct, en pastilles',
  fcstatus: 'Indicateur « FC » / « Choke » selon qu\'il y a eu un miss ou non',
  time: 'Temps restant de la map en grand',
  player: 'Carte joueur : pseudo, précision et pp',
};

export const AI_LABELS = { pp: 'PP', acc: 'Précision', combo: 'Combo', hits: 'Hits', ur: 'Barre UR', keys: 'Touches', progress: 'Progression', hp: 'Vie', map: 'Fiche map', score: 'Score',
  mods: 'Mods', miss: 'Miss', ppgauge: 'Jauge pp', milestone: 'Paliers de combo', sb: 'Slider breaks', grade: 'Rang', stars: 'Étoiles et BPM', fcstatus: 'FC / Choke', time: 'Temps restant', player: 'Carte joueur' };

const FIELDS = `pp (pp actuel), fc (pp si full combo), acc (précision en %, ex. 98.73), combo, maxcombo, score, miss, h300, h100, h50, sb (slider breaks),
ur (unstable rate), grade (rang : SS, S, A, B, C, D), title, artist, diff (nom de la difficulté), mapper, player, sr (étoiles), bpm,
time (temps écoulé « m:ss »), length (durée « m:ss »), progress (0 à 1), hp (vie, 0 à 1), mods (ex. « HDDT »), state (« play » pendant le jeu),
errors (tableau des derniers écarts de frappe en ms, négatif = en avance), keys ({ k1, k2, m1, m2 }, chacun { down: bool, count: nombre })`;

export function buildPrompt({ theme = 'lazer', kinds = Object.keys(AI_WIDGETS), extra = '' } = {}) {
  const th = AI_THEMES[theme] || AI_THEMES.lazer, list = kinds.filter(k => AI_WIDGETS[k]);
  return `Tu es un designer et développeur front-end spécialiste des overlays de stream osu!. Crée ${list.length} widget${list.length > 1 ? 's' : ''} d'overlay pour osu!, très soignés, dignes d'un streamer osu! connu.

Thème visuel commun à tous les widgets : « ${th.name} » — ${th.desc}.${extra ? `\nConsignes en plus : ${extra}` : ''}

Widgets à créer :
${list.map((k, i) => `${i + 1}. ${AI_WIDGETS[k]}`).join('\n')}

Règles techniques (obligatoires) :
- Chaque widget est UN fichier HTML autonome : CSS et JavaScript inline, aucune bibliothèque, aucune ressource externe (ni CDN, ni Google Fonts, ni image en ligne). Polices : piles système (ex. "Segoe UI", "Bahnschrift", system-ui, sans-serif). Images éventuelles en SVG inline.
- Le fond de la page est transparent (html, body { background: transparent; margin: 0 }). Le widget a une taille fixe adaptée (indique-la en commentaire en haut du fichier, ex. <!-- 420x120 -->) et rien ne dépasse.
- Les données arrivent toutes seules : le logiciel Dancing! ajoute un script qui expose window.dancing. N'ouvre AUCUN WebSocket toi-même. Écris :
  window.dancing.on(d => { /* mettre à jour l'affichage avec d */ });
  Champs de d : ${FIELDS}
- Raccourcis possibles sans JavaScript : {{pp}}, {{acc}}, {{combo}}… dans le HTML, ou <span data-live="pp"></span>. Variables CSS mises à jour : --dl-progress, --dl-hp, --dl-acc (0 à 1), --dl-combo, --dl-pp. Classes ajoutées sur <body> : dl-playing (en jeu), dl-hit (à chaque note, 160 ms), dl-miss (à chaque miss, 420 ms), dl-fc (aucun miss), dl-k1 / dl-k2 (touche enfoncée).
- Les chiffres ne font jamais bouger la mise en page : font-variant-numeric: tabular-nums et largeurs réservées. Les valeurs changent en douceur (interpolation ou défilement des chiffres), animations à 60 i/s fluides, sans saccade.
- Pour tester dans un navigateur sans Dancing!, ajoute à la fin un petit simulateur qui ne s'active que si window.dancing est absent après 1 s (valeurs fictives qui évoluent).
- Code propre et commenté brièvement en français.

Rendu attendu : chaque widget dans son propre bloc de code, précédé de son nom de fichier (ex. pp-counter.html). Je les importerai un par un dans Dancing! (Overlay en jeu → Importer un widget).`;
}
