## Nouveautés

**3.17.2 : touches de l'overlay tournoi en jeu**
- Les touches s'affichent de nouveau quand tu appuies : elles sont lues à chaque message de tosu (bien plus souvent qu'avant) et datées en temps réel, au lieu de suivre le temps de la map qui n'arrive que toutes les ~150 ms.
- Même un appui très bref, relâché avant que tosu ne le voie enfoncé, apparaît grâce au compteur de touches.
- « Lancer en jeu » réactive la lecture des touches dans tosu si elle avait été coupée.

**3.17.1 : overlay en jeu beaucoup plus léger**
- L'overlay tournoi ne redessine plus tout l'écran : chaque élément (bandeau, classement, touches…) a sa propre petite zone, soit 3 à 4 fois moins de pixels recopiés dans osu! à chaque image (encore moins en 1440p, 4K ou ultra-large).
- Nouveau réglage **Performance en jeu** dans « Overlay en jeu » : Léger (30 images/s, dessin allégé, le moins de latence), Équilibré (60 images/s, par défaut) ou Fluide (120 images/s).
- Les changements de style et de performance s'appliquent dans le jeu en quelques secondes, sans relancer.

**3.17.0 : overlay en jeu piloté en direct depuis Dancing!**
- **En direct dans le jeu** : déplacer, redimensionner, afficher ou masquer un overlay dans « Overlay en jeu » s'applique tout de suite dans osu!, sans relancer.
- **Alignement façon Canva** : les overlays s'aimantent aux bords et aux centres des autres overlays et de l'écran, avec des guides roses (Alt pour déplacer librement). Boutons pour aligner à gauche, au centre, à droite, en haut, au milieu ou en bas, et flèches du clavier pour ajuster au pixel (Maj : 10 px).
- **À la taille de ton écran** : la disposition faite dans Dancing! est adaptée à la résolution de ton écran (1366×768, 1440p, 4K…).
- **Installer et placer en un clic** : depuis le catalogue ouvert dans « Overlay en jeu », un overlay est installé puis placé directement en jeu.
- **Plus léger pour osu!** : l'overlay Dancing! se limite à 60 images par seconde, ne dessine plus rien hors partie, et les éléments séparés n'écoutent plus le flux de données le plus rapide de tosu s'ils n'en ont pas besoin.
- Un overlay masqué reste masqué au redémarrage de tosu.

**3.16.1 : overlay tournoi en jeu, suite**
- Plus d'overlay en double : un même overlay ne peut plus être placé deux fois, et l'overlay tournoi complet et ses éléments séparés ne s'affichent plus ensemble. Les dispositions existantes sont nettoyées automatiquement.
- L'overlay tournoi complet occupe maintenant tout l'écran d'osu! tout seul, sans réglage de taille ni d'échelle (en fenêtré, réduis sa fenêtre dans l'éditeur de tosu).
- L'éditeur « Overlay en jeu » affiche de nouveau les overlays placés, animés avec le replay sélectionné.
- Le combo et les pp ne sont plus coupés dans leur élément séparé quand le combo est long.

**3.16.0 : overlay tournoi en jeu adapté à ton écran**
- L'overlay tournoi suit la taille réelle de ton écran (1366×768, 1440p, 4K, ultra-large…) : chaque élément reste collé à son bord (classement à gauche, touches à droite, bandeau en haut, combo en bas), sans bandes vides ni déformation, et reste net sur les écrans haute densité.
- Fini le clignotement : l'overlay ne s'efface plus lors des changements d'état passagers de tosu, et la barre de vie ne saute plus d'une échelle à l'autre.
- **Éléments séparés** : bandeau, combo et pp, barre d'erreur, classement, graphe et touches existent aussi en petits overlays indépendants. Dans Overlay en jeu → « Utiliser les éléments séparés », puis déplace et redimensionne chacun où tu veux.

**3.15.1 : overlay en jeu réparé**
- Corrige l'overlay en jeu qui ne s'affichait pas sur les PC à deux cartes graphiques (erreur « opening NT shared texture ») : au lancement, Dancing! règle Windows pour qu'osu! et l'overlay de tosu utilisent la même carte, la plus performante. Relance osu! une fois après la mise à jour.
- Corrige l'overlay tournoi en jeu resté vide depuis la 3.11 (un fichier des nouveaux styles n'était pas copié dans tosu).
- Les widgets importés reçoivent leurs données même si leur page n'a pas de balise <head>.

**3.15.0 : rendus pour ton profil Show You Osu**
- Depuis la configuration de ton profil sur **osushow.online**, choisis un replay et un overlay : Dancing! s'ouvre, tu acceptes, et la vidéo (720p) arrive toute seule sur ton profil.
- Rien ne démarre sans ton accord, et tes réglages (qualité, overlay, passage choisi) restent les mêmes.

**3.14.0 : import des maps et skins d'osu! lazer**
- Les joueurs lazer peuvent enfin rendre leurs replays : dans la configuration, **« Importer les maps et skins de lazer »** relit la base de lazer et reconstruit des dossiers Songs et Skins lisibles par danser.
- Aucune place en plus sur le disque : les fichiers sont des liens vers ceux de lazer (copie seulement si Dancing! est sur un autre disque). Les maps en cours de suppression sont ignorées.
- Relancer l'import n'ajoute que les nouvelles maps. lazer peut rester ouvert pendant l'import.
- Sans osu! stable, le dossier des replays exportés de lazer est aussi rempli automatiquement.

**3.13.0 : détection automatique des dossiers osu!**
- Nouveau bouton **Détection automatique** dans la configuration (premier lancement et icône dossier) : trouve osu! stable via Windows (installation, association des fichiers .osz) et sur tous les disques, y compris un dossier de maps déplacé (réglage BeatmapDirectory d'osu!).
- **osu! lazer** est détecté aussi (dossier de données, même déplacé) : ses replays exportés apparaissent dans la liste. lazer range ses maps et ses skins dans une base que danser ne peut pas lire : Dancing! reprend ceux d'osu! stable quand il est installé, et te le dit sinon.
- À l'ouverture de la configuration, Dancing! affiche ce qu'il a trouvé et remplit les dossiers manquants, sans toucher à ceux déjà choisis.

**3.12.0 : ton compte osu! et le partage de scores**
- **Se connecter avec osu!** (onglet Plus → Mon compte osu!) : connexion officielle, sans jamais donner ton mot de passe à Dancing!.
- **Mes scores** : tes derniers et meilleurs scores avec la map, les mods, la précision et les pp ; un clic récupère le replay quand osu! l'a gardé, et il est prêt à être rendu.
- **Partager** une vidéo : un lien dancing.click/s/… affiche la carte du score (map, joueur, rang, pp, précision, combo) et la vidéo YouTube. Le lien YouTube est repris tout seul quand tu as publié depuis Dancing!. Rien n'est stocké sur un serveur : tout est dans le lien.
- L'URL de rappel de l'application osu! devient http://127.0.0.1:24070/api/osu/callback (le classement continue de fonctionner).

**3.11.0 : trois nouveaux styles d'overlay**
- Trois nouveaux presets avec leur propre dessin (pas seulement d'autres couleurs), du bandeau au classement : **Diffusion** (habillage de retransmission, plaques en biais bleu nuit et or, scorebug au centre), **Épure** (minimal : aucun panneau, filets fins, grands chiffres) et **Capsule** (capsules de verre arrondies, vie en anneau autour du portrait).
- Choix du style de dessin et de sa couleur d'accent dans « Personnaliser », valable aussi pour l'overlay tournoi en jeu, qui reprend le preset choisi.

**3.10.2 : widgets générés par IA compatibles**
- Les données de Dancing! sont maintenant chargées avant les scripts d'un widget importé : les widgets générés par une IA, qui utilisent window.dancing dès leur chargement, s'affichent et s'animent correctement.

**3.10.1 : widgets par IA plus travaillés**
- Le prompt « Créer des widgets avec une IA » impose maintenant une vraie direction artistique : motifs signature, au moins trois couches visuelles, animations d'entrée, d'attente et de réaction au jeu, et une liste de choses à éviter pour ne plus obtenir de simples rectangles.
- 8 directions artistiques détaillées : osu!lazer Pulse, Cyber HUD, néo-brutaliste, Y2K chrome, manga, broadcast esport, verre aurore, arcade CRT.
- Les 20 widgets proposés ont des descriptions plus riches (touches qui s'enfoncent, jauge circulaire, bandeaux de paliers…).

**3.10.0 : skins pour mania, taiko et catch, démarrage plus rapide, widgets par IA**
- Les modes osu!mania, osu!taiko et osu!catch utilisent maintenant le skin osu! choisi dans l'onglet Skin, dans l'aperçu comme dans la vidéo : notes, notes longues, touches, jugements et hauteur de frappe (skin.ini) en mania ; cercles don / kat en taiko ; fruits, gouttes, bananes et attrapeur en catch. Un interrupteur permet de revenir au style Dancing!.
- Corrige les vidéos mania / taiko / catch sans musique quand le moteur des widgets tosu n'était pas installé : la musique est maintenant décodée par ffmpeg.
- Corrige le rendu mania / taiko / catch qui échouait (« source width is 0 ») quand la résolution n'était pas définie dans le profil danser.
- Démarrage plus rapide avec beaucoup de replays : la liste est mise en cache, seuls les nouveaux replays sont lus, et seulement leur en-tête.
- Importer un widget : nouveau panneau « Créer des widgets avec une IA » : choisis un thème (osu!lazer, osu!stable, verre, néon, minimal, tournoi, pastel) et jusqu'à 20 widgets, copie le prompt pour ChatGPT ou Claude, puis importe les fichiers obtenus.
- Les widgets importés reçoivent aussi les écarts de frappe (barres UR) et l'état des touches (key overlays).

**3.9.3 : export du studio et clips réparés**
- Corrige « no decoder found for: aac » à l'export du studio de montage et des clips : un ffmpeg qui ne sait pas lire le son AAC, le MP3, le Vorbis, le H.264 ou le H.265 n'est plus jamais utilisé. Dancing! prend à la place un ffmpeg complet (déjà installé sur le PC, ou téléchargé une seule fois).

**3.9.2 : rendu réparé avec les ffmpeg réduits**
- Corrige l'échec « Unrecognized option 'safe' » à la fin du rendu. Certaines installations de danser fournissent un ffmpeg très réduit, incapable de recoller les morceaux de la vidéo ou d'encoder le son AAC.
- Dancing! vérifie maintenant ce ffmpeg avant chaque rendu. S'il est incomplet, il utilise un ffmpeg complet déjà installé sur le PC, ou en télécharge un une seule fois (100 à 200 Mo, rangé dans le dossier de Dancing!). Ça vaut aussi pour les clips, les aperçus et le studio de montage.

**3.9.1 : correctif de rendu**
- Corrige l'échec du rendu « Requested output format 'mpegts' is not known » : avec certaines versions de danser, le ffmpeg fourni ne sait pas écrire les tranches au format .ts. Dancing! détecte maintenant ce que ce ffmpeg sait faire et choisit un autre format (MKV, NUT ou MP4) si besoin.

**3.9.0 : montage plus confortable**
- Glisser-déposer : dépose tes vidéos, images et musiques directement dans le studio, ou glisse une vidéo ou un texte de la bibliothèque à l'endroit voulu de la timeline.
- Clic droit sur un clip, une piste ou la règle : couper, dupliquer, copier-coller, étendre jusqu'à la fin, vitesse normale, supprimer.
- Marqueurs (touche M) sur la règle : clic pour y aller, aimantés lors des déplacements de clips.
- Fenêtre d'export : nom du fichier, résolution (Full HD ou HD), 60 ou 30 images par seconde, qualité rapide, standard ou haute.
- Indicateur d'enregistrement automatique dans la barre du studio, raccourcis J / K / L.

**3.8.1 : format vertical corrigé**
- En passant un montage en 9:16 (TikTok) ou en 1:1, la vidéo n'est plus rognée : elle est affichée en entier, sur un fond flou. Le réglage « Remplir (recadré) » reste disponible dans Cadrage pour chaque clip.
- Une vidéo ajoutée prend automatiquement le bon cadrage selon son format et celui du montage.

**3.8.0 : studio de montage plein écran**
- Le studio s'ouvre en plein écran : la fenêtre s'agrandit toute seule, avec ses boutons Réduire / Agrandir dans la barre du studio, et un vrai plein écran (F11).
- Timeline repensée : la molette zoome autour du pointeur, Maj+molette fait défiler, curseur de zoom, bouton « Ajuster à la fenêtre » (Maj+Z), règle graduée qui s'adapte au zoom.
- Vignettes de la vidéo dans les clips et forme d'onde des musiques, directement sur la timeline.
- Pistes : couper le son, masquer, verrouiller (l'export suit ces réglages).
- Nouveaux outils : supprimer à gauche / à droite du curseur (Q / W), dupliquer (Ctrl+D), copier-coller (Ctrl+C / Ctrl+V), magnétisme activable (N) qui aimante aussi les fins de clips et les musiques.
- Inspecteur en sections repliables : filtres de couleur (Noir et blanc, Vif, Doux, Contrasté, Sombre), luminosité, contraste, saturation ; vitesses rapides 0,5× à 2× ; rotation, opacité et position précises pour les textes et les images ; graisse et ombre des textes.
- Aperçu : repères (tiers et zone sûre, touche G), molette sur un texte ou une image sélectionné pour le redimensionner, centrage magnétique.
- Liste des raccourcis clavier (touche ?).

**3.7.4 : démarrage plus rapide**
- Dancing! s'ouvre beaucoup plus vite : l'écran de démarrage se connecte immédiatement, et les parties lourdes (moteur de dessin, composition vidéo, studio) ne sont chargées qu'au moment où tu t'en sers.
- Le message « Le serveur met du temps à démarrer… (Node.js est-il installé ?) » ne devrait plus apparaître : Node.js est fourni avec Dancing!, rien à installer.
- L'enregistrement des liens de presets dans Windows se fait après l'ouverture, sans ralentir le lancement.

**3.7.3 : interface plus sobre**
- Nouvelle police d'interface (Geist), plus lisible et plus neutre que l'ancienne, avec des textes moins gras.
- Thème Studio épuré : plus de halos lumineux, de reflets animés ni d'effets de rebond ; barre du haut en icônes neutres ; angles plus nets.
- Textes d'aide raccourcis dans tout le logiciel, en français comme en anglais.
- Barre de progression unie, champ de recherche accessible aux lecteurs d'écran, icône de l'appli.

**3.7.2 : Replay Analyzer et Relax**
- Les replays Relax ne sont plus comptés comme remplis d'erreurs : le jeu clique tout seul, l'analyse regarde donc où était ton curseur. Les miss restants sont expliqués (curseur hors du cercle, arrivé trop tard).
- Les replays Autopilot sont jugés sur tes appuis seulement.


**3.7.1 : rendu plus solide**
- Fini les rendus qui s'arrêtent avec « node s'est arrêté » : une partie du rendu qui plante est relancée toute seule, avec moins de calculs en parallèle.
- Le nombre de rendus en parallèle s'adapte à la mémoire libre du PC.
- En cas d'échec, le message dit pourquoi (mémoire, plantage) et quoi faire. Dancing! ne se ferme plus sur une erreur imprévue (détails dans data/crash.log).

**Mode VS**
- Nouveau bouton « VS » en haut de l'appli : mets plusieurs replays de la même map face à face (jusqu'à 10).
- Courbes de classement, de score, de précision et de combo au fil de la map, podium, et le film du VS : chaque dépassement, qui a mené le plus longtemps.
- « Rendre le VS » : une vidéo avec tous les curseurs sur la même map, chacun avec sa couleur, et le classement en direct (1v1, vitrine, élimination au combo cassé…).

**osu!taiko et osu!catch**
- Les replays taiko et catch apparaissent dans la bibliothèque (étiquettes TAIKO et CATCH), avec aperçu en direct et export vidéo.
- Taiko : tambour qui s'allume à chaque frappe, notes don et kat, grosses notes, roulements, swells, jugements GREAT / OK / MISS et barre d'erreur.
- Catch : fruits, gouttes, gouttelettes et bananes, plateau qui court, traînée rouge en hyperdash, fruits empilés sur le plateau.
- Maps natives ou converties depuis osu!standard. Intro, écran de résultats et widgets marchent aussi.

**Partage de presets**
- « Partager ce preset » (onglet Style) : un lien qui ouvre directement le preset dans Dancing!, ou un fichier .dancing à envoyer.
- Un double-clic sur un fichier .dancing (ou un glisser-déposer dans l'appli) l'importe, avec ses widgets perso. Ton pseudo, ton rang et ton avatar ne sont jamais partagés.

**Publication sur YouTube et TikTok**
- Bouton « Publier » sous chaque vidéo : titre, description et tags proposés à partir du replay.
- YouTube : envoi direct sur ta chaîne. TikTok : la vidéo arrive dans ta boîte de réception TikTok pour finir la publication.
- Chacun branche sa propre application développeur (gratuite), guide pas à pas dans la fenêtre.

**Studio de montage**
- Onglet Montage → « Ouvrir le studio » : un vrai montage multipiste, plusieurs replays bout à bout.
- Coupes, transitions (fondu, glisse, volet, cercle, zoom…), textes animés, images et logos, musique, vitesse, cadrage, zoom et Ken Burns.
- Export 16:9 (YouTube), 9:16 (TikTok) ou carré. Annuler / rétablir, raccourcis clavier, sauvegarde automatique.

**Interface en anglais**
- Plus → Apparence → Langue : français ou anglais. L'anglais est choisi tout seul si Windows n'est pas en français.
