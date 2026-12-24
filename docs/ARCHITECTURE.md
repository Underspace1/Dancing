# Architecture de Dancing!

Ce document sert de plan pour qui ouvre le code : ce que fait chaque fichier, comment les morceaux s'enchaînent
et où regarder pour changer quelque chose. Le mode d'emploi pour les joueurs est dans le [README](../README.md).

## Vue d'ensemble

```
Dancing!.exe (coque Tauri, app/src-tauri)
   └─ lance runtime/node.exe server.mjs ──► serveur local http://127.0.0.1:24070
                                              ├─ sert l'interface (web/index.html + web/app.js)
                                              ├─ pilote danser (rendu osu! standard) et ffmpeg
                                              ├─ dessine l'overlay et les autres modes de jeu (Node + @napi-rs/canvas)
                                              └─ installe et pilote tosu (overlay en jeu, widgets)
```

- **L'interface** est une page web (`web/`), affichée par la coque Tauri. Elle ne parle qu'au serveur, par `/api/...`.
- **Le serveur** (`server.mjs`, puis `dancing-server.mjs`) fait tout le travail : lecture des replays, rendus,
  installation de tosu, compte osu!, publication, etc.
- **Le dessin** est partagé : les mêmes modules de `web/` dessinent l'aperçu dans le navigateur, la vidéo côté Node,
  et l'overlay en jeu dans tosu. Toutes les coordonnées sont dans un espace de référence **1920 × 1080**.

## Lancer en développement

```bash
npm ci                       # dépendances : @napi-rs/canvas (dessin côté Node), @fontsource/nunito (police)
node server.mjs              # puis ouvrir http://127.0.0.1:24070
node --test dancing.test.mjs # tous les tests
```

Sans danser ni tosu (par exemple sous Linux), l'interface, l'aperçu, les tests et la plupart des API fonctionnent ;
le rendu vidéo osu! standard et l'overlay en jeu demandent les outils Windows livrés avec l'installateur.

## Carte des fichiers

### Serveur (racine du dépôt, fichiers `.mjs`)

| Fichier | Rôle |
| --- | --- |
| `server.mjs` | Point d'entrée : ouvre le port tout de suite, puis charge `dancing-server.mjs`. |
| `dancing-server.mjs` | Serveur principal : réglages, liste des replays, rendus, routes HTTP `/api/...`. |
| `extras.mjs` | Widgets tosu (catalogue, installation, service avec les données du replay), presets perso, mises à jour de tosu et danser. |
| `ingame.mjs` | Overlay en jeu : overlays installés dans tosu, disposition (synchronisée en direct), réglages, lancement. |
| `compose.mjs` | Dessine l'overlay image par image sur la vidéo de danser (processus séparé, une tranche par processus). |
| `segments.mjs` | Découpe un rendu en tranches parallèles puis les recolle sans réencoder. |
| `ffmpeg-tool.mjs` | Trouve et appelle ffmpeg (overlay, recollage, clips, studio). |
| `mania.mjs`, `quaver.mjs`, `rulesets.mjs` | Lecture et jugement des replays osu!mania, Quaver, taiko et catch. |
| `mania-render.mjs` | Rendu vidéo des modes que danser ne gère pas (mania, Quaver, taiko, catch). |
| `analyzer.mjs` | Replay Analyzer / Miss Analyzer : rejoue un replay et explique chaque miss. |
| `vs.mjs` | Mode VS : plusieurs replays de la même map côte à côte. |
| `clips.mjs` | Moments forts et clips verticaux (TikTok, Shorts, Reels). |
| `studio.mjs` | Studio de montage multipiste (projets dans `data/studio`). |
| `publish.mjs` | Publication sur YouTube et TikTok. |
| `osu-account.mjs` | Connexion au compte osu! (OAuth), scores et téléchargement de replays. |
| `osu-detect.mjs` | Détection automatique des dossiers osu! (stable et lazer). |
| `lazer-import.mjs`, `realm-lite.mjs` | Import des maps et skins d'osu! lazer, lecteur minimal de sa base Realm. |
| `share.mjs`, `open-link.mjs` | Partage de presets (liens `dancing://` et fichiers `.dancing`). |
| `syo.mjs` | Rendus demandés depuis Show You Osu. |
| `widget-import.mjs` | Import de widgets perso (HTML, PHP, CSS, image, ZIP). |
| `lzma.mjs` | Décodeur LZMA des replays `.osr`. |
| `make-store-widgets.mjs` | Outil de développement : régénère les widgets de `store/`. Pas livré dans l'appli. |

### Interface et dessin (`web/`)

| Fichier | Rôle |
| --- | --- |
| `index.html`, `style.css`, `app.js` | L'application (`app.js` est découpé en sections, voir son sommaire en tête de fichier). |
| `i18n.js` | Traduction anglaise à la volée (l'appli est écrite en français). |
| `hud.js` | **Moteur de l'overlay** : dessine le HUD (bandeau, combo, classement, touches…) pour l'aperçu, la vidéo et le jeu. |
| `hud-styles.js` | Styles de HUD alternatifs (Diffusion, Épure, Capsule…). |
| `scenes.js` | Scènes d'intro et de résultats. |
| `presets.js`, `dancing-widgets.js` | Presets intégrés et widgets natifs Dancing!. |
| `demo-data.js` | Faux replay de démonstration (aperçu sans replay, tests). |
| `mania.js`, `rulesets.js`, `engines.js`, `osu-skin.js` | Dessin des modes mania/Quaver, taiko, catch et lecture des skins. |
| `tosu-emu.js` | Fabrique les messages au format de tosu à partir d'un replay. |
| `tosu-shim.js` | Injecté dans chaque widget tosu de l'aperçu : remplace ses connexions par les données du replay. |
| `tosu.js`, `overlay.html` | **Overlay en jeu** : branche le moteur `hud.js` sur les vraies données de tosu. |
| `stage.html` | Page rendue image par image par Chromium pour capturer les widgets tosu en vidéo. |
| `analyzer.js`, `vs.js`, `studio.js`, `studio-draw.js`, `publish.js` | Vues Analyzer, VS, Studio et Publier. |
| `widget-maker.js`, `widget-prompt.js`, `dancing-live.js` | Créateur de widgets, prompt pour IA, moteur qui anime les widgets importés. |

### Le reste

| Dossier / fichier | Rôle |
| --- | --- |
| `store/` | Widgets du store intégré (générés par `make-store-widgets.mjs`). |
| `app/src-tauri/` | Coque native (Rust, Tauri) : lance le serveur sans console, affiche l'écran de démarrage puis l'appli, arrête tout à la fermeture. |
| `app/installer/`, `app/installer-ui/`, `app/splash/` | Installateur et écran de démarrage. |
| `app/Dancing.cs`, `app/fonts/` | Lanceur Windows Forms compilé par `build-portable.ps1`. |
| `patch/danser-hud.patch` | Modification de danser qui exporte le HUD (jugements, touches, pp…) pendant l'enregistrement. |
| `tools/repack-release.py` | Fabrique un installateur avec le code du dépôt, sans rien recompiler (utilisé par la publication). |
| `build-portable.ps1`, `build-installer.ps1`, `publier-sans-git.ps1` | Construction complète sous Windows (dossier portable, installateur). |
| `site/`, `deploy-site.sh` | Site dancing.click et son script de mise en ligne. |
| `test/` | Fichiers de test (`lazer-mini.realm`). |
| `third-party/` | Licences des outils livrés. |

## Comment se passe un rendu osu! standard

1. L'interface envoie `/api/render` avec le replay choisi ; le serveur écrit un profil danser (`replay-hud-v2.json`).
2. **danser** (version modifiée, voir `patch/`) enregistre la vidéo du gameplay et exporte en même temps un JSON
   avec chaque jugement, chaque appui de touche, le classement, les pp et la vie, image par image.
3. **`compose.mjs`** redessine l'overlay (`web/hud.js`, scènes, widgets) sur la même horloge que la vidéo et le fusionne
   avec ffmpeg. Le travail est découpé en tranches parallèles par `segments.mjs`, puis recollé sans réencodage.
4. La vidéo finale arrive dans le dossier de sortie et se lit dans l'interface.

Les autres modes (mania, Quaver, taiko, catch) passent par `mania-render.mjs`, qui dessine tout lui-même.

## Overlay en jeu (tosu)

- `installTosu()` (dans `dancing-server.mjs`) copie l'overlay tournoi dans le dossier `static` de tosu : l'overlay complet
  (« Replay HUD 2 ») et un overlay par élément (« Dancing! Tournoi - Classement », « - Touches »…).
- `ingame.mjs` écrit la disposition dans `settings/__ingame__.values.json` (profil `dancing`) et l'envoie aussi en direct
  à tosu par sa commande `saveSettings`. L'éditeur de l'appli travaille en 1920 × 1080 ; les positions sont converties
  à la taille de l'écran du joueur.
- Dans le jeu, `web/tosu.js` lit les données de tosu (`/websocket/v2` et `/websocket/v2/precise`) et dessine avec `web/hud.js`,
  une petite toile par élément, à la cadence choisie dans « Performance en jeu ».

## Publier une version

1. Monter `version` dans `package.json` et ajouter les notes en tête de `RELEASE_NOTES.md` et `RELEASE_NOTES.en.md`.
2. Pousser sur `main`, puis lancer l'action GitHub **Publier une version** (onglet Actions). Elle reprend l'installateur
   de la dernière release, y remplace le code (`tools/repack-release.py`), lance les tests et crée la release en brouillon.
3. Tester l'installateur, puis cliquer « Publish release ».

Une construction complète (`build-portable.ps1` puis `build-installer.ps1`) n'est utile que si Dancing!.exe, danser,
tosu ou les dépendances Node changent.

## Conventions

- Code, commentaires et interface en **français** ; l'anglais de l'interface passe par `web/i18n.js`
  (chaque nouveau texte affiché y reçoit sa traduction).
- Pas de framework côté interface : `app.js` construit le DOM avec la petite fonction `el()`.
- Le dessin vit dans `web/` pour servir à la fois au navigateur et à Node : pas d'accès au DOM dans ces modules de dessin.
- Les tests sont dans `dancing.test.mjs` ; la publication s'arrête si un test échoue.
- Les données personnelles (`data/`, `videos/`, `cache/`) ne sont jamais dans le dépôt ni dans l'installateur.
