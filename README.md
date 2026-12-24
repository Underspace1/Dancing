<div align="center">

# Dancing!

**Tes replays osu! en vidéos prêtes à poster.**
Overlay animé, intro et écran de fin, widgets, studio de montage, partage en un lien.

[![Télécharger](https://img.shields.io/github/v/release/Underspace1/Dancing?label=T%C3%A9l%C3%A9charger&style=for-the-badge&color=ff66ab)](https://github.com/Underspace1/Dancing/releases/latest)
![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-0078d4?style=for-the-badge)
[![Site](https://img.shields.io/badge/site-dancing.click-111?style=for-the-badge)](https://dancing.click)

![Dancing!](previews/1-app-rendu.jpg)

</div>

## Installation

1. Télécharge **`Dancing-Setup.exe`** (osu!) ou **`Dancing-Quaver.exe`** (Quaver) dans la [dernière release](https://github.com/Underspace1/Dancing/releases/latest).
2. Lance-le et choisis le dossier d'installation.
3. Ouvre Dancing! : il trouve tout seul tes dossiers osu! (Songs, Skins, Replays) ou Quaver.

Rien d'autre à installer : danser, tosu, Node et ffmpeg sont fournis. Les mises à jour se font en un clic au démarrage, réglages, vidéos et widgets gardés.

## En 4 étapes

1. Choisis un replay dans la liste, dépose un `.osr`, ou récupère-le depuis **ton compte osu!**.
2. Choisis un preset et ajuste couleurs et disposition (onglet **Style**).
3. Règle la résolution, l'intro et la fin (onglet **Vidéo**).
4. **Aperçu 12 s** pour vérifier, puis **Exporter la vidéo**.

## Fonctionnalités

### Rendu
- **Overlay synchronisé à l'image près** : score, combo, pp en direct et si FC, barre d'erreur, touches, classement de la map, graphique de difficulté.
- **Presets** avec miniature : Référence, Néon, Glacier, Ambre, Tournoi, Monochrome, et trois styles au dessin entièrement différent : **Diffusion** (plaques de retransmission bleu nuit et or), **Épure** (minimal, filets fins) et **Capsule** (verre arrondi, vie en anneau autour du portrait).
- **Intro et écran de fin animés**, musique de la map, flou de mouvement calculé sur GPU.
- **Rendu rapide** en tranches parallèles, avec l'encodeur de ta carte graphique (NVIDIA, AMD, Intel).

### Tous les modes
- **osu!standard** via danser, **osu!mania**, **osu!taiko** et **osu!catch** dessinés par Dancing! (maps natives ou converties en taiko et catch).
- **Skins osu!** appliqués aux modes mania, taiko et catch : notes, touches, jugements, cercles, fruits et attrapeur.
- **Quaver** : replays `.qr` rendus par le moteur mania.

### Overlay et widgets
- **Widgets tosu** : catalogue officiel, store Dancing! et créateur sans code.
- **Import de widgets** (HTML, CSS, PHP, image, GIF, ZIP) animés automatiquement par Dancing! Live.
- **Widgets par IA** : choisis une direction artistique parmi 8 et jusqu'à 20 widgets, copie le prompt pour ChatGPT ou Claude, puis importe le résultat.
- **Overlay en jeu** : l'overlay tournoi et tes overlays tosu directement sur l'écran d'osu!.

### Montage et partage
- **Studio de montage plein écran** : timeline multipiste avec zoom à la molette, vignettes et formes d'onde, coupes, transitions, textes, images, musique, filtres de couleur, marqueurs, glisser-déposer, export 16:9, 9:16 ou carré.
- **Compte osu!** : « Se connecter avec osu! », tes scores récents et meilleurs, et leurs replays récupérés en un clic.
- **Partage** : un lien `dancing.click/s/…` affiche la carte du score et la vidéo, sans serveur (tout est dans le lien).
- **Publication** directe sur YouTube ou dans la boîte TikTok, titre et description proposés.
- **Partage de presets** par lien ou fichier `.dancing`, widgets compris.

### Outils
- **Replay Analyzer** : chaque miss et slider break avec sa raison, rejoué au ralenti.
- **Mode VS** : jusqu'à 10 replays de la même map face à face, puis une vidéo avec tous les curseurs.
- **Français ou anglais**, 5 thèmes d'interface, notes de version dans l'appli après chaque mise à jour.

| Presets | Nouveaux styles | Écran de fin |
|---|---|---|
| ![](previews/2-presets.jpg) | ![](previews/8-styles.jpg) | ![](site/assets/resultats.jpg) |

| Store de widgets | Replay Analyzer | Mode VS |
|---|---|---|
| ![](previews/4-store.jpg) | ![](site/assets/s-app-analyzer.webp) | ![](site/assets/s-app-vs.webp) |

## Compte osu! et classement

Le classement et « Se connecter avec osu! » utilisent une application OAuth osu! (Plus → Compte osu!). Si tu crées la tienne sur [osu.ppy.sh → Paramètres → OAuth](https://osu.ppy.sh/home/account/edit#oauth), mets comme URL de rappel :

```
http://127.0.0.1:24070/api/osu/callback
```

Dancing! ne voit jamais ton mot de passe ; les jetons restent sur ton PC (`data/`).

## Pour les développeurs

Application Tauri autour d'une interface web servie par Node (`server.mjs`, port 24070). Tests : `node --test dancing.test.mjs`.

| Fichier | Rôle |
|---|---|
| `server.mjs`, `dancing-server.mjs` | point d'entrée (port ouvert tout de suite) et serveur local : replays, rendu, réglages |
| `compose.mjs`, `segments.mjs` | overlay image par image fusionné à la vidéo de danser, rendu en tranches parallèles |
| `ffmpeg-tool.mjs` | choix d'un ffmpeg complet (celui de danser, du PC, ou téléchargé une fois) |
| `web/hud.js`, `web/hud-styles.js` | moteur de dessin de l'overlay et styles Diffusion / Épure / Capsule |
| `web/scenes.js` | intro et écrans de fin |
| `mania*.mjs`, `rulesets.mjs`, `web/mania.js`, `web/rulesets.js` | moteurs osu!mania, osu!taiko et osu!catch |
| `web/osu-skin.js` | lecture des skins osu! (skin.ini, images) pour ces moteurs |
| `extras.mjs`, `ingame.mjs`, `widget-import.mjs`, `web/dancing-live.js` | widgets tosu, store, overlay en jeu, import et données live |
| `web/widget-prompt.js` | prompt des widgets par IA |
| `studio.mjs`, `web/studio*.js` | studio de montage (aperçu et export ffmpeg) |
| `osu-account.mjs` | compte osu! : OAuth, scores, replays |
| `publish.mjs`, `share.mjs`, `site/s/`, `site/p/` | publication YouTube / TikTok, partage de presets et de scores |
| `vs.mjs`, `analyzer.mjs` | mode VS, Replay Analyzer |
| `web/i18n.js` | interface en anglais |
| `patch/danser-hud.patch`, `app/` | export HUD ajouté à danser-go, coque Tauri et installateur |

Plan du code (rôle de chaque fichier, rendu, overlay en jeu, publication) : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Publier une version

1. Monte `version` dans `package.json` et écris les notes dans `RELEASE_NOTES.md` et `RELEASE_NOTES.en.md` (affichées dans l'appli après la mise à jour).
2. Onglet **Actions** → **Publier une version** → **Run workflow** : GitHub reprend l'installateur de la dernière release, y met le nouveau code, lance les tests et crée la release en brouillon.
3. Teste l'installateur, puis **Publish release**.

Pour reconstruire l'installateur complet (coque Tauri, outils) : `powershell -ExecutionPolicy Bypass -File build-installer.ps1`, ou `publier-sans-git.ps1` sans Git.

### Site

Le site ([dancing.click](https://dancing.click)) est dans `site/`. Mise en ligne sur le serveur : `sudo bash /opt/dancing/deploy-site.sh` (sauvegarde automatique, `--rollback` pour revenir en arrière).

## Crédits et licences

- [danser-go](https://github.com/Wieku/danser-go) de Wieku (GPL-3.0), modifié pour exporter les données de l'overlay. Le patch est dans `patch/`, les sources modifiées sont livrées avec l'application.
- [tosu](https://github.com/tosuapp/tosu) (LGPL-3.0), voir `third-party/tosu-LICENSE.txt`.
- Studio de montage inspiré d'[OpenCut](https://github.com/OpenCut-app/OpenCut).
- Polices [Nunito](https://fonts.google.com/specimen/Nunito) et [Geist](https://vercel.com/font) (SIL Open Font License).

Dancing! n'est pas affilié à osu! ni à ppy Pty Ltd.
