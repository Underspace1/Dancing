// Prompt prêt à copier pour faire générer des widgets d'overlay par une IA (ChatGPT, Claude…).
// Les widgets produits s'importent tels quels (Importer un widget) : Dancing! Live (dancing-live.js) leur fournit les données.

// Directions artistiques : chaque « patte » a des motifs signature concrets (pas juste des couleurs), une typographie et un mouvement.
export const AI_THEMES = {
  lazer: { name: 'osu!lazer · Pulse', desc: `univers d'osu!lazer.
  Palette : fond #1a1418 à 82 %, rose #ff66ab, bleu ciel #66ccff, blanc cassé #f4eef2.
  Motifs signature : (1) des triangles fins façon fond d'osu!lazer qui dérivent lentement derrière le panneau (SVG, opacité 6-12 %) ; (2) des anneaux concentriques qui rappellent l'approach circle et se contractent à chaque note (dl-hit) ; (3) une fine barre rose verticale à gauche de chaque panneau, comme un « tab » actif.
  Typographie : chiffres très gras et serrés (letter-spacing -0.02em), libellés minuscules en capitales espacées (0.22em) en rose.
  Mouvement : respiration lente du halo (6 s), pulsation nette au beat des notes, entrée par fondu + léger zoom.` },
  hud: { name: 'Cyber HUD', desc: `interface de cockpit / HUD de science-fiction.
  Palette : cyan #3ef2ff, ambre #ffb347 pour les alertes, rouge #ff3b55 pour les miss, fond quasi transparent.
  Motifs signature : (1) crochets d'angle (corner brackets) en traits de 1,5 px au lieu de cadres pleins ; (2) graduations et règles millimétrées (repeating-linear-gradient) le long des bords ; (3) micro-étiquettes techniques en chasse fixe (ex. « SYS/PP », « 0x2F », « ACC.LOCK ») ; (4) lignes de balayage (scanlines) très légères.
  Typographie : chasse fixe (Consolas, "Cascadia Mono") pour les étiquettes, étroite et grasse (Bahnschrift SemiBold Condensed) pour les valeurs.
  Mouvement : apparition par tracé des traits (stroke-dashoffset), clignotement bref des crochets au miss, barres segmentées qui se remplissent segment par segment.` },
  brutal: { name: 'Néo-brutaliste', desc: `néo-brutalisme éditorial.
  Palette : blanc #fffdf5, noir #111, une couleur acide #d4ff3a, rose vif #ff5fa2 en second.
  Motifs signature : (1) bordures noires épaisses (3-4 px) avec ombre portée dure décalée (6px 6px 0 #111, sans flou) ; (2) étiquettes en ruban tournées de -3° à -6°, posées en travers du coin ; (3) très gros chiffres qui débordent presque du cadre ; (4) petits autocollants (étoile, flèche) en SVG.
  Typographie : grotesque très grasse (Arial Black, "Segoe UI Black"), capitales, aucun dégradé.
  Mouvement : rebonds secs (cubic-bezier(.3,1.6,.5,1)), l'ombre « s'écrase » quand on frappe une note, secousse franche au miss.` },
  y2k: { name: 'Y2K chrome', desc: `esthétique Y2K / chrome liquide.
  Palette : chrome (dégradés argent #f5f7fa → #9aa3ad → #ffffff), reflets holographiques (conic-gradient lavande, menthe, pêche, bleu), touches de rose bonbon.
  Motifs signature : (1) texte et contours chromés (background-clip:text avec dégradé métallique + liseré clair) ; (2) une surface holographique iridescente qui tourne lentement (conic-gradient animé) ; (3) étincelles en étoile à 4 branches qui scintillent ; (4) formes en pilule très bombées avec reflet en haut.
  Typographie : ronde et épaisse, italique légère sur les valeurs.
  Mouvement : reflet qui balaie la surface toutes les 3-5 s, étincelles sur les paliers de combo, élasticité douce.` },
  manga: { name: 'Manga / anime', desc: `planche de manga.
  Palette : noir et blanc dominants, une couleur d'accent saturée (rouge #ff2e4d ou rose #ff66ab), papier légèrement crème.
  Motifs signature : (1) trame de points (halftone) en radial-gradient répété, plus dense vers un coin ; (2) traits de vitesse (speed lines) en rayons autour des gros chiffres ; (3) bordures de case épaisses et irrégulières ; (4) bulle d'onomatopée (« BAM! », « MISS... ») qui surgit sur les événements.
  Typographie : capitales grasses avec contour noir épais (paint-order: stroke), légère inclinaison.
  Mouvement : impact avec rayons qui jaillissent, petit tremblement de case au miss, bulles qui apparaissent en zoom puis s'effacent.` },
  esport: { name: 'Broadcast esport', desc: `habillage de retransmission esport / tournoi.
  Palette : bleu nuit #0b1430, or #f2c94c, blanc, avec un dégradé subtil sur les plaques.
  Motifs signature : (1) plaques en parallélogramme (clip-path, coupe à 12-18°) superposées en 2 ou 3 épaisseurs décalées ; (2) bandes fines de couleur sur le bord d'attaque ; (3) un reflet lumineux qui traverse la plaque (« gloss sweep ») ; (4) petits chevrons ››› comme séparateurs.
  Typographie : condensée et grasse en capitales (Bahnschrift Condensed), chiffres tabulaires.
  Mouvement : entrées en volet (clip-path wipe) de gauche à droite, couches qui arrivent en cascade (décalage 60 ms), sweep doré sur les records.` },
  aurora: { name: 'Verre aurore', desc: `verre dépoli premium avec aurore.
  Palette : verre blanc à 8-12 %, aurore en dégradés flous violet #8b7bff, menthe #5fe3c0, rose #ff7ab8 qui bougent lentement derrière.
  Motifs signature : (1) taches d'aurore floues animées derrière le verre ; (2) grain fin par-dessus (SVG feTurbulence, opacité 4-6 %) pour un rendu « matière » ; (3) liseré lumineux dégradé sur le bord (border-image ou masque), plus clair en haut à gauche ; (4) ombre interne douce.
  Typographie : moderne et nette, chiffres légers mais grands, libellés fins.
  Mouvement : aurore qui dérive en boucle (10-15 s), lueur qui s'intensifie avec le combo, transitions très douces.` },
  arcade: { name: 'Arcade CRT', desc: `borne d'arcade rétro sur écran cathodique.
  Palette : noir profond, phosphore vert #39ff88 ou ambre #ffb000, magenta #ff3df2 pour les accents.
  Motifs signature : (1) lignes de balayage horizontales + léger vignetage d'écran courbé ; (2) lueur de phosphore (text-shadow multiples) et léger décalage RVB (aberration chromatique) sur les gros chiffres ; (3) chiffres façon afficheur 7 segments ou pixels (construits en CSS/SVG) ; (4) cadre de borne biseauté.
  Typographie : chasse fixe, capitales, valeurs comme un tableau des scores.
  Mouvement : léger scintillement d'écran, glitch bref au miss, « INSERT COIN » / « COMBO! » qui clignote aux paliers.` },
};

export const AI_WIDGETS = {
  pp: 'Compteur de pp : gros chiffre qui défile, pp si FC en dessous avec une fine jauge entre les deux, petit éclat quand le pp augmente',
  acc: 'Précision en % avec le rang actuel (SS, S, A…) en grand badge coloré, qui change avec une transition quand le rang baisse ou monte',
  combo: 'Combo en très grand : pulse à chaque note, s\'effondre visuellement au miss (chute, fissure ou dispersion selon le thème), libellé « x » stylé',
  hits: 'Compteurs 300 / 100 / 50 / miss en colonnes ou pastilles, chacune dans sa couleur, celle qui vient de changer s\'illumine brièvement',
  ur: 'Barre d\'erreur de frappe : fenêtres de jugement colorées, un trait par note (d.errors) qui apparaît puis s\'estompe, flèche de moyenne qui glisse, valeur UR au-dessus',
  keys: 'Key overlay K1 / K2 : touches qui s\'enfoncent physiquement (décalage + ombre), traînées verticales qui défilent vers le haut à chaque appui, compteurs sous chaque touche',
  progress: 'Barre de progression de la map : remplissage animé, curseur lumineux, temps écoulé / durée, petits repères tous les 25 %',
  hp: 'Barre de vie : remplissage lissé, couleur qui vire au rouge sous 30 % avec battement d\'alerte, éclat quand elle remonte',
  map: 'Carte de la map : titre (défilement si trop long), artiste, difficulté, mappeur, étoiles et BPM en pastilles, avec un élément décoratif fort du thème',
  score: 'Score avec séparateurs de milliers, chiffres qui roulent comme un compteur mécanique',
  mods: 'Badges des mods actifs (HD, HR, DT, NC, FL, EZ…) chacun avec sa forme et sa couleur, apparition en cascade',
  miss: 'Compteur de miss : calme quand il vaut 0 (« clean »), puis tremblement, flash rouge et petite onomatopée ou glitch à chaque miss',
  ppgauge: 'Jauge circulaire (SVG) du pp actuel par rapport au pp si FC, avec graduations, aiguille ou arc lumineux, pp au centre',
  milestone: 'Bandeau de palier de combo (100, 250, 500, 1000, 2000) : surgit avec une grosse animation propre au thème, reste 1,5 s puis repart, invisible le reste du temps',
  sb: 'Compteur de slider breaks discret mais stylé, qui réagit quand il augmente',
  grade: 'Gros rang actuel (SS, S, A…) façon emblème, couleur et effet propres à chaque rang (SS doré/argenté brillant, D terne)',
  stars: 'Étoiles et BPM en direct en pastilles, l\'icône du BPM bat au tempo réel (durée d\'animation = 60/bpm s)',
  fcstatus: 'Indicateur « FC » tant qu\'il n\'y a aucun miss, qui bascule en « CHOKE » / « x miss » avec une transition marquante',
  time: 'Temps restant de la map en grand, avec un anneau de progression autour',
  player: 'Carte joueur : pseudo en grand, précision et pp, avatar remplacé par une initiale stylisée dans une forme du thème',
};

export const AI_LABELS = { pp: 'PP', acc: 'Précision', combo: 'Combo', hits: 'Hits', ur: 'Barre UR', keys: 'Touches', progress: 'Progression', hp: 'Vie', map: 'Fiche map', score: 'Score',
  mods: 'Mods', miss: 'Miss', ppgauge: 'Jauge pp', milestone: 'Paliers de combo', sb: 'Slider breaks', grade: 'Rang', stars: 'Étoiles et BPM', fcstatus: 'FC / Choke', time: 'Temps restant', player: 'Carte joueur' };

const FIELDS = `pp (pp actuel), fc (pp si full combo), acc (précision en %, ex. 98.73), combo, maxcombo, score, miss, h300, h100, h50, sb (slider breaks),
ur (unstable rate), grade (rang : SS, S, A, B, C, D), title, artist, diff (nom de la difficulté), mapper, player, sr (étoiles), bpm,
time (temps écoulé « m:ss »), length (durée « m:ss »), progress (0 à 1), hp (vie, 0 à 1), mods (ex. « HDDT »), state (« play » pendant le jeu),
errors (tableau des derniers écarts de frappe en ms, négatif = en avance), keys ({ k1, k2, m1, m2 }, chacun { down: bool, count: nombre })`;

export function buildPrompt({ theme = 'lazer', kinds = Object.keys(AI_WIDGETS), extra = '' } = {}) {
  const th = AI_THEMES[theme] || AI_THEMES.lazer, list = kinds.filter(k => AI_WIDGETS[k]);
  return `Tu es directeur artistique et motion designer senior, spécialisé dans l'habillage de streams et de retransmissions esport. Crée ${list.length} widget${list.length > 1 ? 's' : ''} d'overlay pour le jeu de rythme osu!, avec une vraie patte graphique : on doit reconnaître la série au premier coup d'œil, comme un pack d'overlay vendu par un studio, pas des rectangles arrondis avec du texte.

DIRECTION ARTISTIQUE — « ${th.name} » : ${th.desc}${extra ? `\nConsignes du client : ${extra}` : ''}

SYSTÈME COMMUN À TOUS LES WIDGETS (cohérence du pack)
- Mêmes variables CSS en tête de chaque fichier (--accent, --accent-2, --ink, --panel, --glow, --radius, --ease) et même échelle typographique (valeur principale, valeur secondaire, micro-libellé).
- Au moins 2 des motifs signature de la direction artistique apparaissent sur CHAQUE widget.
- Chaque widget a au moins 3 couches visuelles : un fond (motif, texture, dégradé ou forme), un plan principal avec de la profondeur (ombres, liserés, reflets), des détails au premier plan (ornements, graduations, étiquettes, particules). Tout en CSS ou SVG inline : dégradés (linear, radial, conic), clip-path, masques, motifs SVG, feTurbulence pour le grain, filtres.
- Hiérarchie nette : la valeur principale est 2,5 à 4 fois plus grande que son libellé ; les unités (pp, %, ×) sont plus petites et plus légères que le chiffre.

ANIMATIONS (obligatoires sur chaque widget)
- Une entrée soignée (volet, tracé, zoom, cascade…) au chargement.
- Une animation d'attente subtile en boucle (4 à 15 s) pour que le widget vive même sans changement.
- Des réactions au jeu : à chaque note (classe dl-hit sur body), au miss (dl-miss), selon la pertinence du widget.
- Valeurs qui changent en douceur (interpolation ou chiffres qui roulent), jamais de saut brut. 60 i/s, uniquement transform / opacity / filter pour rester fluide.

À ÉVITER ABSOLUMENT
- Le simple rectangle arrondi gris avec un libellé et un chiffre.
- Les dégradés violet-bleu génériques, les emojis, les ombres floues partout, les polices non stylées.
- Le texte qui déborde, les éléments qui bougent quand un chiffre change de largeur.

WIDGETS À CRÉER
${list.map((k, i) => `${i + 1}. ${AI_WIDGETS[k]}`).join('\n')}

RÈGLES TECHNIQUES (obligatoires)
- Chaque widget est UN fichier HTML autonome : CSS et JavaScript inline, aucune bibliothèque, aucune ressource externe (ni CDN, ni Google Fonts, ni image en ligne). Polices : piles système stylées (ex. "Bahnschrift", "Segoe UI Variable Display", "Arial Black", Consolas, system-ui). Graphismes en SVG inline.
- Fond de page transparent (html, body { background: transparent; margin: 0; overflow: hidden }). Taille fixe adaptée, indiquée en commentaire en haut du fichier (ex. <!-- 460x140 -->). Laisse 12 à 20 px de marge pour les lueurs et ombres.
- Les données arrivent toutes seules : le logiciel Dancing! ajoute un script qui expose window.dancing. N'ouvre AUCUN WebSocket toi-même. Écris :
  window.dancing.on(d => { /* mettre à jour l'affichage avec d */ });
  Champs de d : ${FIELDS}
- Raccourcis sans JavaScript : {{pp}}, {{acc}}, {{combo}}… dans le HTML, ou <span data-live="pp"></span>. Variables CSS mises à jour : --dl-progress, --dl-hp, --dl-acc (0 à 1), --dl-combo, --dl-pp. Classes sur <body> : dl-playing (en jeu), dl-hit (à chaque note, 160 ms), dl-miss (à chaque miss, 420 ms), dl-fc (aucun miss), dl-k1 / dl-k2 (touche enfoncée).
- font-variant-numeric: tabular-nums et largeurs réservées pour tous les chiffres.
- Simulateur de test : à la fin, si window.dancing est absent après 1 s, crée un faux window.dancing qui envoie des valeurs réalistes (combo qui monte, miss de temps en temps, d.errors, touches) et ajoute les classes dl-hit / dl-miss, pour que le widget s'anime en l'ouvrant simplement dans un navigateur.

AVANT DE RÉPONDRE, vérifie pour chaque widget : motifs signature présents, 3 couches, entrée + boucle + réactions, aucun débordement, cohérence avec les autres. Corrige ce qui manque.

RENDU : chaque widget dans son propre bloc de code, précédé de son nom de fichier (ex. pp-counter.html) et d'une phrase sur son idée visuelle. Je les importerai un par un dans Dancing! (Overlay en jeu → Importer un widget).`;
}
