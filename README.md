<div align="center">

# Dancing!

**Transforme tes replays osu! en vidéos prêtes à poster : overlay animé, intro, écran de fin et widgets tosu.**

[![Télécharger](https://img.shields.io/github/v/release/Underspace1/Dancing?label=T%C3%A9l%C3%A9charger&style=for-the-badge&color=ff66ab)](https://github.com/Underspace1/Dancing/releases/latest)
![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-0078d4?style=for-the-badge)

![Dancing!](previews/1-app-rendu.jpg)

</div>

## Installation

1. Télécharge **`Dancing-Setup.exe`** (osu!) ou **`Dancing-Quaver.exe`** (Quaver) dans la [dernière release](https://github.com/Underspace1/Dancing/releases/latest).
2. Lance-le et choisis le dossier d'installation.
3. Ouvre Dancing! : il trouve tout seul ton dossier osu! (Songs, Skins, Replays) ou Quaver (Steam). Le jeu se change à tout moment dans la configuration.

Rien d'autre à installer : danser, tosu, Node et ffmpeg sont fournis. Quand une nouvelle version sort, Dancing! te propose de la mettre à jour au démarrage, en un clic. Tes réglages, vidéos et widgets sont gardés.

## Ce que ça fait

- **Rendu de replay** : danser rejoue le .osr. Dancing! dessine par-dessus un overlay synchronisé à l'image près : score, combo, pp en direct et si FC, barre d'erreur, touches, classement de la map, graphique de difficulté.
- **Presets** : plusieurs styles prêts à l'emploi (Référence, Néon, Glacier, Ambre, Tournoi…) avec miniature, entièrement personnalisables (couleurs, formes, disposition à la souris).
- **Intro et fin animées** : carte de la map avant le replay. L'écran de fin a deux styles : *Loupe* (note dans un cercle en verre, score détaillé, classement) ou *Classique* (répartition des frappes, carte de précision).
- **Classement global** de la map affiché sans rien configurer.
- **Widgets tosu** : catalogue officiel de tosu, store Dancing! (widgets en verre dépoli : PP Gauge, UR Bar, Strain Graph, Map Stats…) et créateur de widgets sans code. Ils tournent sur les données du replay, dans l'aperçu comme dans la vidéo.
- **osu!mania** : rendu complet des replays mania avec thèmes d'overlay exclusifs, intro et résultats.
- **osu!taiko et osu!catch** : rendus par Dancing! lui-même (tambour, notes don / kat, roulements, swells ; fruits, gouttes, bananes, hyperdash), maps natives ou converties, intro, résultats et widgets.
- **Mode VS** : plusieurs replays de la même map face à face, courbes de classement, dépassements, puis une vidéo danser avec tous les curseurs et le classement en direct.
- **Studio de montage** : montage multipiste façon OpenCut (replays bout à bout, coupes, transitions, textes animés, images, musique, vitesse, zoom), export 16:9, 9:16 ou carré.
- **Publication** : envoi direct sur YouTube ou dans la boîte TikTok, titre et description proposés, avec sa propre application développeur.
- **Partage de presets** : lien `dancing://` / page web qui ouvre le preset dans l'appli, ou fichier `.dancing` (widgets perso inclus).
- **Aperçu 12 s** avant le rendu complet, musique de la map sur l'intro et la fin, flou de mouvement calculé sur GPU.
- **Overlay en jeu** : bouton « Overlay en jeu » en haut de l'appli. Place l'overlay tournoi et tes overlays tosu sur l'écran d'osu!, règle chacun comme dans tosu, importe les tiens (.zip), puis « Lancer en jeu » active l'overlay en jeu de tosu et le démarre.
- **Replay Analyzer / Miss Analyzer** : bouton « Analyser ». Chaque miss et slider break avec sa raison (clic à côté, trop tôt, trop tard, pas de clic, notelock, slider lâché), rejoué au ralenti avec la traînée du curseur et sa position exacte au moment du miss ; UR, écart moyen et histogramme. Aussi pour osu!mania et Quaver.
- **Quaver** : replays `.qr` lus et rendus par le moteur mania de Dancing! (jugements Marv à Okay), analyse comprise.
- **Widgets importés** : HTML, PHP, CSS, image, GIF ou ZIP, rendus dynamiques automatiquement par Dancing! Live (`{{pp}}`, `{{acc}}`, `data-live="combo"`, id/classes connus, variables CSS `--dl-progress`…, classes `dl-hit` / `dl-miss`, `window.dancing.on(d => …)`).
- **Nouveautés** : après chaque mise à jour, les notes de version s'affichent dans l'appli (Plus → Nouveautés pour les revoir).
- **Français ou anglais** (Plus → Apparence → Langue) : l'interface passe en anglais, choisie toute seule si Windows n'est pas en français.
- **Thèmes** (Plus → Apparence) : Studio, Nuit, Papier, Arcade, Graphite, chacun avec ses propres boutons et contrôles, et une densité Confortable ou Compact. Au premier lancement : choix du style puis visite guidée.

| Presets | Store de widgets | Écran de fin |
|---|---|---|
| ![](previews/2-presets.jpg) | ![](previews/4-store.jpg) | ![](site/assets/resultats.jpg) |

## Utilisation

1. Choisis un replay dans la liste (ou dépose un `.osr`).
2. Choisis un preset, ajuste les couleurs et la disposition dans l'onglet **Style**.
3. Règle la résolution, l'intro et la fin dans l'onglet **Vidéo**.
4. **Aperçu 12 s** pour vérifier, puis **Exporter la vidéo**. Le fichier arrive dans le dossier `videos/`.

## Pour les développeurs

Dancing! est une application Tauri autour d'une interface web servie par `server.mjs` (Node, port 24070).

| Fichier | Rôle |
|---|---|
| `server.mjs` | point d'entrée : ouvre le port 24070 tout de suite, puis charge `dancing-server.mjs` |
| `dancing-server.mjs` | serveur local : replays, rendu, réglages, API osu! (modules lourds chargés à la demande) |
| `compose.mjs` | redessine l'overlay image par image et le fusionne à la vidéo de danser (ffmpeg) |
| `segments.mjs` | rendu en tranches parallèles, recollées sans réencodage |
| `web/hud.js` | moteur de dessin unique (vidéo, aperçu, overlay tosu) |
| `web/scenes.js` | intro et écrans de fin |
| `extras.mjs` | widgets tosu, store, compte osu!, mises à jour |
| `ingame.mjs` | overlay en jeu : disposition (format tosu), réglages des overlays, import, activation |
| `mania*.mjs`, `web/mania.js` | moteur osu!mania |
| `rulesets.mjs`, `web/rulesets.js` | moteurs osu!taiko et osu!catch (`web/engines.js` choisit le moteur) |
| `vs.mjs`, `web/vs.js` | mode VS (comparaison, rendu knockout de danser) |
| `studio.mjs`, `web/studio*.js` | studio de montage (aperçu et export ffmpeg) |
| `publish.mjs`, `web/publish.js` | publication YouTube / TikTok (OAuth, envoi par morceaux) |
| `share.mjs`, `open-link.mjs`, `site/p/` | partage de presets (lien, fichier .dancing, page web) |
| `web/i18n.js` | interface en anglais (dictionnaire français → anglais) |
| `patch/danser-hud.patch` | export HUD ajouté à danser-go |
| `app/` | coque Tauri et installateur |

Détails techniques : [docs/TECHNIQUE.md](docs/TECHNIQUE.md).

### Publier une version

**Depuis GitHub, sans PC** (quand seul le code de l'appli change) : monte `version` dans `package.json`, écris les notes dans
`RELEASE_NOTES.md` (elles s'affichent aussi dans l'appli après la mise à jour), puis onglet **Actions** → **Publier une version** → **Run workflow**. GitHub prend l'installateur de la
dernière release, y met le nouveau code (`tools/repack-release.py`), lance les tests et crée la release en brouillon :
télécharge l'installateur pour le tester, puis **Publish release**.

**Sans Git** (le plus simple) : télécharge `publier-sans-git.ps1` dans ton dossier Dancing, clic droit → « Exécuter avec PowerShell ».
Il récupère le dernier code sur GitHub, met à jour le dossier portable `dist\Dancing!`, construit `dist\Dancing!-Setup.exe`,
puis ouvre la page « Nouvelle release » avec les notes de `RELEASE_NOTES.md` dans le presse-papiers : glisse l'installateur, colle, publie.

**Avec Git** :

1. Monte la version dans `package.json` (c'est elle que l'appli compare aux releases).
2. Construis l'installateur : `powershell -ExecutionPolicy Bypass -File build-installer.ps1`.
3. Crée une release GitHub avec le tag `vX.Y.Z` et joins `dist/Dancing!-Setup.exe`. Les installations existantes la proposent au démarrage suivant.

## Crédits et licences

- [danser-go](https://github.com/Wieku/danser-go) de Wieku (GPL-3.0), modifié pour exporter les données de l'overlay. Le patch est dans `patch/`, et les sources modifiées sont livrées avec l'application.
- [tosu](https://github.com/tosuapp/tosu) (LGPL-3.0), voir `third-party/tosu-LICENSE.txt`.
- Police [Nunito](https://fonts.google.com/specimen/Nunito) (SIL Open Font License).

Dancing! n'est pas affilié à osu! ni à ppy Pty Ltd.
