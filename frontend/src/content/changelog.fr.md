# Nouveautés

## 1.0.47

### Modifications

- **Le mot magique n’efface plus jamais votre message.** Dit seul pendant que vous dictez ou que CortX transcrit, il garde tout et vous laisse 7 s pour continuer. Pour annuler, il faut le dire : « mot magique, annule », ou « annule » en dernier, après une pause. La bulle le rappelle.

### Corrections

- **Le dernier mot d’une réponse lue à voix haute n’est plus coupé** avec les voix naturelles.

## 1.0.46 — 2027-01-02

### Ajouts

- **Arrêter une lecture, toujours** : un bouton **Arrêter** dans la bulle, et **Arrêter la lecture** dans la barre de titre de CortX, quelle que soit la fenêtre qui lit.
- **Votre mot magique coupe la lecture** et vous écoute. Si vous ne dites rien, elle reprend où elle en était.
- **Recommencer un message** : pendant que vous dictez, dites le mot magique seul, entre deux silences. Pendant la mise au propre, il rattrape le message avant qu’il parte, pour le compléter.
- **Parler avec une touche** (Réglages › Orchestrateur › Commencer à parler) : Ctrl droit seul sous Windows, ou une combinaison. À maintenir, à presser, ou les deux.
- **Envoyer seulement quand vous le dites** : le message reste affiché jusqu’à votre accord.
- **La bulle s’affiche pendant toute la lecture**, toujours, seulement hors de CortX, ou jamais.

### Modifications

- **Les réglages de l’orchestrateur sont rangés** dans l’ordre d’une conversation : à qui vous parlez, commencer, la fin du message, les réponses à voix haute, la dictée, puis l’orchestrateur. Les réglages rares sont repliés. Ceux de Agents › Voix sont aussi découpés en parties.
- La réponse d’une session à qui vous parlez directement n’est plus lue par défaut. Si vous avez déjà modifié les réglages de l’orchestrateur, votre choix est gardé.
- Il n’y a plus de mot d’envoi par défaut : le silence suffit. « annule » marche aussi quand il est écrit « annulez » ou « annuler ».

### Corrections

- Ce que vous dites droit dans une session est balisé comme dicté.
- Le message précédent, en partant, ne remplace plus dans la bulle ce que vous êtes en train de dire.
- La bulle ne disparaît plus pendant une lecture quand la souris passe dessus.

## 1.0.45 — 2027-01-02

### Ajouts

- **Écouter une réponse** : un bouton sous chaque réponse d’un agent la lit à voix haute, et l’arrête. Il reste visible sous la dernière. La voix part presque aussitôt : le son s’entend pendant qu’il se crée.
- **Une voix pour le français, une pour l’anglais** (Réglages › Agents › Voix, et pour l’orchestrateur) : CortX reconnaît la langue de chaque réponse. Chaque langue a sa voix, son ton et son rythme.
- **Vingt-trois nouveaux choix de modèles de dictée** sur votre ordinateur : Cohere Transcribe (trois modèles), Whisper Large v3, Fluid Speech Pro, Confucius4-R2T2, Kroko, GigaAM, Parakeet Ultra, Qwen3-ASR, Granite… Ils sont rangés en légers, moyens et lourds.
- **Un « ? » à côté de chaque modèle**, de dictée ou de voix : à quoi il est bon, pourquoi il est recommandé, les chiffres de ses auteurs et ceux de nos tests, en français et en anglais.

### Modifications

- **Nouvelles voix naturelles**, les deux meilleures d’un comparatif de treize : **Libra**, la plus naturelle, avec 8 voix et 13 tons, et **Phonon**, légère et rapide, avec 24 voix. Elles remplacent Supertonic et Pocket TTS, dont les fichiers sont supprimés dès que vous en téléchargez une. Si vous aviez choisi une voix, choisissez-la de nouveau.
- Les voix utilisent votre carte graphique si vous en avez une, sinon votre processeur.
- Les modèles de dictée recommandés suivent nos tests : en direct Confucius4-R2T2, Fluid Speech Pro ou Kroko ; hors ligne Whisper Large v3 compact, Whisper Turbo compact, Cohere Transcribe 2.0 ou sa version Nano, ou Fluid Speech Pro.
- L’orchestrateur et les agents ont exactement les mêmes réglages de voix. **Vos mots** a sa place à lui, même sans la mise au propre.
- Avec un modèle **hors ligne**, l’orchestrateur montre vos mots dans sa bulle pendant que vous parlez, par la reconnaissance **Web**, comme pour les agents. Ce n’est qu’un aperçu : le texte envoyé est celui du modèle. Sous Windows, cet aperçu passe par le service en ligne de Microsoft ; **Désactivé** ou **Modèle temps réel** gardent tout sur votre ordinateur.

### Corrections

- **Vos mots** n’étaient donnés qu’à Claude : les modèles qui prennent une liste (Whisper, R2T2) les reçoivent maintenant, et écrivent mieux vos noms. Whisper garde aussi les points en fin de phrase.

## 1.0.44 — 2027-01-02

### Modifications

- À voix haute, CortX ne dit que le texte visible de la réponse, sans rien ajouter : plus de nom de session devant, plus de « Bloc de code. » ni de « Tableau. ». Le nom n’est dit que pour annoncer la fin d’une session jointe par un mot de code.
- Fermé, l’orchestrateur n’occupe plus de place dans la liste des sessions : une petite icône de la barre de titre du Terminal le rouvre.

### Corrections

- La bulle montre la réponse sans les signes de mise en forme (`**`), et défile quand elle est longue.
- Les parties d’une réponse qui ne s’affichent pas (commentaires, balises, définitions de liens) ne sont plus lues.
- La réponse d’une session à qui vous parlez n’est plus lue deux fois quand **Lire chaque réponse à la fin** est activé.

## 1.0.43 — 2027-01-01

### Ajouts

- **La réponse d’une session à qui vous parlez est lue en entier**, au lieu de « … a terminé ». Elle s’affiche dans la bulle pendant la lecture, et la croix l’arrête. Au choix dans Réglages › Orchestrateur › Droit dans une session : sa réponse, juste « terminé », ou rien.
- **Dictée et voix** de l’orchestrateur : les modes **Web** et **Intégrée**, comme dans Agents › Voix, et l’aperçu web du mode Locale hors ligne. Si l’un d’eux ne donne rien, votre modèle local prend le relais.

### Corrections

- L’orchestrateur reçoit la réponse entière d’une session, au lieu de ses 200 premiers caractères.
- Voix naturelles : les nombres, versions et noms de fichiers sont mieux lus (en français et en anglais), et Pocket TTS ne coupe plus la fin de certaines phrases.

## 1.0.42 — 2027-01-01

### Ajouts

- **Parler à une session sans l’orchestrateur** : clic droit sur un onglet, **Parler à cette session**. Dites votre mot magique, puis votre message : il part dans cette session pendant que vous faites autre chose. L’orchestrateur peut rester désactivé ; le micro n’est ouvert que tant qu’une session est choisie, et l’onglet montre un micro, à cliquer pour arrêter.
- **Voix naturelles** (Réglages › Agents › Voix, et pour l’orchestrateur) : trois modèles gratuits au choix, sur votre ordinateur, avec 28 voix. Ils remplacent la voix robotique du système pour lire les réponses.
- **Texte en direct** : avec un modèle en direct, vos mots s’affichent dans la bulle pendant que vous parlez.
- **Dictée et voix** de l’orchestrateur : ses propres réglages si vous voulez, séparés de ceux de vos terminaux (modèle, langue, mots à corriger, mise au propre avec Claude, voix qui répond).

### Modifications

- L’orchestrateur écoute avec la dictée de CortX par défaut. **Quick write** de Claude reste disponible, marqué expérimental : Claude Desktop ignore la touche simulée sur certains ordinateurs. Si vous l’utilisiez, choisissez-le de nouveau.
- L’orchestrateur a sa place en haut du Terminal, au-dessus des projets, d’où il s’ouvre et se ferme. Sa conversation reprend quand vous le rouvrez.
- Il ne voit plus les terminaux sans agent.

### Corrections

- La croix de la bulle la ferme, et la bulle disparaît seule quatre secondes après l’envoi (sous Windows, elle restait).
- Le retour d’une session ne s’affiche plus comme un message de vous dans la conversation de l’orchestrateur.
- Les derniers mots d’une dictée avec un modèle Nemotron ne se perdent plus quand il a pris du retard, dans la zone de saisie aussi.
- Vous êtes prévenu de la fin d’une session même si c’est votre premier message depuis le démarrage de CortX.

## 1.0.41 — 2027-01-01

### Ajouts

- **Orchestrateur** (alpha, désactivé par défaut ; Réglages › Orchestrateur) : un agent à qui vous parlez. Il trouve la bonne session grâce aux noms de vos projets, lui transmet votre demande et vous dit quand c’est fini. Tout se passe en arrière-plan, sans faire passer de fenêtre devant.
  - **Mot magique** : enregistrez le vôtre, puis dites-le suivi de votre demande. Il est reconnu sur votre ordinateur ; rien n’est transcrit avant lui. Un raccourci global fait la même chose.
  - **Dictée** avec **quick write** de Claude Desktop (Windows), dont la touche est maintenue pour vous pendant que vous parlez, ou avec le modèle local de CortX. Après une pause, vous pouvez continuer : la suite rejoint votre demande. Un mot dit en dernier envoie aussitôt, un autre annule. Si quick write ne renvoie rien, le modèle local prend le relais et la bulle le dit ; **Basculer sur le modèle local** permet de le désactiver.
  - **Réponses courtes**, lues à voix haute, ou celles d’un agent normal. Les consignes se modifient, et chaque projet peut avoir ses indications et sa session principale.
  - **Droit dans une session** : dites un mot de code en premier (« Pingouin, ajoute un saut »), ou gardez votre voix sur une session pendant un moment, sans l’orchestrateur. Aussi dans le menu d’un onglet : **Parler à cette session**.
  - C’est une session Claude Code comme les autres, dans son propre onglet. Il ne répond jamais à une demande d’autorisation à votre place.
- `cortx session` et `cortx orchestrator` : lister, lire, ouvrir les sessions de l’application et leur écrire depuis un terminal ou un script (avec l’orchestrateur activé).

### Corrections

- Vue agent sous Windows : un dossier ajouté avec `/add-dir` dont le chemin contient une espace est transmis correctement.

## 1.0.40 — 2026-12-31

### Ajouts

- **Écrire à un sous-agent** : la conversation d’un sous-agent, dans l’espace de travail, a son propre champ. Il lit votre message à sa prochaine étape, et un sous-agent qui a terminé se remet au travail. Si votre version de Claude Code le refuse, Claude peut le transmettre.
- **Nouvel agent** (le **+** de l’espace de travail, puis `A`) : lancez un agent à vous à côté de la conversation, de zéro ou à partir d’une copie de la conversation, et continuez avec Claude pendant ce temps. Parlez-lui dans son onglet, puis rapportez sa réponse à la conversation.

### Modifications

- La conversation d’un sous-agent s’ouvre à la fin et suit ce qui arrive, comme la principale.

### Corrections

- `Ctrl+Shift+K` ouvre le menu de l’espace de travail même quand celui-ci était masqué, et ce que vous y choisissez reçoit le clavier tout de suite.

## 1.0.39 — 2026-12-27

### Corrections

- **Curseurs, élastique** : c’est maintenant le pointeur lui-même qui se déforme. Il s’étire dans les gestes rapides et rebondit quand il s’arrête, au lieu de laisser une copie le suivre. Lent ou immobile, il reste le pointeur normal.
- **Curseurs, lapin et effets** : une fenêtre simplement agrandie, sur un écran sans barre des tâches ou qui la masque, n’est plus prise pour du plein écran.

## 1.0.38 — 2026-12-27

### Ajouts

- **Écran**, une nouvelle section dans la barre latérale : ce qui marche par-dessus l’écran, quelle que soit l’application. Les six outils d’écran y ont quitté Utilitaires, à côté des nouveaux **Curseurs**.
- **Curseurs** (Windows) : douze jeux de pointeurs animés — sobres (Zinc, Encre, Verre, Holo), à effets (Néon, Braise, Origami, Pixel) et drôles (Gelée, Patte, Canard, Lapin) — en couleur, clairs ou sombres.
  - Prenez un jeu entier, ou choisissez **un par un** : la flèche de l’un, l’« interdit » d’un autre, chacun à sa taille.
  - **Importez** des pointeurs téléchargés (`.cur`, `.ani`), par fichiers ou par dossier ; rien du pack n’est exécuté.
  - **Mes pointeurs d’avant** remet ceux que vous aviez, quand vous voulez.
- **Lapin et effets** (Windows) : un lapin en 3D, en six pelages, qui suit votre pointeur, saute quand vous cliquez, se laisse caresser et s’endort ; et un **ruban**, des **étincelles**, des **ondes** à vos clics et un pointeur **élastique**, autant que vous voulez en même temps. Un petit programme à part les dessine : il démarre avec Windows, continue quand CortX est fermé, laisse passer vos clics et s’efface en plein écran. Son icône près de l’horloge le met en pause.
- **Vue agent, messages entre sessions** : quand une autre session Claude Code écrit à celle-ci, une petite ligne au-dessus de la réponse montre qui a écrit et le début du message ; cliquez dessus pour le lire en entier. Ce que cette session envoie à une autre s’affiche de la même façon. Les deux sont aussi dans la conversation exportée, et dans les sessions que vous rouvrez.

## 1.0.37 — 2026-12-24

### Ajouts

- **Outils d’écran, en direct ou figés** : chaque outil peut maintenant travailler sur l’écran en direct, où vidéos et applications continuent, ou sur une image figée. Le stylo, la pipette et la règle sont en direct par défaut ; la capture, l’extraction de texte et le zoom figent l’écran. Changez-le sur la page de l’outil, ou appuyez sur `F` pendant qu’il est ouvert pour basculer cette fois-là.
- **Mode souris pour la règle et le zoom** (`M`) : vos clics vont aux applications derrière, et les mesures gardées, ou l’écran agrandi, restent.

### Corrections

- **Stylo d’écran sous Windows** : une vidéo dans Chrome, Edge ou une autre application basée sur eux ne devrait plus se figer pendant que vous dessinez par-dessus. Ces applications prenaient la fenêtre du stylo pour une fenêtre qui les cachait, et arrêtaient de s’afficher.
- **Flèches du stylo d’écran** : le trait ne dépasse plus de la pointe, et la tête est plus nette et s’adapte à la longueur des petites flèches.

## 1.0.36 — 2026-12-24

### Ajouts

- **Outils d’écran** (Utilitaires › Écran), par-dessus n’importe quelle application et avec un raccourci global modifiable, même quand CortX est en arrière-plan :
  - **Stylo d’écran** (`Ctrl+Alt+Maj+D`) : dessinez n’importe où sur l’écran — stylo, surligneur, laser qui s’efface, trait, flèche, rectangle, ellipse, texte, 8 couleurs et 4 épaisseurs, gomme, annuler, tableau blanc ou noir. En mode souris, vos clics atteignent les applications et le dessin reste ; le raccourci passe de l’un à l’autre. Copiez ou enregistrez l’écran avec le dessin.
  - **Pipette de couleur** (`Ctrl+Alt+Maj+C`) : une loupe, puis la couleur copiée en HEX, RGB, HSL, HSV ou OKLCH, avec vos couleurs récentes gardées. La pipette du convertisseur de couleurs l’ouvre.
  - **Règle d’écran** (`Ctrl+Alt+Maj+M`) : les pixels entre les bords autour du pointeur, ou la taille d’un cadre.
  - **Capture de zone** (`Ctrl+Alt+Maj+S`) : choisissez une zone, ajustez-la, puis copiez-la, enregistrez-la en PNG, ou les deux.
  - **Extraction de texte** (`Ctrl+Alt+Maj+T`) : choisissez une zone et son texte est lu et copié — dans une image, une vidéo, un PDF scanné ou une application qui ne permet pas de le sélectionner. L’outil utilise la reconnaissance de texte du système (OCR de Windows, Vision d’Apple ; Tesseract sous Linux), sur votre ordinateur.
  - **Zoom de présentation** (`Ctrl+Alt+Maj+Z`) : l’écran agrandi autour du pointeur, jusqu’à 12×, qui le suit ; un clic le fige pour dessiner dessus.
  - Ou cherchez-les dans la palette de commandes, même ouverte depuis une autre application avec `Ctrl+Maj+Espace` : CortX s’efface et l’outil s’ouvre par-dessus cette application.
  - Sur macOS, les outils s’affichent aussi par-dessus une application en plein écran, et l’application où vous étiez reprend la main quand vous en fermez un.
- **Nouveaux utilitaires** : **Hash et somme de contrôle** (MD5, SHA, CRC32 d’un texte ou de fichiers, vérifiés contre une valeur attendue), **Encoder / décoder** (Base64, URL, entités HTML, hex, séquences Unicode, et un décodeur de JWT), **Formateur JSON** (formater, minifier, trier les clés, position exacte des erreurs, vue en arbre), **Convertisseur d’horodatage** (tous les formats courants, temps relatif, autres fuseaux) et **Renommage en lot** (rechercher et remplacer, casse, numérotation, aperçu de chaque nom, conflits bloqués, annulation).
- **Vidéo** est refaite : GIF, Découpe, Audio, Compression et Conversion, avec un aperçu, la progression et Arrêter. Plus besoin d’installer ffmpeg : CortX télécharge sa propre copie en un clic si vous n’en avez pas.
- **Archives** n’a plus besoin de rien installer : ZIP, 7z et TAR (gz, xz, zst), avec un mot de passe AES-256 pour le ZIP et le 7z, l’aperçu du contenu d’une archive avant de l’extraire, la progression et Annuler.
- **Compression de PDF** n’a plus besoin de rien installer (ni Ghostscript ni qpdf) : Sans perte, Équilibrée ou Forte, plusieurs PDF d’un coup, avec le gain par fichier. Le texte, les formulaires et les liens sont gardés, et les schémas restent nets.

### Modifications

- **Les utilitaires** sont plus clairs : la page d’accueil les regroupe par catégorie, et chaque utilitaire de fichiers montre les fichiers et son bouton principal dans la grande zone de droite, les options courantes à gauche et les plus rares sous **Avancé**.

### Corrections

- **Coller dans la vue agent** va dans le composeur, comme la frappe le faisait déjà : après un clic dans la conversation, `Ctrl+V` (`Cmd+V` sur Mac) colle le texte ou les images au curseur du composeur.

## 1.0.35 — 2026-12-21

### Ajouts

- **Empêcher la mise en veille pendant qu’un agent travaille** (Paramètres > Agents > Pendant qu’un agent travaille, désactivé par défaut) : l’ordinateur ne se met pas en veille tant que Claude travaille — son tour, ou des sous-agents encore en cours après lui — comme pendant une vidéo. Au choix, l’ordinateur seul (l’écran peut s’éteindre) ou l’écran aussi. Rien n’est retenu pendant que Claude vous attend, ni pour une commande laissée tourner en arrière-plan.

## 1.0.34 — 2026-12-21

### Ajouts

- **Répondre à un passage de la conversation** : sélectionnez des mots — dans une réponse de Claude ou dans un de vos propres messages — et cliquez sur **Répondre** au-dessus. Le passage arrive en entier dans la zone de saisie, en citation (`> …`, teintée et marquée) à l’endroit de votre curseur, pour voir exactement à quoi vous répondez ; citez plusieurs passages pour répondre à chacun à son tour. Votre message affiche ensuite la citation à part, au-dessus de vos mots. Un tableau, un bloc de code ou du code en ligne est cité en Markdown, pas en texte brut : une ligne ou quelques cellules viennent avec la ligne d’en-tête du tableau, un bloc de code garde ses délimiteurs et son langage, et votre message les affiche comme dans la réponse. Sélectionner copie toujours, comme avant.
- **Répondre à une image** : une image de la conversation — envoyée par vous, lue ou créée par Claude — a un bouton **Répondre** sur sa vignette et dans la visionneuse. Elle est jointe à votre message et citée à l’endroit de votre curseur (`> [Image #N]`), pour que Claude sache de quelle image vous parlez.
- **Icônes des projets dans la barre latérale du Terminal** : l’icône d’un projet est maintenant en tête de sa section de sessions (sa pastille quand il n’en a pas), et la barre latérale repliée l’affiche au-dessus des sessions du projet.

## 1.0.33 — 2026-12-20

### Corrections

- **↑ rappelle un prompt avec ses images** : parcourir les prompts déjà envoyés avec ↑ / ↓ (dans le compositeur de la vue agent et la bulle de prompt du terminal) ramène maintenant leurs images collées, à leur place, et leurs fichiers joints — pas seulement le texte.

## 1.0.32 — 2026-12-20

### Corrections

- **Afficher dans Fichiers fonctionne pendant que Claude travaille** : l’onglet Fichiers ne lisait le dossier de la session qu’à la fin d’un tour, si bien qu’un dossier affiché depuis la conversation pendant un tour restait sur « Lecture du dossier… ». Il le lit maintenant dès son ouverture, et le dossier s’ouvre dans l’arborescence.
- **`cortx service start` lance le service dans CortX** : l’app ouverte (un agent qui démarre un service, par exemple), le service tourne maintenant dans CortX, dans son terminal, comme avec son bouton **Démarrer** — affiché comme lancé, avec ses logs, arrêtable depuis l’app — au lieu de partir dans une fenêtre à part. `cortx service stop` l’arrête aussi par l’app.
- **Windows : plus de fenêtres de console depuis le CLI** : un service ou un script lancé en arrière-plan par le CLI (`cortx service start` CortX fermé, `cortx run -d`) n’ouvre plus de fenêtre PowerShell ou de console pour chaque programme qu’il démarre.

## 1.0.31 — 2026-12-20

### Ajouts

- **Des icônes pour les projets, scripts, outils et apps** : à côté du nom dans chaque formulaire, choisissez une image (un fichier, ou collez-la avec Ctrl+V, ou déposez-la sur l’icône), un emoji, ou un logo trouvé dans le dossier du projet. L’icône apparaît sur les cartes, les listes, les fiches, la palette de commandes, et les pastilles de projet et d’onglet du terminal.

### Corrections

- **L’avis d’une tâche en arrière-plan n’arrive plus dans votre file** : quand un agent ou une commande que Claude a lancé en arrière-plan se termine, le `<task-notification>` de Claude Code ne s’affiche plus comme un message à vous en attente d’envoi, ni dans la conversation.
- **Windows : Ouvrir sur un dossier finissant par `/` ouvrait Documents** : un chemin de dossier cliqué avec une barre finale, dans un chemin qui contient un espace, ouvre maintenant ce dossier dans l’Explorateur plutôt que le dossier Documents.

## 1.0.30 — 2026-12-18

### Ajouts

- **Les vrais logos des agents** : celui de Claude (et celui de Codex pour une session Codex) à la place de l’étoile scintillante — dans le rail des sessions, les onglets, l’en-tête d’un panneau d’agent, la puce du modèle du compositeur et une conversation vide.
- **L’Aperçu de l’espace de travail a une largeur et un zoom** : **Ajuster au panneau**, **Bureau** (1280 px, réduit au panneau), **Tablette** ou **Téléphone**, et **−** / **+** pour zoomer ou dézoomer la page.
- **L’onglet Fichiers lit le code comme un éditeur** : numéros de ligne, couleurs du langage (`.mjs`, `.cjs` et d’autres compris), **Retour à la ligne**, tout le panneau plutôt qu’un petit bloc ; le Markdown **Rendu** ou en **Source** ; une barre pour copier le contenu ou le chemin, afficher le fichier dans son dossier ou l’ouvrir dans l’éditeur.

### Corrections

- **Un message envoyé par Remote Control (depuis le téléphone ou claude.ai) ne s'affichait pas dans la vue agent** : seule la réponse de Claude apparaissait. Il s'affiche maintenant comme ton message, avec ses images (ou le nom des fichiers joints), et attend dans la file comme les tiens s'il arrive pendant que Claude travaille.
- **`Ctrl` + flèche (`⌥` + flèche sur Mac) bloquait sur une image collée** dans la zone de saisie de la vue agent et l'invite `Ctrl+G` : le saut de mot qui tombait dans le marqueur d'une image était renvoyé à son point de départ. Il passe maintenant l'image, comme une simple flèche.
- **Le survol d'un chemin ou d'un lien s'attardait** après que le pointeur l'avait quitté, et plus longtemps encore tant que le pointeur bougeait : le soulignement et la puce de fichier allumée partent dès que le pointeur quitte le lien, et le panneau du lien n'attend qu'un instant, une seule fois — plus tant que le pointeur bouge.
- **Coller plusieurs lignes dans l'éditeur de saisie universel n'en gardait que la première** quand **Rendre au shell les touches inconnues** était désactivé : les lignes vont maintenant au shell (par le collage de PSReadLine dans PowerShell), comme avec l'option activée. Un collage alors que la grille du terminal a encore le focus arrive aussi dans l'éditeur.
- **L’Aperçu de l’espace de travail débordait du panneau** quand la vue agent était zoomée : la page était mise en page plus étroite que le panneau, au zoom de la vue. Elle s’affiche désormais à 100 % et tient dans le panneau.
- **Une page web cliquée dans le terminal ou une vue agent (`.html`, `.svg`) s’ouvrait dans l’éditeur** quand les fichiers `.html` sont réglés pour s’ouvrir dans celui-ci : elle s’ouvre désormais toujours dans le navigateur par défaut. **Code**, dans son panneau de lien, ouvre toujours sa source.

## 1.0.29 — 2026-12-16

### Ajouts

- **Un fichier nommé seul dans une réponse est aussi un lien** (`service.yaml`, `deploy/COMMANDES.md` depuis un sous-dossier) : il est cherché parmi les fichiers que la conversation a lus ou écrits, puis parmi ceux du projet tels que git les liste — et retenu seulement si un seul fichier correspond. Deux fichiers de ce nom, ou aucun dans l’un ou l’autre, et il reste du texte plutôt que d’ouvrir le mauvais. Rien ne fouille le disque.
- **Les pastilles de fichier s’éclairent** sous le pointeur quand ce sont des liens.

### Corrections

- **Tout sélectionner dans l’éditeur de saisie universel prenait tout le bloc, invite comprise** : `Cmd+A` sur Mac, `Ctrl+A` sur Windows sélectionne désormais seulement la commande tapée, et `Suppr`, la frappe ou un collage la remplacent. Sous Linux, `Ctrl+A` reste le début de ligne, comme dans le shell.
- **Des conversations que le `/resume` de Claude Code liste manquaient à celui de la vue agent**, surtout les anciennes : une conversation reprise par une ancienne version de Claude Code était rangée comme une nouvelle, commençant par l’historique recopié — CortX la prenait pour celle d’où elle venait, et pour son dossier. Une conversation est désormais celle que son fichier nomme, dans le dossier où il est rangé, comme dans Claude Code (toutes les listes d’agents, pas seulement `/resume`).
- **Un léger temps de latence en passant d’un pane à l’autre**, surtout entre vues agent : la vue agent, la fenêtre et le rail des sessions sautent désormais le travail qu’un changement de focus ne demande pas (l’éditeur de thème, la palette et les menus d’onglet ne se redessinent plus fermés), et la pastille qui pulse d’un agent au travail ne repeint plus la fenêtre à chaque image.
- **Le panneau de lien d’une pastille de fichier commençait après son logo** : il s’aligne désormais sur la pastille.
- **Les pastilles de fichier paraissaient plus grosses que le code autour** : une pastille n’est plus plus haute qu’un code en ligne ordinaire, et un lien vers un fichier s’écrit à la taille du code (dans sa police quand il montre un nom ou un chemin).
- **La matière du panneau latéral ne s’appliquait ni à la carte Activité ni à l’Espace par-dessus la conversation** : **Réglages > Agents > Surfaces de la vue agent > Panneaux latéraux** (anciennement *Panneau latéral*) habille désormais Activité et l’espace de travail où qu’ils soient, ceux qui flottent à travers un flou marqué pour que le texte dessous ne se lise jamais au travers.

## 1.0.28 — 2026-12-16

### Ajouts

- **Logos de fichiers dans la vue agent** : un fichier qu’une réponse nomme ou lie (`src/main.py`, `package.json`, `Cargo.toml`…) s’affiche en pastille de fichier : son petit logo — Python, JSON, Rust, React, Go et quelque 150 autres, comme dans les éditeurs (d’après le Material Icon Theme) — centré devant son nom. Le survol et le clic font la même chose qu’avant. Les fichiers de l’onglet **Fichiers** de l’espace de travail ont aussi leur logo. Activé par défaut ; **Réglages > Agents > Vue agent > Logos de fichiers dans les réponses** les désactive.
- **Les pages web s’ouvrent comme des pages** : un chemin vers un fichier `.html`, `.htm` ou `.svg` (dans le terminal ou la vue agent) s’ouvre dans votre navigateur au lieu de l’éditeur, et son panneau de lien propose **Code** pour sa source. À une ligne (`index.html:12`), il s’ouvre toujours dans l’éditeur.
- **Activité et espace de travail : deux panneaux à côté de la conversation de la vue agent**, comme dans l’app Claude desktop. **Activité** garde les informations de la session — étroit, à consulter d’un coup d’œil (une carte par-dessus la vue dans un panneau étroit ou quand l’espace de travail est ouvert). L’**espace de travail**, large, est l’endroit où l’on travaille à côté de la conversation : son **+** (ou `Ctrl+Shift+K`, puis une lettre) ouvre **Modifications**, le nouvel onglet **Fichiers** (l’arborescence du projet telle que git la voit, un filtre, le fichier lu à côté, **@** pour mentionner un fichier dans votre message, **Afficher dans Fichiers** sur n’importe quel chemin de la conversation), **Discussion annexe**, **Tâches en arrière-plan**, **Plan** et **Aperçu**, chacun dans un onglet ; la conversation d’un **sous-agent** s’y ouvre dans son propre onglet au lieu d’un volet, si bien que plusieurs restent ouvertes. Redimensionnez-le par son bord gauche, laissez-le occuper toute la vue, masquez-le en gardant ses onglets.
- **Toutes les commandes de Claude Code dans la vue agent.** Piloté par un programme, Claude Code répond à certaines de ses commandes « isn't available in this environment » — dont `/login`. La vue les fait désormais elle-même : `/login`, `/logout` et `/status` ouvrent un panneau **Compte** (avec quoi Claude Code est connecté ; se connecter — compte Claude, Console ou SSO — via la connexion de Claude Code dans le terminal du panneau, la conversation s’y rouvrant ; se déconnecter ; redémarrer l’agent), `/help` liste toutes les commandes, `/rewind` revient avant l’un de vos messages, et `/export`, `/copy`, `/plan`, `/add-dir`, `/tasks`, `/exit`, `/release-notes` et `/feedback` sont faits par la vue. Les écrans que seul le terminal de Claude Code possède (`/theme`, `/vim`, `/terminal-setup`, `/ide`, `/doctor`…) font passer le panneau au terminal de Claude Code sur la même conversation et y tapent la commande. Tout ce que Claude Code refuse encore reçoit sous sa réponse un bouton qui fait de même. La liste `/` marque chacune : panneau, CortX ou terminal.

### Corrections

- **Un lien vers un fichier dans une réponse de Claude affichait `[blocked]`** (`[le README](README.md)`, liens `file://`) : le rendu markdown ne laissait passer que les liens qu’il pouvait situer sur un site web. Les liens vers des fichiers s’affichent désormais et ouvrent le fichier, comme l’indique le panneau de lien.
- **La carte de Claude in Chrome affichait `newtab` comme site** : l’onglet vide de Chrome, ou une page que le navigateur avait déjà quittée. Elle n’affiche plus que des pages web, et celle où se trouve vraiment l’onglet après chaque action (un lien cliqué l’emmène ailleurs).

## 1.0.27 — 2026-12-13

### Corrections

- **Claude in Chrome dans la vue agent n’était jamais connecté au démarrage** : il fallait faire `/chrome` › Reconnecter à chaque fois. Piloté par un programme, Claude Code ne rejoint pas l’extension de lui-même — seulement dans son propre terminal. La vue agent le démarre désormais avec `CLAUDE_CODE_ENABLE_CFC=1` (ce que Claude Code demande pour se connecter au démarrage) et reconnecte l’extension une fois l’agent démarré.
- **En dictant un long message, le composeur ressautait à ses premières lignes et ne revenait plus jamais au curseur** : le texte affiché est souvent dessiné sous le champ (passage dicté marqué, aperçu grisé, passage en cours de nettoyage), et ce calque ne suivait le défilement que quand le champ défilait — redessiné, il montrait les premières lignes, et y restait tant que le champ, déjà en bas, ne bougeait pas. Il montre désormais toujours la place du champ. Sur macOS, le champ lui-même revenait aussi en haut à chaque fois qu’il recalculait sa hauteur ; il garde sa place. Remonter pour relire pendant la dictée arrête le suivi des mots, et redescendre jusqu’en bas le reprend.

## 1.0.26 — 2026-12-11

### Corrections

- **Claude in Chrome dans la vue agent** : il ne s’y chargeait jamais, alors qu’il marchait dans le terminal — Claude Code ne l’active par défaut (`/chrome` › Enabled by default) que dans son terminal, pas quand CortX le pilote. La vue agent le démarre désormais avec ce même choix, et **`/chrome`** y est aussi : activé ou non pour cette conversation (l’agent redémarre sur la même conversation), état de la connexion de l’extension, Reconnecter.

## 1.0.25 — 2026-12-10

### Corrections

- **macOS : la vue agent remontait parfois toute seule pendant la frappe**, alors qu’elle était tout en bas : pour s’ajuster à son texte, la zone de saisie est mesurée en la repliant un instant, ce qui donnait plus de place à la conversation pendant cet instant — et WebKit déplaçait son défilement en conséquence, qui restait décalé quand la zone de saisie reprenait sa hauteur (avec une zone de saisie de plusieurs lignes). La position de la conversation est désormais gardée pendant la mesure.
- **macOS : la zone de saisie clignotait entre flou et sans flou, et certains blocs de code n’avaient pas de flou** (les longs) : WebKit perd le flou d’une surface quand quelque chose défile à l’intérieur — le texte de la zone de saisie, un bloc de code de plus de 400 px, les questions d’une carte, un tableau large. Sur macOS (et Linux), le flou de ces surfaces est désormais un calque à part, derrière elles, sans rien qui défile dedans. Les couches forcées de la 1.0.23, qui n’aidaient pas, sont retirées.
- **macOS : un fond d’écran vidéo s’arrêtait quelques secondes ou minutes**, puis reprenait : la vue web le mettait parfois en pause, ou attendait une partie du fichier. Une vidéo qui devrait jouer et ne joue pas est désormais relancée, et une vidéo bloquée sur la même image pendant 3 secondes redemande le fichier à partir de là.
- **Coller plusieurs lignes dans un terminal** : à une invite PowerShell sous Windows, la première ligne s’exécutait aussitôt (chaque saut de ligne d’un collage y est une touche Entrée). CortX confie désormais le collage à celui de PSReadLine (Ctrl+V), qui garde toutes les lignes dans l’invite, à lancer ensemble avec Entrée. Avec l’éditeur de saisie activé (Réglages › Terminal › Saisie et complétion), un collage de plusieurs lignes ne gardait que la première ; il part désormais au shell comme un terminal l’envoie (encadré pour bash, zsh et fish, dont l’invite prend alors les lignes sans les exécuter).

## 1.0.24 — 2026-12-09

### Corrections

- **Un fond d’écran vidéo laissait voir sa propre image** : l’image (la miniature ou l’affiche) restait sous la vidéo, et à l’opacité du fond d’écran les deux se voyaient en même temps. L’image ne s’affiche désormais que jusqu’à ce que la vidéo joue (ou si elle ne peut pas), puis la vidéo seule fait le fond d’écran.
- **macOS : une surface floutée ou givrée de la vue agent perdait son flou quand la conversation défilait** (un bloc de code ne le gardait que défilé de l’intérieur) : les surfaces qui défilent avec la conversation reprennent désormais leur arrière-plan à chaque image d’un défilement, et n’ont plus de couche à elles ; la barre de titre, le rail, les onglets et la zone de saisie gardent la leur.
- **La matière Code ne s’appliquait qu’au code en ligne** : le code d’un bloc gardait son propre fond, opaque dans une fenêtre Unie et dans le dock de la fenêtre principale, par-dessus la matière. Le code est désormais transparent quand une matière Code est réglée.
- **Le nom d’un réglage était écrasé à un mot par ligne** à côté d’un contrôle large (l’aspect de la vue agent et ses boutons, par exemple) : le contrôle passe désormais sous le nom quand ils ne tiennent pas côte à côte.
- **En bas de la vue agent, le défilement dépassait la fin puis remontait d’un coup**, et un défilement vers le haut depuis le bas commençait par un à-coup : le bouton ↓ prenait de la place dans la conversation (40 pixels disparus en se cachant en bas) et son apparition redessinait toute la conversation. Il est désormais hors du flux de la conversation, et ne redessine que lui-même.

## 1.0.23 — 2026-12-09

### Corrections

- **macOS : les surfaces floutées et givrées perdaient parfois leur flou** pendant le défilement ou la frappe (barre de titre et rail de la fenêtre, onglets, cartes, code, zone de saisie de la vue agent…) : WebKit laisse tomber le flou d’une surface quand il la redessine sans couche à elle. Chaque surface floutée a désormais la sienne (macOS et Linux ; Windows n’est pas concerné).
- Tableaux de la vue agent : la ligne d’en-tête touche désormais le haut du cadre du tableau (un petit espace restait au-dessus, et sous la dernière ligne).
- **Le défilement de la vue agent bougeait parfois tout seul pendant que vous tapiez**, vers le bas : un panneau réaffiché gardait « l’endroit où vous lisiez » sans fin, et une ligne prise par la zone de saisie ramenait la vue à cet ancien endroit. Cet endroit n’est plus rendu que le temps que le panneau se mette en place, un instant après son affichage.
- **La vue agent vous ramenait parfois en bas pendant que Claude écrivait** : un petit défilement vers le haut (un pavé tactile, une molette douce) comptait encore comme « en bas » sur les 80 premiers pixels, et les mots suivants faisaient redescendre la vue, encore et encore. Désormais, tout défilement vers le haut de votre part (molette, pavé tactile, touches, barre de défilement, tactile) lâche le bas aussitôt, et la vue ne suit à nouveau la réponse qu’une fois revenue tout en bas (ou avec le bouton ↓).
- **Une longue carte au-dessus de la zone de saisie de la vue agent** (plusieurs questions de Claude, un long plan, une grosse commande) dépassait de la vue sans pouvoir défiler, ses boutons hors d’atteinte. Une carte prend désormais au plus la moitié de la vue environ : ce qu’elle demande défile à l’intérieur, ses boutons restent visibles en dessous, et la conversation au-dessus reste lisible. **Réduire**, dans son coin, la replie sur sa ligne de titre pour lire ce que Claude a écrit avant de répondre ; **Afficher** la rouvre. Les panneaux /skills, /plugins… se dimensionnent aussi d’après la vue, et non plus la fenêtre.
- **Après une mise à jour sous Windows, les terminaux s’ouvraient dans Windows PowerShell 5.1 au lieu de PowerShell 7** — un autre shell avec un autre profil : pas de prompt oh-my-posh, aucune de vos fonctions ni de vos alias. Relancé par l’outil de mise à jour, CortX pouvait garder `system32` dans son PATH mais perdre le dossier de PowerShell 7, et sa réparation ne cherchait que `system32`. Il ajoute désormais chaque dossier de votre PATH qui lui manque, et cherche PowerShell 7 là où il s’installe (Program Files, le registre, le Microsoft Store) quand le PATH ne l’a pas.

## 1.0.22 — 2026-12-08

### Nouveautés

- **Fonds d’écran vidéo.** Un thème peut jouer une vidéo par-dessus son image : un fichier (MP4, WebM — gardé relatif au dossier des thèmes ou de données quand il s’y trouve), ou un **lien YouTube**, que CortX télécharge avec **yt-dlp** (récupéré une fois ; une seule vidéo gardée à la fois, la suivante la remplace ; un badge montre le téléchargement), sa miniature servant d’image et d’aperçu. À régler dans le studio de thèmes sous Fond d’écran › Vidéo, ou dans le fichier du thème (`cortx.video`). L’opacité, le flou, l’ajustement, l’atténuation et la zone s’appliquent comme à une image. Sans le son par défaut : **Son de la vidéo**, avec un volume, dans Réglages › Terminal › Thème et fenêtre › Fond d’écran. En pause quand la fenêtre est cachée.
- **CortX en français.** Réglages › Général › **Langue** : Système (le français quand votre système est en français, l’anglais sinon), English ou Français. Tout le texte fixe de l’application suit aussitôt, dans chaque fenêtre — réglages, fenêtre principale, fenêtre Terminal, vue agent, outils et utilitaires, notifications —, et le Guide comme les Nouveautés sont aussi en français. Ce qui est dynamique (noms, sorties, conversations), ce qui est envoyé à Claude et ce qui est écrit dans des fichiers restent tels quels ; la CLI et la TUI restent en anglais. La recherche des réglages et la palette de commandes trouvent dans les deux langues.
- **Plugins : un onglet Marketplaces**, comme le /plugin du terminal : les marketplaces d’où vous installez, avec leur source ; **ajouter** une marketplace (un dépôt GitHub `owner/repo`, une URL ou un dossier), **mettre à jour** une ou toutes, **retirer**. **Découvrir** affiche les 100 premiers des milliers de plugins du catalogue ; la recherche trouve les autres.
- **La discussion annexe est désormais un onglet de la zone latérale**, à côté de la conversation, avec la conversation et la zone de saisie de la vue agent : fini le volet par-dessus la vue (dont le fond laissait voir la conversation au travers, et son bouton **Nouvelle** sous la croix de fermeture). Son onglet reste une fois ouvert ; `/btw <question>` l’ouvre avec la question.
- **Les blocs de code de la vue agent renvoient leurs longues lignes à la ligne** au lieu de défiler sur le côté, la suite d’une ligne sous son code (et non sous son numéro). Réglages › Agents › Vue agent › **Renvoyer à la ligne dans les blocs de code**, activé par défaut.
- **Un thème peut désormais porter tous les réglages d’aspect de sa page.** En plus de la fenêtre, des onglets, de la vue agent et de l’opacité, du flou et de l’ajustement du fond d’écran, il peut suggérer **l’atténuation, la taille de l’image et la zone du fond d’écran**, le **curseur** (forme, clignotement, dans un panneau sans le focus), la **couleur de sélection** et la **marge intérieure des terminaux**. Un nouvel **Aspect du curseur et de la sélection** (Réglages › Terminal › Thème et fenêtre) applique ceux du thème ou les vôtres, comme les autres aspects — une couleur de sélection que vous aviez déjà choisie reste la vôtre ; l’atténuation, la taille et la zone suivent désormais **Aspect du fond d’écran**. Chacun se règle dans le studio de thèmes, ou depuis les réglages avec **Modifier les suggestions** — dont la confirmation ne liste que ce qui sera écrit. La taille de l’interface reste à vous seul.

### Corrections

- La fenêtre Terminal se déplace aussi par la partie vide de sa barre de titre à droite (seule la partie gauche la déplaçait), et par l’espace autour des espaces de travail au milieu.
- **Dictée, envoi avant que le texte soit final** : Envoyer (le bouton comme Entrée) attend désormais toujours la mise au propre de Claude, même cliqué à l’instant où le micro s’arrête ; la ligne d’état propose **Envoyer tel quel** pour l’envoyer sans attendre. À sa hauteur maximale, la zone de saisie suit plus sûrement les mots dictés (une fois de plus après que le champ a grandi), sauf si vous la faites défiler vous-même.
- **Après une mise à jour, les terminaux ne trouvaient plus aucune commande** tant que CortX n’avait pas été relancé à la main. Relancé par son outil de mise à jour, CortX pouvait manquer de variables qu’un démarrage normal fournit : sous Windows, le PATH des terminaux, reconstruit depuis le registre, gardait `%SystemRoot%\system32` et consorts non développés. CortX complète désormais ce qui manque au démarrage, depuis le registre (Windows) ou la base des utilisateurs (macOS, Linux), et note ce qu’il a dû compléter dans `runtime/start-environment.txt`, dans son dossier de données.
- **Les terminaux restaurés au démarrage pouvaient ignorer votre profil** (zsh, bash, fish, nu) : ils écrivaient tous le même fichier de démarrage en même temps, et un shell pouvait le lire juste après qu’un autre l’avait vidé. Le fichier est désormais écrit en entier ou pas du tout, et seulement s’il a changé.
- **Les commandes / et les mentions @ de la zone de saisie de la vue agent ne sélectionnaient pas toujours la première ligne** : en tapant vite, Entrée prenait la ligne choisie auparavant ; une liste affichée sous un pointeur immobile prenait la ligne sous lui. Une nouvelle liste commence désormais aussitôt à sa première ligne, et seul un pointeur qui bouge choisit une ligne.
- Le champ de recherche des panneaux de liste de la vue agent reste désormais tout en haut : la liste ne défile plus dans un espace au-dessus de lui.
- **La vue agent laissait parfois son bas hors de vue quand la zone de saisie prenait une ligne**, et une vue juste au-dessus du bas était tirée vers le bas. Désormais, une conversation tout en bas y reste quand la zone de saisie grandit ou rétrécit, et une conversation remontée, même un peu, reste où elle est.

## 1.0.21 — 2026-12-08

### Améliorations

- **Les sous-agents dans la vue agent.** La conversation d’un sous-agent montre désormais **les messages que l’agent principal lui a envoyés pendant son travail** (ils manquaient), et se présente comme une conversation : sa **tâche** et les **messages** de l’agent principal en cartes, ce qu’il a fait, puis son **rapport** dans une carte à part. Dans la conversation principale, un **message à un sous-agent** indique à qui il s’adresse et montre ce qui a été dit, et le **rapport d’un sous-agent** arrive en carte (« Rapport d’un sous-agent », repliée si elle est longue, avec un lien vers sa conversation) — et non plus comme un de vos messages. Le volet du sous-agent ne bloque plus la conversation derrière lui : elle défile, et un clic dessus ne ferme pas le volet.
- Les messages tapés pendant que l’agent travaillait restent dans la conversation quand on la rouvre.
- **Les panneaux /skills, /plugins, /mcp et /agents de la vue agent, refaits comme les menus du terminal** : un champ de recherche en tête, des filtres par état et par portée (utilisateur, projet, local, plugin, claude.ai, géré, intégré), une ligne compacte par élément avec son interrupteur, ses détails à un clic. Les **skills** viennent du propre menu /skills de Claude Code : leur provenance, leur coût en tokens et leur état — activé, désactivé, nom seul, seulement quand vous le tapez — modifiable comme dans le terminal. **Plugins** les liste enfin (il affichait « No plugin loaded ») : les plugins installés par portée, activés ou non, mise à jour, désinstallation, et un onglet **Découvrir** pour installer ce que proposent vos marketplaces, pour vous ou pour le projet. Les **connecteurs** par portée, avec ce qui demande votre attention. /permissions et /hooks ont aussi une recherche.
- **Claude in Chrome dans la vue agent**, comme l’affiche l’app de bureau Claude : le travail du navigateur pour une réponse regroupé sous une seule ligne — « Claude in Chrome utilisé · 23 actions · 2 min 42 s » — avec une carte en dessous : le site, « Chrome sur votre ordinateur », la dernière capture d’écran et les autres à côté. Une fois ouverte, chaque appel est une ligne en toutes lettres (« A ouvert mail.google.com », « A cherché “Create filter button” », les quelques mots de l’agent lui-même pour un clic), un lot devient « Lot · 3 actions » avec ce qu’il a fait, la capture de chaque ligne au bout, et les mots que l’agent a écrits entre elles. Pendant qu’il travaille, la ligne dit ce qu’il fait.
- Terminaux : quand vous avez remonté le défilement (Claude Code dans sa propre interface, une longue sortie), une **flèche ↓** en bas du panneau vous ramène à la dernière sortie, comme dans la vue agent.
- Une ligne d’étapes repliée (« 3 fichiers lus, 2 commandes lancées ») affiche au bout, en petites vignettes, les images que ses outils ont lues, comme l’app de bureau Claude ; un clic les ouvre.

### Corrections

- Dictée : **Entrée pendant que le micro écoute** envoyait le texte tel quel — pas mis au propre par Claude, ses passages dictés non balisés, le micro laissé allumé. Désormais le micro s’arrête et le prompt part une fois le texte final (mis au propre si l’option est activée, les passages dictés balisés) ; la ligne d’état l’indique entre-temps.
- Dictée : à sa hauteur maximale, la zone de saisie ne suivait pas les mots en cours d’écriture ; elle défile avec eux désormais.

## 1.0.20 — 2026-12-06

### Nouveautés

- **Le TUI est entièrement nouveau** (`cortx` dans un terminal, CORT-61). Des onglets Scripts, Projects (avec leurs services et scripts), Running (tout ce que CortX fait tourner en ce moment, quel que soit celui qui l’a lancé), Apps, Tools et Aliases ; à côté de la liste, les détails de l’élément sélectionné et sa **sortie** — lue depuis son journal, si bien qu’un script lancé dans l’app y montre aussi sa sortie, celle de l’exécution en cours ou de toutes. Les mêmes touches sur chaque onglet (`Enter` son action, `r` relancer ou redémarrer, `s` l’arrêter — même lancé ailleurs —, `o` dossier, `y` copier sa commande, `*` favori, `/` filtrer en tapant, `t` tag, `?` aide), la souris, et quitter demande confirmation tant que quelque chose lancé depuis le TUI tourne encore. Le **formulaire d’exécution** : preset, chaque paramètre selon son type avec son option et sa description, arguments supplémentaires, et **où il s’exécute** — le dossier du script, ici ou ailleurs —, ce qui sera lancé, en direct, et ce qui manque ; `Enter` sur ▶ Run ou `Ctrl+R`. Les services démarrent avec un choix de mode et de preset d’arguments. Plus de plantage sur une lettre accentuée, ni de terminal laissé cassé après.
- `cortx run` : `-P name=value` pour un paramètre, `--off`, `--last` (la dernière exécution, depuis la CLI, le TUI ou l’app), `--here` / `--in DIR`, `--dry-run` ; le preset par défaut s’applique ; le script tourne dans son propre dossier, sa sortie sur stdout et les lignes de CortX sur stderr, ce que vous tapez va au script, et **cortx se termine avec le code de sortie du script**.
- La boîte de dialogue **Lancer** de l’app : où le script s’exécute — son dossier, celui du terminal actif, d’un projet, un autre —, ce qui empêche l’exécution (un paramètre obligatoire laissé vide, un nombre ou un choix invalide, un dossier manquant), un retour aux valeurs par défaut, un bouton Parcourir pour les paramètres de type chemin. Le formulaire d’un script gagne **S’exécute dans** et **Variables d’environnement**.
- Les commandes de la CLI répondent à tous leurs noms : `create`/`add`, `delete`/`remove`/`rm`, `get`/`show`, `list`/`ls`.

### Changements

- Un script global s’exécute de la même façon depuis l’app, le TUI, `cortx run` et le serveur MCP : les valeurs par défaut des paramètres, le preset par défaut, les valeurs fournies ; dans le dossier du script par défaut ; et sa dernière exécution est partagée par les quatre. Lancé depuis l’app, il reçoit l’environnement de votre shell (`PATH` depuis votre `~/.zshrc` ou `~/.bashrc`, les variables que vous y exportez) — un bot qui tournait depuis le terminal mais pas depuis l’app fonctionne désormais.
- Un service démarre de la même façon depuis l’app, le TUI, la CLI et le serveur MCP : la CLI et le serveur MCP ajoutaient la commande d’un mode après la commande de base (elle la remplace, comme dans l’app), et le serveur MCP et l’ancien TUI le lançaient dans le mauvais dossier.

- Vue agent : une image collée s’affiche là où vous l’avez collée dans votre message — son marqueur reste en place sous forme de pastille (l’image au survol, la visionneuse au clic), et sa vignette au-dessus porte son numéro. Claude l’a toujours reçue à cet endroit ; seule la bulle ne le montrait pas.
- Vue agent : Ctrl+C deux fois ferme le GUI depuis n’importe où dans la vue, pas seulement depuis la zone de saisie (après un clic dans la conversation, par exemple) ; avec du texte sélectionné, Ctrl+C copie.

### Corrections

- **Lancer (valeurs par défaut)** dans la palette de commandes et un terminal de script redémarré lançaient la commande nue, sans les valeurs par défaut des paramètres ni le preset par défaut.
- Un script qui n’avait pas pu démarrer restait « en cours » ; un script arrêté apparaissait en échec.
- Le `{{SCRIPT_FILE}}` d’un script de projet restait tel quel quand il était lancé depuis l’app.
- La CLI signalait chaque erreur de stockage comme `INTERNAL` (un tag manquant, par exemple, est `NOT_FOUND`) ; `cortx voice models list` marque les deux modèles utilisés ; plus de plantage sur une longue commande d’alias accentuée.
- Vue agent : les conversations du GUI apparaissent désormais dans le `/resume` de Claude Code lui-même, dans un terminal — après la première réponse, alors même que le GUI les a encore ouvertes. CortX les démarre comme le fait l’Agent SDK, et `/resume` masque celles-là ; CortX ne savait rendre visible qu’un type plus ancien, si bien qu’aucune n’apparaissait jamais. Une conversation plus ancienne apparaît dès que vous lui répondez à nouveau dans le GUI.
- Terminal : une sélection à la souris dans un programme en cours (Claude Code, par exemple) ne pouvait pas dépasser un écran — glisser vers le haut faisait défiler un peu, puis s’arrêtait court, et le texte sélectionné se mélangeait. La disposition en blocs ramenait la vue du programme en bas aussi vite que le glissement la faisait défiler, et le programme continuait de redessiner les lignes sous la sélection. Pendant la sélection, la vue défile désormais aussi loin que vous glissez, et la sortie du programme attend que vous relâchiez (30 secondes au plus).
- Vue agent : `/resume` n’affichait aucune conversation de ce dossier (et disait qu’elles étaient toutes ailleurs) quand le panneau GUI s’était ouvert avant que son shell n’indique où il se trouvait : le panneau ne gardait aucun dossier, et son agent démarrait dans le dossier de CortX lui-même. Le panneau prend désormais le dossier de son shell (sinon votre dossier personnel), `/resume` liste les conversations du dossier où tourne l’agent, et sa pastille nomme ce dossier.

## 1.0.19 — 2026-12-06

### Nouveautés

- Voix : **Baliser le texte dicté** (Réglages › Agents › Voix, activé par défaut) — les passages que vous avez dictés arrivent à l’agent entre des balises `<dictated>`, pour qu’il sache quels mots viennent de votre voix et peuvent avoir été mal compris. Rien d’autre n’est ajouté à vos messages : le sens des balises est expliqué dans le guide. **Le texte dicté s’affiche** règle comment la conversation les montre — teintés (par défaut), après un micro, en texte brut ou avec les balises ; l’historique et les exports les omettent.
- Voix : les **Versions d’une dictée** peuvent être désactivées — plus de teinte ni de bouton au survol dans la zone de saisie.

### Corrections

- Réglages › Agents › Voix, **Tourne sur** : avec deux modèles en mémoire, leur ligne comprimait le nom et l’indication du réglage dans une colonne étroite, un mot par ligne. Les modèles s’empilent désormais, un par ligne, à côté du choix.

## 1.0.18 — 2026-12-05

### Nouveautés

- Voix : le mode Local se dédouble — **Locale temps réel**, un modèle temps réel dont le texte est le texte final, et **Locale hors ligne**, un modèle hors ligne qui transcrit ce que vous avez dit quand vous vous arrêtez (tout d’un coup quand le modèle le peut ; Parakeet par morceaux coupés aux pauses), le meilleur texte. Entre-temps, un **aperçu** montre ce que vous dites, estompé au niveau du curseur, et le texte du modèle prend sa place : la dictée web (par défaut), un de vos modèles temps réel, ou aucun. **Transcrire les phrases aux longues pauses** (activé par défaut) : à chaque pause d’une seconde, le modèle hors ligne transcrit la phrase qui précède, si bien qu’il ne reste que la dernière quand vous vous arrêtez.
- Voix : les **versions d’une dictée** — survolez un texte que vous avez dicté et un petit bouton apparaît après lui, avec l’aperçu en direct, ce que le modèle a écrit et ce que Claude a mis au propre ; un clic met celle-ci en place (Ctrl+Z l’annule). Rien ne s’affiche sinon, et le champ reste le vôtre à modifier.
- Voix : **Mettre au propre avec Claude** fonctionne avec tous les modes sauf Intégrée, et en Locale hors ligne on peut lui donner l’aperçu (**Donner l’aperçu à Claude**, activé par défaut) : les mots que l’aperçu a entendus différemment sont joints, signalés comme venant d’un moteur de reconnaissance plus approximatif, pour les noms et les termes que le modèle a mal compris.

### Changements

- Voix : **Texte en direct** disparaît — Locale temps réel écrit pendant que vous parlez, Locale hors ligne affiche un aperçu. Votre modèle local passe dans le mode qui correspond à son type.
- Voix, dictée **Locale** : les modèles recommandés sont désormais deux modèles temps réel — **Voxtral Mini 4B Realtime** (le plus précis, avec un GPU) et **Nemotron Unified** (léger, réglé sur votre langue) — et deux modèles hors ligne — **Voxtral Mini 3B** (le plus précis en français, avec un GPU) et **Parakeet V3** (léger, même sur CPU) ; Whisper Large v3 Turbo n’est plus recommandé.

### Corrections

- Voix : le curseur ne traîne plus derrière le texte qu’écrit la dictée en direct (il attendait le rendu suivant pour bouger après un mot révisé).
- Voix : **Mettre au propre avec Claude** sous Windows échouait avec « Invalid setting source ». Claude Code est désormais lancé directement (trouvé dans votre PATH), et non via `cmd`, qui transformait un argument vide en deux guillemets ; les hooks désactivés et les outils refusés vont dans un fichier de réglages à part.

## 1.0.17 — 2026-12-05

### Nouveautés

- Voix, dictée **Locale** : **Voxtral Mini 3B** (Mistral, le plus précis en français ici : Q8 5 Go, ou Q4 compact 3 Go), **Voxtral Mini 4B Realtime** (3,3 Go) et **Nemotron Unified** (NVIDIA, 740 Mo, temps réel, réglé sur la langue de votre dictée — pas de dérive vers l’anglais), sur le GPU via Vulkan sous Windows et Metal sur Apple Silicon. Ils tournent sur transcribe.cpp, qui fait désormais aussi tourner Whisper (vos modèles Whisper téléchargés continuent de fonctionner).
- Voix : **Mettre au propre avec Claude** (Réglages › Agents › Voix, désactivé par défaut) — une fois une dictée terminée (mode Web ou Local), Claude la corrige : ponctuation, mots mal compris, hésitations (euh, hum), ce que vous avez repris (« …non pardon… »), nombres et noms de fichiers tels qu’ils s’écrivent — sans la réécrire ; une seconde ou deux, le texte estompé entre-temps. Haiku par défaut (ou Sonnet), via votre Claude Code : sans outils, non enregistré comme session. Ses **Instructions** sont modifiables ; **Contexte fourni** choisit ce qu’on lui dit pour bien orthographier les noms — le nom du projet, la branche git, les noms de fichiers, **Vos mots** (une liste à vous, plus les mots corrigés de Mots à corriger). Seul Claude reçoit ce contexte, pas le modèle de reconnaissance vocale.

### Corrections

- Agents : les conversations du mode GUI apparaissent désormais dans le `/resume` de Claude Code lui-même, dans le terminal. Claude Code omet les sessions qu’il enregistre comme lancées par son SDK, ce qui est le cas de la vue agent ; une fois que la vue agent les a fermées (panneau fermé, CortX quitté, ou au démarrage suivant), CortX les marque comme lancées depuis le terminal. Dans l’autre sens, le `/resume` de la vue agent listait déjà les conversations du terminal.
- Voix, dictée **Locale** avec un modèle hors ligne (Parakeet, Whisper) et **Texte en direct** : le texte qui reste quand le micro s’arrête est désormais celui qu’a écrit le texte en direct, mot à mot, seule la fin étant transcrite par une dernière passe — et non une passe sur toute la dictée, qui sur une longue dictée pouvait dériver vers l’anglais et perdre la fin. Avec **Texte en direct** désactivé, une longue dictée est transcrite en passes de 20 secondes au plus, coupées à ses pauses.

## 1.0.16 — 2026-12-05

### Nouveautés

- Voix, dictée **Locale** : des modèles **temps réel**, conçus pour le streaming — ils transcrivent ce que vous dites au fil de l’eau, avec environ une demi-seconde de retard, au lieu d’un enregistrement une fois complet. **Nemotron 3.5 Streaming** (NVIDIA, 35 langues, réglé sur la langue de votre dictée), compact (680 Mo) ou complet (2,6 Go), sur le GPU avec DirectML sous Windows. Chaque modèle indique désormais s’il est **Temps réel** ou **Hors ligne** ; le texte en direct est toujours activé avec un modèle temps réel.

### Changements

- Voix, dictée **Locale** : le texte en direct est désormais un aperçu, estompé et souligné en pointillés au niveau du curseur ; quand le micro s’arrête, tout est retranscrit en une seule passe, à sa place — un modèle qui entend l’ensemble l’écrit le mieux. Cliquer sur le micro ne sort plus le curseur du champ : le texte va là où était le curseur.

### Corrections

- Windows : un clic sur une notification de CortX ramène désormais CortX au premier plan, sur le terminal ou l’agent concerné ; il ne faisait rien auparavant.
- Vue agent : `/compact` (ainsi que `/clear` et `/init`) figure toujours dans la liste `/` — la commande s’exécutait quand on la tapait mais n’était pas proposée quand Claude Code l’omettait de l’une de ses deux listes.
- Voix, dictée **Locale** avec **Texte en direct** : des syllabes inventées (« higg higgig… ») n’apparaissent plus furtivement et ne sont plus écrites, des mots ne disparaissent plus là où une phrase était coupée, et aucun « No. » ou « Yeah. » ne surgit du silence. Le texte en direct n’écrit désormais un mot qu’une fois que le modèle l’a entendu deux fois de la même façon, coupe entre les mots là où c’est le plus silencieux, et laisse chaque passe entendre la fin de ce qui est déjà écrit. Avec Parakeet, une passe qui a transformé du français en anglais est écartée.
- Voix : un déplacement du curseur par vous pendant la dictée est distingué plus sûrement des écritures de la dictée elle-même : sous forte charge, la dictée pouvait prendre sa propre écriture pour votre déplacement et continuer au mauvais endroit.
- Publication : la version Windows de 1.0.15 n’incluait pas l’anneau d’arrière-plan des agents (la compilation s’arrêtait sur les sidecars) ; la version suivante l’a.

## 1.0.15 — 2026-12-04

### Nouveautés

- Voix : un mode de dictée **Local** — la reconnaissance vocale sur cette machine, gratuite, hors ligne, sans limite, transcrite pendant que vous parlez (**Texte en direct**, activé par défaut : chaque phrase devient définitive à une pause). Réglages › Agents › Voix liste les modèles (Parakeet V3, Whisper Large v3 Turbo et des Whisper plus petits) avec leur taille sur disque et en mémoire ; on les y télécharge, choisit et supprime. Ils tournent sur la carte graphique quand c’est possible (DirectML ou Vulkan sous Windows, Core ML ou Metal sous macOS), sinon sur le processeur (**Tourne sur** : Automatique, GPU, CPU), libèrent la mémoire après un moment sans dictée, et une liste de **Mots à corriger** rectifie ce qu’un modèle orthographie mal. Le catalogue accepte aussi vos propres modèles : un fichier YAML, ou `cortx voice models add` — sans mise à jour de CortX.
- CLI : `cortx voice models list / add / remove / path`.
- Vue agent : **`/rc`** (`/remote-control`) fonctionne en mode GUI — Remote Control s’active et le panneau affiche le lien de la session et un QR code pour l’app Claude, avec une pastille **À distance** dans la barre d’état tant qu’il est actif.
- Vue agent : **`/resume`**, comme dans Claude Code — les conversations précédentes de ce dossier, avec recherche, pour en reprendre une dans le panneau ; **Tous les projets** liste les autres, qui s’ouvrent dans un nouvel onglet, dans leur dossier.

### Changements

- macOS : CortX nécessite désormais macOS 10.15 (Catalina) ou ultérieur — le moteur de la dictée locale l’exige.

- Mode agents : la grille ne montre plus que les agents (les onglets où tourne Claude Code ou Codex, dans le terminal ou en mode GUI), et non plus chaque shell de la portée ; le filtre **Agents seulement** disparaît. Les tuiles GUI s’affichent à leur propre taille au lieu d’une page réduite, et les tuiles n’ont plus de fond opaque : le fond d’écran transparaît, comme dans la vue habituelle.
- Terminal : le menu des portées (`…`) a un champ de recherche, et liste chaque projet actif sous **Actifs** — pas seulement ceux sans pastille — puis les autres.
- Terminal : fermer le dernier onglet de la portée d’un projet revient à **Global** au lieu d’ouvrir un nouveau shell dans ce projet.
- Agents : un fin anneau tourne autour du point d’un agent tant qu’un travail qu’il a laissé tourne en arrière-plan après son tour (un sous-agent, une commande en arrière-plan) — sur l’onglet, dans la liste des sessions et sur sa tuile en mode agents ; l’infobulle indique combien de tâches et lesquelles. L’agent reste à **À vous** : il vous attend malgré tout.
- Vue agent : la visionneuse d’images se ferme d’un clic à côté de l’image, sans avoir à viser la croix ; un clic près du bord gauche ou droit passe à l’image précédente ou suivante s’il y en a une, comme la visionneuse de l’app Claude.

### Corrections

- Vue agent : une image ou un GIF que Claude réécrit au même chemin affiche désormais sa dernière version (dans les nouveaux messages tout de suite, dans ceux du dessus après le tour ou quand la fenêtre revient au premier plan), au lieu de la version lue en premier.
- Vue agent : passer à un autre panneau ou onglet puis revenir ne saute plus au bas d’une conversation que vous aviez remontée : chaque panneau garde l’endroit où vous lisiez (et un panneau laissé en bas y reste, en suivant les nouveaux messages).
- Vue agent : avec une matière **Code** floutée ou givrée, un bout de code en ligne coupé sur deux lignes floutait le texte de tout son paragraphe. Le code en ligne garde la couleur de la matière, sans le flou.
- Vue agent : un bloc de code sans langage connu (une adresse, du texte brut) reçu en streaming restait figé sur ses premiers caractères jusqu’à ce que la conversation soit rouverte ; il affiche désormais tout son texte.

## 1.0.14 — 2026-12-03

### Changements

- Terminal : la **Disposition en blocs** est désormais la façon par défaut de dessiner les blocs de commande — chaque commande terminée devient un bloc de la page, continu et en pleine largeur, comme dans Warp. Le mode **Superposés** reste disponible dans **Réglages > Terminal > Blocs**. Les réglages enregistrés auparavant gardent leur mode.

### Corrections

- Vue agent : une session rouverte affiche tout de suite son modèle, son effort et son contexte dans la barre d’état, avant que son agent ne démarre (à votre premier message) — le modèle et les tokens de la dernière réponse d’après sa transcription, l’effort et la fenêtre de contexte tels que CortX les a vus en dernier ; le survol précise que ce sont les dernières valeurs connues.
- Vue agent : une réponse affichée en entier garde son bouton **Réduire** en bas de la vue pendant que vous la lisez (réduire vous ramène à son début), et une sortie d’outil ouverte avec **Tout afficher** a un bouton **Afficher moins**.
- Infos : le guide et les nouveautés défilent à nouveau, et se lisent comme une documentation — le sommaire du guide à gauche (avec les parties de la section où vous êtes), le texte à une largeur de lecture ; les nouveautés en frise chronologique, la version installée signalée.
- macOS : les boutons de la fenêtre ne recouvrent plus le nom et la version de CortX dans la barre du haut de la fenêtre principale.
- Surfaces de la vue agent : avec une matière autre que Par défaut sur **Code**, le code en ligne ne disparaît plus — il garde sa propre teinte (celle, atténuée, du thème, ou la couleur que vous avez choisie) dans cette matière, comme les blocs de code gardent la leur. Transparent le laisse toujours sans fond.
- Aspect des onglets : avec une matière sur « Autres onglets », survoler un groupe de divisions dans le rail n’éclaire plus tout le cadre du groupe — seulement la ligne sous le pointeur, comme dans l’aspect propre à CortX.

## 1.0.13 — 2026-12-03

### Nouveautés

- Vue agent : **MCP Apps** — l’interface propre d’un outil MCP (SEP-1865) s’affiche sous son étape, isolée ; ses appels d’outils et ses liens sont d’abord soumis à votre accord, ses messages vont dans la zone de saisie.
- CLI : **`cortx theme`** — `list`, `get`, `set` (`--mode dark|light|both`), `import` (un fichier ou un dossier) et `path` ; aussi dans `cortx docs`.
- Vue agent : **exporter la conversation** en Markdown (Options d’affichage › Copier en Markdown / Enregistrer en Markdown…) : vos prompts et les réponses en entier, chaque étape sur une ligne.
- Vue agent : **rechercher dans la conversation** avec `Ctrl+F` — chaque occurrence surlignée, leur nombre, `Enter` / `Shift+Enter`, `Esc`.
- Zone de saisie : ce que CortX écrit lui-même (une suggestion acceptée, un prompt rappelé, une commande, une mention, une pastille d’image effacée, des mots dictés) s’annule et se rétablit avec `Ctrl+Z` / `Ctrl+Y`, comme la frappe.
- Aspect des onglets : **Modifier les suggestions**, comme pour la fenêtre et la vue agent.
- **Aspect des onglets** (Réglages › Onglets) : la matière de l’onglet actif et celle des autres onglets, chacune avec sa couleur, son opacité et son flou ; un thème peut les suggérer (`cortx.tabs`, Theme Studio › Onglets), appliquées ou non avec **Aspect des onglets**.
- Couleurs d’onglet : un thème peut définir la palette que propose le menu d’un onglet (`cortx.tabs.palette` ; sinon celle de CortX), et **+** dans le menu choisit n’importe quelle couleur, gardée parmi les vôtres (listées dans Aspect des onglets).
- Vue agent : **copier à la sélection**, comme dans le terminal — le texte sélectionné dans la conversation part dans le presse-papiers quand vous relâchez.

### Corrections

- Vue agent : passer en mode GUI (ou revenir à un panneau) amène tout en bas de la conversation, et y reste tant qu’elle grandit (historique, code coloré, images, zone de saisie) jusqu’à ce que vous remontiez ; de retour dans le terminal, on est aussi en bas.
- Copier à la sélection ne copie plus quand vous cliquez pour ramener la fenêtre : seule une sélection faite par ce geste (un glissement, un double ou triple clic) est copiée — celle laissée d’avant la perte du focus était copiée à nouveau.
- Vue agent : taper dans la conversation d’un panneau alors que son champ n’a pas le focus écrit dans sa zone de saisie ; et revenir à un panneau remet le curseur là où il était (ou à la fin), et non avant le texte.
- Sélecteur de thème : plus de ralentissement pendant la navigation. La fenêtre prévisualise un thème une fois que le pointeur s’arrête sur sa carte (et non pour chaque carte qu’il traverse), passer d’une carte à l’autre ne redessine plus le thème enregistré entre les deux, un aperçu ne touche pas à l’effet de fenêtre du système, son fond d’écran s’affiche tout de suite en petite image puis devient net une fois l’image complète lue, et moins de fonds d’écran complets sont gardés en mémoire.

## 1.0.12 — 2026-12-02

### Nouveautés

- Fond d’écran : trois ajustements de plus — **Étirer**, **Ajuster en largeur**, **Ajuster en hauteur** (aussi dans les fichiers de thème) — et une **Zone** : toute la fenêtre (par défaut) ou seulement les panneaux, sans la barre de titre ni le rail.
- Fond d’écran : **Taille de l’image** pour Mosaïque et Centrer.
- Dictée : **Langue**, Français (par défaut) ou English, dans les réglages.

### Corrections

- Fond d’écran : Mosaïque et Centrer affichaient l’image à sa taille brute en pixels (deux fois trop grande sur un écran 2×) ; elle a désormais sa taille réelle à l’écran, mise à l’échelle par **Taille de l’image**.
- La dictée intégrée de Windows fait enfin quelque chose : elle ouvre la saisie vocale de Windows (Win+H), qui écrit dans la zone de saisie. L’API vocale de Windows refusait de tourner dans CortX (0x80131509).
- Dictée : ce que vous effacez ou tapez pendant qu’elle écoute reste comme vous l’avez laissé — elle reprend à votre curseur (déplacé ou non) avec seulement ce que vous dites ensuite, au lieu de réécrire tout ce qu’elle a entendu depuis le début.

## 1.0.11 — 2026-12-02

### Corrections

- La dictée écrit dans la zone de saisie elle-même, au curseur où elle a commencé (après le texte si le champ n’avait pas de curseur, à la place d’une sélection) : la phrase en cours d’écoute s’y affiche et se met à jour, chaque phrase terminée reste.

## 1.0.10 — 2026-12-02

### Nouveautés

- **Voix (expérimental)**, Réglages › Agents › Voix, désactivé par défaut : dictez à un agent avec un micro dans la zone de saisie — **Web** (la reconnaissance vocale de la fenêtre) ou **Intégrée** (la dictée de macOS, la reconnaissance vocale de Windows) — et faites lire les réponses à voix haute avec les voix du système (un bouton Lire sous chaque réponse, ou chaque réponse dès qu’elle se termine ; le code et les tableaux ne sont pas lus).

### Corrections

- Vue agent : les URL et les chemins de fichiers de la conversation s’affichent en permanence comme des liens (dans la couleur de lien du thème, comme désormais les liens Markdown), et pas seulement au survol — les chemins dès qu’ils sont trouvés sur le disque, comme dans le terminal.
- Réglages › Terminal › Texte : le zoom de la fenêtre Terminal (Ctrl + / −) s’affiche à côté de la taille de police — le niveau de zoom, la taille à l’écran et une réinitialisation.
- Vue agent : un prompt suggéré trop long pour la zone de saisie (fenêtre zoomée, panneau étroit) n’ajoute plus de barre de défilement horizontale ; il est coupé par des points de suspension, et entier au survol.

## 1.0.9 — 2026-12-02

### Corrections

- Les suggestions du thème n’écrasent plus vos réglages : tant que **Aspect de la fenêtre**, **Aspect du fond d’écran** ou **Aspect de la vue agent** suit le thème, ce que le thème suggère est verrouillé (choisissez **Mes réglages** pour le modifier ; vos propres valeurs y sont conservées), et ce qu’il ne suggère pas reste modifiable.
- Basculer entre **Suggestions du thème** et **Mes réglages** demande d’abord confirmation, en listant chaque valeur qui change (avant → après), au lieu d’un tableau comparatif toujours affiché ; **Utiliser les valeurs du thème** aussi, avec une annulation possible.
- La matière **Thème** s’appelle désormais **Par défaut** : l’aspect propre à CortX pour l’élément, dans les couleurs du thème (elle n’a jamais désigné les suggestions du thème). **Tout par défaut** y ramène chaque surface de la vue agent, avec une annulation possible.
- Vue agent : un tableau ou un bloc de code réglé sur une matière garde l’en-tête et le fond intérieur qu’il a par défaut, si bien que **Uni** et **Par défaut** ont le même aspect.
- Réglages des surfaces de la vue agent : le badge **du thème** reste sur une ligne, et le choix de la matière est une grille régulière.
- Vue agent : **Envoyer maintenant** sur un message en attente l’envoie (cela termine le tour en cours et en démarre un pour lui) au lieu de le faire disparaître.

### Nouveautés

- **Modifier les suggestions** (Fenêtre, Fond d’écran, Vue agent, dans Suggestions du thème) : modifiez ce que le thème suggère sur un brouillon, puis **Enregistrer dans le thème** l’écrit dans le fichier du thème après avoir listé les changements. Jamais depuis Mes réglages : les deux restent séparés.
- **Aspect du fond d’écran** : les valeurs de fond d’écran du thème ou les vôtres, comme pour la fenêtre et la vue agent.
- La **fenêtre** elle-même se règle comme une matière : Teinté (bureau net derrière), Flouté (l’Acrylic, le Mica ou le Vibrancy du système) ou Uni.
- Les **toasts** et la **bulle du prompt d’agent** (Ctrl+G) prennent aussi une matière (Teinté, Flouté par défaut, Givré, Uni), avec leur propre flou.
- Guide : le format complet des fichiers de thème (chaque clé, les suggestions `window` et `agentView`, l’emplacement du dossier des thèmes), à côté de *Matières*.
- `cortx docs` (la référence pour les agents IA) explique comment écrire un thème et chaque réglage d’aspect ; `cortx docs --guide` affiche le guide complet de l’app.

## 1.0.8 — 2026-12-02

### Corrections

- Les boutons ne restent plus éclairés (et les actions d’un message ne restent plus affichées) une fois la souris partie : quand la fenêtre perd le focus ou que le pointeur la quitte, les effets de survol attendent le retour de la souris.

### Nouveautés

- **Matières** : chaque surface translucide est faite d’une matière, la même partout : **Thème**, **Transparent**, **Teinté** (net derrière), **Flouté**, **Givré** (un flou plus fort et plus lumineux, avec un bord clair) ou **Uni**, et les réglages n’affichent que l’opacité et le flou qu’utilise cette matière, avec un aperçu.
- Vue agent : **Réglages → Agents → Surfaces de la vue agent** (anciennement *Couleurs de la vue agent*) donne à chaque surface sa propre carte et sa propre matière, avec son propre flou. Le flou que certaines surfaces avaient toujours (panneau latéral, liste des tâches, pastilles de tâches) peut désormais être désactivé (Teinté ou Uni). Les anciens réglages de couleur, d’opacité et de flou sont lus comme Teinté ou Flouté.
- Les thèmes peuvent suggérer des matières pour la vue agent, surface par surface (Theme Studio : **Vue agent (suggestion)**). **Aspect de la vue agent** les applique ou non, indépendamment de l’aspect de la fenêtre.
- Fenêtre Terminal : la barre de titre et le rail prennent une matière (Flouté par défaut, comme avant) ; les thèmes peuvent en suggérer une. **Aspect de la fenêtre** montre côte à côte ce que suggère le thème, vos réglages et ce qui s’applique.
- Vue agent : les chemins de fichiers, les URL et les liens Markdown ont le panneau de survol du terminal (**Ouvrir**, **Ouvrir le dossier**, **Copier**) et s’ouvrent avec **Ctrl+clic** (**Ctrl+Alt+clic** : dans leur dossier). Un lien Markdown vers un fichier l’ouvre.
- Vue agent : le modèle peut être choisi avant le démarrage de la session (les modèles de la dernière session, sinon les alias de Claude Code) ; en choisir un la démarre.
- Vue agent : après un tour, la proposition de Claude Code pour votre prochain prompt s’affiche en grisé dans la zone de saisie vide ; **Tab** la reprend dans le champ. Activé par défaut (Réglages → Agents → Suggérer le prompt suivant).

## 1.0.7 — 2026-12-02

### Nouveautés

- Les thèmes de terminal peuvent définir plus de couleurs : le texte sous le curseur, le texte sélectionné, la sélection quand le panneau n’a pas le focus, la barre de défilement, les panneaux et menus, la barre de titre et le rail, les bordures, le texte secondaire et l’onglet actif (chacune déduite des couleurs de base si elle est laissée vide). Theme Studio les regroupe sous **Autres couleurs**.
- Les thèmes peuvent suggérer des réglages de fenêtre (opacité, effet d’arrière-plan, opacité et flou de la barre de titre et du rail), jamais imposés : **Aspect de la fenêtre** (Réglages → Terminal → Apparence) applique les suggestions du thème ou vos propres réglages ; modifiez vous-même une valeur et elle devient la vôtre, les autres valeurs du thème étant conservées ; **Utiliser les valeurs du thème** les copie dans vos réglages. Theme Studio les modifie sous **Fenêtre (suggestion)**.

## 1.0.6 — 2026-12-02

### Corrections

- Le sélecteur de thème du terminal ne ralentit plus et ne se fige plus pendant le défilement : le fond d’écran de chaque thème était lu en entier (jusqu’à 24 Mo) sur le thread principal de l’app pour chaque carte ; il est désormais lu en arrière-plan et affiché en petite vignette.
- Vue agent : une image que Claude Code joint lui-même (une image que vous nommez avec `@image.png`) s’affiche à nouveau ; seul le texte de ses notes destinées au modèle reste masqué.

## 1.0.5 — 2026-12-02

### Corrections

- Vue agent : une image collée apparaît dans le texte de la zone de saisie sous forme de pastille, comme dans le prompt Ctrl+G, au lieu du texte brut `[Image #1]` : survolez-la pour voir l’image, cliquez pour ouvrir la visionneuse ; elle s’efface d’un bloc avec Backspace et les flèches la sautent.
- Vue agent : les numéros des options d’une question (et des phases d’un workflow) sont centrés dans leurs cercles.

## 1.0.4 — 2026-12-02

### Corrections

- Vue agent : ce que Claude Code écrit à votre place pour le modèle — les instructions d’une skill, la note après la lecture d’une image, un résumé de compaction — n’apparaît plus comme un de vos messages, en direct ou dans une session reprise.

## 1.0.3 — 2026-12-01

### Améliorations

- Les fenêtres Terminal ont leur propre taille d’interface (Réglages → Terminal → Apparence), distincte de celle de la fenêtre principale (Réglages → Apparence) ; chaque type de fenêtre retient aussi son propre zoom d’interface.

## 1.0.2 — 2026-12-01

### Nouveautés

- Une taille d’interface pour tout CortX (Réglages → Apparence, 80–150 %), avec un zoom par-dessus : `Ctrl+=` / `Ctrl+-` / `Ctrl+0` dans la fenêtre principale, la palette de commandes dans une fenêtre Terminal. Les terminaux et la vue agent gardent leurs propres tailles.
- Vue agent : une **Taille** pour toute la vue (messages, zone de saisie, barres, panneaux — pas seulement le texte), quelle que soit la taille de l’interface ; le zoom de chaque panneau s’y ajoute toujours. Elle remplace l’ancien réglage de taille du texte.

## 1.0.1 — 2026-12-01

### Nouveautés

- Vue agent : Ctrl+C deux fois ramène au terminal, comme dans Claude Code : le premier arrête le tour (ou vide la zone de saisie), le second, dans la seconde, arrête l’agent GUI et réaffiche le shell du panneau. Avec du texte sélectionné, Ctrl+C copie toujours.
- Vue agent : une image collée s’insère dans le texte sous la forme `[Image #1]` à l’emplacement du curseur, comme dans le terminal de Claude Code, et est envoyée à cet endroit du message (supprimer le marqueur retire l’image). Sa pastille montre l’image en plus grand au survol et l’ouvre dans la visionneuse au clic.
- Vue agent : une réponse dont un tableau ou un bloc de code défile dans son cadre reçoit un bouton **Tout afficher**, qui les montre en entier (et **Réduire** pour revenir).

### Corrections

- Vue agent : le modèle s’affiche sous son nom (« Opus 5.5 ») au lieu de « Default (recommended) », dans la barre d’état, le menu des modèles, `/model` et l’en-tête ; choisir un modèle par son nom ne l’affiche plus comme le modèle par défaut.
- Un tableau ou un diagramme affiché en plein écran, et la confirmation avant d’ouvrir un lien, ont désormais un fond opaque au-dessus de tout, au lieu de laisser transparaître la conversation et de déborder sur la barre latérale.

## 1.0.0 — 2026-12-01

### Nouveautés

- Vue agent : une zone latérale à côté de la conversation, avec quatre onglets comme dans l’app de bureau Claude. Modifications montre ce que le dossier a changé depuis le dernier commit, fichier par fichier ; vous pouvez commenter n’importe quelle ligne et envoyer les commentaires à Claude en une seule revue, puis faire le commit (ou laisser Claude écrire le message), le push, ou demander à Claude d’ouvrir la pull request. Plan montre le dernier plan proposé par Claude, Fichier affiche un document sur place (Markdown, code, images), et Aperçu montre une page web, avec les adresses locales mentionnées dans la conversation (comme le serveur de dev que Claude a lancé). Les détails de la session passent dans un onglet Session.
- Vue agent : une liste Documents dans le panneau latéral montre les documents que Claude a créés ou modifiés (Markdown, texte, PDF, fichiers Office, CSV, HTML, images, notebooks), les plus récents d’abord ; un clic en ouvre un dans l’onglet Fichier de la zone latérale (les PDF et fichiers Office dans leur propre app), un autre bouton le montre dans son dossier.
- Vue agent : les discussions à côté. Posez une question sur le travail depuis le bouton de l’en-tête, `/btw` ou `/btw <question>` ; la réponse s’appuie sur une copie de la conversation jusque-là et reste en dehors de la conversation principale.
- Vue agent : ouvrez la conversation propre d’un sous-agent depuis son étape, la pastille de sa tâche en arrière-plan ou le panneau latéral ; elle se met à jour pendant que le sous-agent travaille, y compris dans les sessions reprises.
- Vue agent : les tâches en arrière-plan (sous-agents, commandes en arrière-plan, workflows) s’affichent en pastilles au-dessus de la zone de saisie avec leur durée et un bouton Arrêter ; un clic montre le prompt et l’avancement d’une tâche, ou la dernière sortie d’une commande. Le panneau latéral les liste dans une arborescence Tâches en arrière-plan, et Esc n’arrête plus les agents en arrière-plan.
- Vue agent : une tâche que le tour attend peut être passée en arrière-plan.
- Vue agent : la liste des tâches de Claude est épinglée au-dessus de la zone de saisie pendant que Claude la traite, et affichée dans le panneau latéral. Un nouveau réglage (activé par défaut) donne à Claude ses outils de liste de tâches en mode GUI.
- Vue agent : les messages en attente, comme dans Claude Code. Un prompt envoyé pendant que Claude travaille attend dans une file affichée sous la conversation jusqu’à ce que Claude le lise ; chacun peut être envoyé tout de suite (Ctrl/Cmd+Enter) ou ramené dans la zone de saisie (✕, ou Haut dans un champ vide).
- Vue agent : copiez, modifiez et rembobinez vos prompts. Rembobiner revient à avant un prompt dans la conversation, dans le code, ou les deux.
- Vue agent : une ligne commençant par `!` s’exécute comme une commande shell dans le dossier de la session et sa sortie entre dans la conversation pour que Claude la lise avec votre prochain prompt, comme le mode bash de Claude Code.
- Vue agent : les mentions `@` pour les fichiers, dossiers et agents dans la zone de saisie.
- Vue agent : la liste `/` montre chaque commande que propose Claude Code, avec ce qu’elle fait. `/mcp`, `/model`, `/effort`, `/context`, `/skills`, `/plugins`, `/agents`, `/usage`, `/memory`, `/permissions`, `/hooks`, `/config` et `/fast` ouvrent leurs propres panneaux dans la vue.
- Vue agent : une barre d’état sous la zone de saisie avec le contexte utilisé, le modèle, l’effort, le mode de permission, le coût et la branche git, chacun cliquable. Choisissez ses éléments dans les réglages ou depuis son engrenage, et affichez-la ou masquez-la depuis l’en-tête.
- Vue agent : une carte d’approbation pour les workflows, avec le nom, la description et les phases du workflow, un mot sur la consommation qu’il peut entraîner, et Une fois / Toujours / Refuser.
- Couleurs de la vue agent (Réglages → Agents) : une couleur, une opacité et un flou d’arrière-plan pour vos bulles de message, le code, les tableaux, les cartes, la zone de saisie et le panneau latéral.
- N’importe quel panneau de terminal peut lancer Claude en mode GUI depuis ses actions flottantes ou depuis la palette de commandes.
- Les toasts ont un réglage d’opacité (Réglages → Notifications).
- Vue agent : l’utilisation de votre forfait — cette semaine et les 5 dernières heures, avec la date de réinitialisation de chacune — dans l’onglet Session du panneau latéral et dans `/usage`, et en deux éléments facultatifs de la barre d’état.

### Améliorations

- Le dock et l’app Terminal sont désormais séparés, chacun avec ses propres terminaux ; un terminal ne peut plus être envoyé de l’un à l’autre.
- L’app Terminal s’ouvre depuis la barre latérale de la fenêtre principale (sous Espace de travail) au lieu d’un petit bouton dans le dock, et n’est plus marquée bêta.
- Les agents GUI démarrent avec l’environnement de votre propre shell : sous macOS et Linux, celui que configure le profil de votre shell interactif (avec l’ordre de son PATH), sous Windows l’environnement actuel de l’utilisateur et de la machine, y compris les modifications du PATH faites par des installateurs depuis votre connexion.
- En mode GUI, les actions du panneau rejoignent l’en-tête de la vue en une seule barre, et les bascules Panneau et Terminal sont libellées.
- La zone de saisie et la bulle du prompt Ctrl+G s’agrandissent jusqu’à douze lignes ou 40 % du panneau, puis défilent ; la bulle affiche désormais une barre de défilement.
- Arrêter un tour affiche « Interrompu » au lieu d’une erreur, et un prompt arrêté avant que Claude ne réponde revient dans la zone de saisie.
- Le contournement des permissions peut désormais être choisi depuis le menu des permissions ; le menu montre le mode dans lequel l’agent tourne réellement, un refus s’affiche comme une erreur, et le mode de départ est indiqué avant le premier prompt.
- Les toasts sont opaques par défaut : le texte derrière eux ne transparaît plus.
- La correction automatique du système est désactivée par défaut dans la zone de saisie et le prompt de l’agent (elle peut être réactivée dans Réglages → Agents) ; les suggestions de frappe restent, acceptées avec Tab.
- Le code affiché comme texte dans toute l’app (blocs de code, code en ligne) s’affiche tel qu’il est tapé, sans ligatures.

### Corrections

- Un agent dont le tour est terminé apparaît désormais comme vous attendant, avec sa notification « terminé », même si un sous-agent, un workflow ou un shell continue de tourner en arrière-plan.
- Les demandes de permission et les questions sont détectées immédiatement à partir du propre statut de Claude Code, y compris une question posée en même temps qu’un appel de sous-agent et une demande faite par un sous-agent en arrière-plan ; répondre à l’une de deux demandes parallèles ne masque plus l’autre.
- Un alias CortX comme `cc` fonctionne désormais comme commande de l’agent GUI (sous macOS, il lançait le compilateur C du système), et une commande qui ne lance pas Claude Code le signale.
- Le bouton Arrêter de la zone de saisie ne disparaît plus sur un fond d’écran ou une fenêtre translucide.

## 0.17.1 — 2026-11-29

### Améliorations

- La fenêtre Terminal suit le nouveau design : barre de titre, barre de recherche, menus, bannières, rail, barre d’onglets, sélecteur de portée, actions des panneaux, tuiles de la grille, barre de l’agent et vue agent prennent les nouvelles formes et tailles, tout en gardant les couleurs du thème du terminal.
- Les coches, liens et contours de focus de la couleur d’accent restent lisibles avec les thèmes de terminal à l’accent très sombre.
- Le texte des réglages du terminal, de Theme Studio, de l’historique et des boîtes de dialogue de lancement n’est jamais plus petit que 12 px.

### Corrections

- Le réglage de flou de la barre de titre et du rail fonctionne à nouveau dans une fenêtre Terminal à thème.

## 0.17.0 — 2026-11-27

### Nouveautés

- CortX fait peau neuve : une barre du haut avec une pastille de recherche Ctrl+K et les commandes de la fenêtre, une nouvelle barre latérale avec une section « En cours », et l’écran et le dock des terminaux dans un seul panneau. L’aspect est plus épuré (plus d’effet verre, de flou ni d’ombres de carte) avec un texte minimal plus grand. La couleur d’accent (bleu-vert par défaut, ou n’importe quelle couleur) et la teinte neutre se règlent par machine ; les habillages Halcyon et Classic sont retirés.
- Les réglages sont reconstruits en pages de liste et de détail avec une recherche par mots, partagées par l’écran Réglages principal et le panneau de la fenêtre Terminal : Général, Apparence, Bibliothèque, Shell et alias, Agents, Notifications, Terminal (Shell et sessions, Texte, Thème et fenêtre, Blocs, Saisie et complétion, Clavier et souris, Onglets, Historique, Raccourcis, Terminal externe, Configurations de lancement) et Données.

### Améliorations

- Les réglages apparentés sont fusionnés : le mode des blocs est un seul choix, les deux interrupteurs « seulement hors de vue » n’en font plus qu’un, les notifications des agents se trouvent sous Notifications, les réglages du clavier tiennent sur une page et ceux de l’historique sur la leur.
- Les réglages qui ne servaient plus à rien sont retirés (méthode de lancement par défaut, analyse des scripts au démarrage) ; les anciens réglages de notifications et de thème du dock sont repris automatiquement.

## 0.16.4 — 2026-11-26

### Améliorations

- Agents GUI : fermer un panneau, un onglet ou une fenêtre dont l’agent GUI tourne demande d’abord confirmation, tout comme quitter CortX, comme pour Claude Code lancé dans un terminal.
- Un agent GUI porte le nom de sa session (`/rename` ou le titre automatique) et affiche sa branche git dans les onglets, la grille et les notifications.

## 0.16.3 — 2026-11-26

### Améliorations

- Un panneau en mode GUI compte comme un agent partout : icône d’onglet, couleurs d’état, grille, boîte de réception et notifications.
- La vue agent affiche le Markdown comme l’app de bureau Claude : italique, code avec coloration syntaxique, titres et listes à l’échelle de la conversation, et liens qui s’ouvrent dans votre navigateur.
- Les chemins d’images cités dans un message s’affichent en vignettes en dessous.
- Chaque panneau GUI a son propre zoom (Ctrl+= / Ctrl+- / Ctrl+0, ou Ctrl+molette).
- Un bouton d’options d’affichage dans l’en-tête du panneau regroupe le zoom, la largeur, l’interligne et le mode de permission de la session (sorti de la zone de saisie). De nouveaux réglages pour l’interligne et le mode de permission dans lequel démarrent les agents GUI ; la colonne de la conversation est plus large par défaut.

### Corrections

- Basculer entre le mode terminal et le mode GUI sur une session encore sans message n’échoue plus avec « No conversation found ».
- Disposition en blocs : revenir à un panneau ne fait plus défiler une longue conversation tout en haut.

## 0.16.2 — 2026-11-26

*Inclut 0.16.0 et 0.16.1, qui n’ont pas été publiées complètes.*

### Nouveautés

- Les panneaux d’agent peuvent désormais faire tourner Claude Code de deux façons : dans le terminal comme avant, ou dans un nouveau mode GUI où CortX pilote directement Claude Code et affiche la conversation. Les réponses arrivent au fil de l’eau, les appels d’outils se replient en étapes avec diffs, to-dos et plans, et on répond aux permissions, questions et plans depuis des cartes. Basculez un panneau avec son bouton ou Ctrl+Shift+M ; la session se ferme dans un mode et reprend dans l’autre.
- Zone de saisie du mode GUI : envoyez des prompts avec des images, interrompez Claude, choisissez le mode de permission.
- Panneau latéral du mode GUI, comme dans l’app de bureau Claude : modèle, mode, dossier, branche git, version et session ; une jauge de contexte ; coût et tours ; to-dos ; sous-agents et ce qu’ils font ; commandes en arrière-plan ; fichiers modifiés avec leurs comptes +/− (à ouvrir dans l’éditeur) ; images ; sources web ; connecteurs MCP. Il se place à côté de la conversation, ou par-dessus dans un panneau étroit.
- Les images des prompts et des résultats d’outils s’affichent en vignettes, tout comme les images locales dans le Markdown de Claude ; un clic ouvre une visionneuse avec zoom, glisser-déplacer et flèches pour passer d’une image à l’autre.
- Nouveaux réglages : la commande du mode GUI, le mode dans lequel s’ouvrent les nouveaux agents, et le fond, la police, la taille du texte et la largeur de la vue.

### Améliorations

- La section Agents de la fenêtre principale est désormais un simple historique par projet, une ligne par session.

### Corrections

- Corrections de compilation pour l’outil en ligne de commande, macOS et Windows.

## 0.15.21 — 2026-11-26

### Nouveautés

- Prompt de l’agent : une fine barre d’état sous un terminal où tourne un agent montre son état, ce qu’il fait et tout brouillon en attente d’envoi ; un clic ouvre la bulle du prompt (comme Ctrl+G) et le trombone joint des fichiers. Elle peut être désactivée dans Réglages → Agents.

### Améliorations

- Prompt de l’agent : juste après l’envoi d’un prompt, Esc dans la bulle passe à Claude Code ; si Claude Code rend le prompt en attente, il revient dans la bulle avec ses pièces jointes au lieu de la saisie propre de Claude Code.

### Corrections

- Des caractères parasites `^[[I` / `^[[O` n’apparaissent plus dans le shell quand le focus change.
- Disposition en blocs : les blocs terminés peuvent à nouveau être sélectionnés, et une sélection glissée jusque dans le bloc en cours copie jusqu’à l’endroit où se trouve le pointeur.

## 0.15.20 — 2026-11-25

*Inclut 0.15.19, qui n’a pas été publiée.*

### Améliorations

- Prompt de l’agent : une image collée ou déposée s’insère dans le texte au curseur sous forme de bulle `[Image #N]` et est envoyée à sa place, comme dans Claude Code ; la bulle se modifie comme un seul caractère.
- Prompt de l’agent : plus de barre sous un terminal où tourne un agent (le terminal n’est plus redimensionné quand un agent démarre) ; Ctrl+G ouvre la bulle du prompt par-dessus les dernières lignes du terminal. La couleur et l’opacité de la bulle sont des réglages.
- Disposition en blocs : les caractères de dessin de cadres et Powerline des blocs terminés sont dessinés à la taille de la cellule, si bien que les prompts sur deux lignes et les séparateurs se raccordent.
- Disposition en blocs : les sélections vont jusqu’à la colonne du pointeur et couvrent des lignes entières, comme dans un terminal.

### Corrections

- Le premier Ctrl+G place désormais le curseur dans la bulle du prompt.
- Disposition en blocs : cliquer dans la conversation d’un agent ne renvoie plus la liste tout en bas.

## 0.15.18 — 2026-11-25

### Améliorations

- Prompt de l’agent : l’éditeur s’agrandit à partir de sa barre au lieu d’ouvrir un second champ, et son ouverture ne redimensionne jamais le terminal.

### Corrections

- Disposition en blocs : la saisie fonctionne à nouveau quand le prompt revient après une commande.
- Disposition en blocs : un agent qui redessine son écran (Claude Code lors d’un redimensionnement) n’est plus coupé en deux blocs.

## 0.15.17 — 2026-11-25

### Nouveautés

- Prompt de l’agent : un éditeur à la Warp pour un terminal où tourne Claude Code ou Codex (Ctrl+G ou un clic). Écrivez des prompts sur plusieurs lignes (Enter envoie, Shift+Enter ajoute une ligne), parcourez vos prompts précédents avec Haut/Bas, gardez un brouillon par terminal, et joignez des images (coller) et des fichiers (déposer ou choisir). Il s’efface devant une demande de permission ; un réglage le désactive.

### Améliorations

- Disposition en blocs : défilement fluide sans rebond en bas, une barre de défilement superposée pour que les blocs aillent jusqu’au bord droit du panneau, survol et sélection sur tout le bloc, et plus de ligne sous une commande épinglée.

### Corrections

- Disposition en blocs : un programme qui passe en plein écran n’est plus redimensionné, et un agent en cours ne fait plus sauter la liste.

## 0.15.16 — 2026-11-24

### Améliorations

- Disposition en blocs : la liste des blocs s’étend d’un bord à l’autre du panneau.

## 0.15.15 — 2026-11-24

### Nouveautés

- Terminal : une nouvelle disposition en blocs (Réglages → Terminal → Blocs de commande → Disposition en blocs : Classique ou Blocs, modifiable à chaud). Chaque commande et sa sortie deviennent un bloc natif défilant comme dans Warp, tandis que les programmes plein écran comme vim ou htop occupent tout le panneau. Les blocs peuvent être repliés et filtrés, gardent leur commande épinglée pendant le défilement, ont une barre d’outils et un menu au survol, et prennent en charge la sélection Ctrl+Up/Down, la copie native, les liens, le surlignage des recherches et les images en ligne, même avec une très longue sortie.

### Améliorations

- Le sélecteur de portée de la fenêtre Terminal affiche au plus quatre pastilles de projet (dont toujours celle en cours) ; les autres sont dans le menu « … », qui indique combien sont masquées et liste les plus actives en premier.
- Les barres d’outils des blocs prennent la forme carrée des actions du panneau.

## 0.15.14 — 2026-11-16

### Nouveautés

- macOS : les programmes lancés dans le terminal peuvent utiliser le micro, si bien que le mode vocal de Claude Code fonctionne.
- Les tuiles de la grille montrent leur session à une taille de texte lisible, recadrée autour du curseur (Réglages → Agents → Taille du texte des tuiles ; « Page entière » garde l’ancienne réduction).
- Les toasts des agents peuvent apparaître dans n’importe quel coin ou bord de la fenêtre (en haut à droite par défaut).
- Réglages → Général → Mises à jour : la version actuelle, une vérification à la demande, et l’installation avec sa progression.

### Améliorations

- Le sélecteur de portée ne recouvre plus les boutons de la barre de titre dans une fenêtre étroite ; les pastilles de projet qui ne tiennent pas vont dans le menu « … ».
- Un téléchargement de mise à jour qui échoue indique désormais pourquoi.
- Des téléchargements de version sont fournis pour Windows et macOS ; Linux reste pris en charge en compilant depuis les sources.

### Corrections

- La notification « terminé » d’un agent montre sa dernière réponse, et non l’avant-dernière.
- La mise à jour intégrée à l’app télécharge à nouveau.

## 0.15.13 — 2026-11-11

### Nouveautés

- Un réglage pour masquer complètement le rail en mode agents (désactivé par défaut).

### Améliorations

- Les tuiles de la grille gardent chaque session à sa taille réelle et la montrent réduite, si bien qu’entrer dans la grille ne comprime plus la sortie de Claude Code dans une colonne étroite (réglage : Les tuiles gardent la taille de la session).
- Les terminaux sont redimensionnés une fois que la fenêtre s’arrête de bouger, et non à chaque largeur intermédiaire.
- La liste des sessions à côté d’une tuile ouverte disparaît : le rail montre à la place ce que fait chaque agent (Réglages → Ce que montre un onglet → Activité de l’agent).
- Le menu Affichage de la grille passe dans la barre de titre.
- Le point d’un agent inactif est plus visible.

### Corrections

- Plus de rafale de notifications d’agents au démarrage de CortX, plus de répétitions pour un agent qui oscille entre deux états, et un tour interrompu n’est plus signalé comme ayant besoin de vous.
- Chaque version a désormais une seule publication avec tous ses téléchargements.

## 0.15.12 — 2026-11-11

### Nouveautés

- Le mode agents, par fenêtre Terminal (le bouton robot ou Ctrl+Shift+G) : une grille de tous les terminaux en tuiles vivantes, un compteur dans la barre de titre et une boîte de réception des agents qui ont besoin de vous, un menu Affichage pour trier, filtrer, grouper par projet et choisir ce que montre une tuile. Désactivé, le Terminal reste le terminal habituel.
- États des agents : au travail, a besoin de vous (une question, un plan ou une demande de permission), terminé mais pas encore vu, et inactif, chacun avec sa propre couleur (personnalisable dans Réglages → Agents). Ils sont lus uniquement depuis les fichiers et la sortie des agents eux-mêmes.
- Des notifications quand un agent a besoin de vous ou a terminé, chacune avec son propre interrupteur.
- Nouvel agent (Ctrl+Shift+A) : un terminal qui lance `claude`, ou une commande de votre choix comme un alias.
- Passez au prochain agent qui a besoin de vous avec Ctrl+Shift+J.
- Ctrl+V avec une image la colle dans Claude Code, et un fichier déposé sur un agent va dans son prompt.
- Les tuiles de la grille prennent le clavier et la souris (un réglage, activé par défaut).
- La CLI peut désormais régler tout ce que peuvent l’app et le serveur MCP : liens, notes et remplacements des outils, détails des apps, scripts de projet (`cortx project script`), arguments des services, paramètres et presets des scripts (`cortx script detect-params`), options des alias, et n’importe quel réglage (`cortx settings set`). Une valeur vide efface un champ.

### Corrections

- Un clic qui redonne le focus à un terminal ne copie plus à nouveau l’ancienne sélection.
- Fermer une fenêtre Terminal détachée la ferme désormais avec ses onglets (en demandant d’abord confirmation si quelque chose tourne).
- Un `cd` vers un autre projet y déplace l’onglet, ainsi que la portée de la fenêtre, y compris avec les chemins de style Git Bash, Cygwin et WSL.

## 0.15.11 — 2026-10-26

### Améliorations

- Windows : un shim d’alias est désormais un petit lanceur `.exe` au lieu d’un script `.cmd`, si bien que les arguments parviennent à l’outil exactement tels que tapés (texte sur plusieurs lignes, `%`, `&`, `^` et `!` compris). Les shims existants sont convertis au premier démarrage de l’app.

## 0.15.10 — 2026-10-02

### Nouveautés

- Les sections de projet du rail du Terminal se réordonnent en faisant glisser leur en-tête ; l’ordre est conservé, partagé par toutes les fenêtres Terminal, et suivi par Ctrl+1…9 et Ctrl+Tab.

### Corrections

- Les chemins de fichiers contenant une espace, et les chemins qu’un programme a coupés sur deux lignes, sont soulignés et s’ouvrent comme un seul lien.

## 0.15.9 — 2026-09-24

### Améliorations

- Un agent au travail affiche un point violet qui pulse et un shell inactif un point gris fixe, au lieu du même vert ; l’état indique « Au travail », chaque point a une infobulle, et le dock n’affiche plus de roue de chargement sans fin pour un agent.

### Corrections

- La fenêtre Terminal ne s’ouvre plus vide quand un niveau de zoom enregistré par une ancienne version est encore stocké.
- macOS : ⌥ tape son caractère dans le prompt universel (par exemple `\` sur les claviers français) et les touches mortes y fonctionnent ; ⌥←/⌥→ se déplacent par mot dans le terminal simple au lieu d’afficher `;3D` / `;3C`.

## 0.15.8 — 2026-09-15

### Corrections

- Une fenêtre Terminal ouverte avec `cortx terminal` restaure ses sessions enregistrées au lieu d’afficher « Terminal introuvable » dans chaque onglet, et deux fenêtres qui se restaurent en même temps ne donnent plus deux shells à un onglet.

## 0.15.7 — 2026-09-14

### Améliorations

- Ouvrir le Terminal fait apparaître toutes les fenêtres Terminal qui contiennent un onglet ; la barre de titre de la première fenêtre indique combien d’autres contiennent des sessions, avec un menu pour en ramener une au premier plan.

### Corrections

- Les compteurs du dock ne comptent que les sessions du dock lui-même.

## 0.15.6 — 2026-09-14

### Nouveautés

- La taille, la position et l’état agrandi de la fenêtre principale et de chaque fenêtre Terminal sont mémorisés d’un lancement à l’autre.

### Améliorations

- Le zoom du terminal est conservé dans les réglages (« Zoom de la fenêtre » dans Réglages → Texte), si bien qu’il est le même dans toutes les versions.
- Un chemin cliqué dans le terminal s’affiche avec des séparateurs cohérents, « Ouvrir » utilise le programme par défaut pour tout ce qui n’est pas du texte, et un exécutable est montré dans son dossier au lieu d’être lancé.

### Corrections

- « Ouvrir le dossier » sur un chemin cliqué fonctionne à nouveau et sélectionne le fichier.

## 0.15.5 — 2026-09-12

### Corrections

- Le menu contextuel d’un onglet ne s’étire plus pour contenir un long chemin de dossier.

## 0.15.4 — 2026-09-12

### Nouveautés

- Theme Studio : créez et modifiez des thèmes de terminal dans l’app, sans toucher au YAML. Partez d’une image (cinq thèmes en sont proposés) ou d’une couleur, voyez un aperçu en direct, et recevez un avertissement pour chaque couleur difficile à lire. Ouvrez-le depuis le sélecteur de thème (Nouveau thème, ou le crayon sur un thème ; les thèmes fournis peuvent être dupliqués).
- Un sélecteur de couleur complet (carré de saturation, curseurs de teinte et d’alpha, pipette), utilisé aussi pour l’accent de l’app et la couleur de sélection du terminal.

### Améliorations

- Le prompt universel renvoie une longue commande à la ligne au lieu de défiler horizontalement, et un clic n’importe où dedans y place le curseur.
- Les thèmes générés à partir d’une image ont toujours des couleurs de texte et d’accent lisibles.

## 0.15.3 — 2026-09-12

### Nouveautés

- Un onglet de terminal suit le projet dans lequel vous faites un `cd` (activé par défaut), et passe dans « Sans projet » en dehors de tout projet. Le menu de l’onglet a un sous-menu Projet pour épingler un onglet à un projet ou le rendre au mode automatique.

### Corrections

- Les raccourcis de la fenêtre Terminal (comme Ctrl+Shift+T et Ctrl+Shift+D) fonctionnent à nouveau pendant la saisie au prompt.
- La carte d’un bloc ne s’arrête plus une ligne avant la fin du bloc.

## 0.15.2 — 2026-09-11

### Nouveautés

- Les secrets sont masqués avant que les commandes ne soient enregistrées dans l’historique (tokens, mots de passe, clés d’API, en-têtes d’autorisation, identifiants dans les URL, clés privées), et un bouton nettoie l’historique déjà enregistré, après un avertissement clair que c’est irréversible.
- Les réglages du terminal montrent les valeurs que vous avez modifiées (un point par réglage, un compte par groupe et par section), et chaque réglage, groupe ou section peut être remis à ses valeurs par défaut, avec une confirmation et une annulation possible.
- Blocs de commande : une carte derrière chaque bloc dans la fenêtre Terminal, un en-tête collant qui montre la commande d’une longue sortie, un bouton pour sauter en bas, et la sélection de plusieurs blocs avec Shift.
- Les complétions du terminal connaissent vos alias CortX : ils sont proposés avec leur expansion, et les options du programme aliasé sont complétés.
- Intégration du shell pour Nushell.
- Une bannière explique quand un shell n’est pas pris en charge par l’intégration du shell et ce qui manque à ce terminal.
- Nouveaux réglages : limite de taille de l’historique, ratio de contraste minimal, mode lecteur d’écran et style du curseur inactif.
- Une règle de vue d’ensemble à côté de la barre de défilement signale les blocs en échec et les résultats de recherche.

### Améliorations

- Nouvelles valeurs par défaut : la ligne de saisie est épinglée en bas, la taille de police est 13 et l’historique de défilement garde 25 000 lignes.
- Les liens s’ouvrent désormais avec Ctrl+clic (Cmd+clic sous macOS), si bien qu’un simple clic sélectionne du texte comme dans n’importe quel terminal ; Ctrl+Alt+clic montre le fichier dans son dossier.
- Les suggestions de police ne listent que des polices qui peuvent fonctionner sur votre système, les polices manquantes sont détectées plus sûrement, et l’avertissement explique comment y remédier.
- Le terminal suit la préférence du système pour la réduction des animations (défilement fluide, cloche, animation de la barre d’outils).
- Les glyphes plus larges que leur cellule, fréquents dans les Nerd Fonts, sont mis à l’échelle pour tenir.
- L’historique des commandes n’est plus vidé quand il atteint sa limite de taille : la moitié la plus ancienne est retirée à la place, et les archives plus anciennes sont relues. Les suggestions restent rapides sur un gros historique.
- L’historique de défilement restauré à la réouverture d’une fenêtre correspond désormais au réglage d’historique de défilement.
- Les boutons de fermeture groupée de la barre latérale ne ferment que les terminaux du dock de cette fenêtre et indiquent ce qu’ils laissent ailleurs.

### Corrections

- Les hyperliens déclarés par les programmes (OSC 8) s’ouvrent dans le navigateur du système au lieu d’afficher une boîte d’avertissement.
- Le menu de complétion n’avait pas de fond.
- Une configuration de lancement écrite sous Windows garde son intégration du shell quand elle est ouverte sous macOS ou Linux.

## 0.15.1 — 2026-09-11

### Nouveautés

- Vue de l’historique des commandes (Ctrl+Shift+H ou la palette) : recherchez dans vos commandes passées et filtrez par projet, dossier, échecs ou durée ; relancez, remettez au prompt ou copiez. La branche git est désormais enregistrée avec chaque commande.
- Avec l’éditeur de saisie activé, Ctrl+R ouvre la vue de l’historique, et les suggestions fantômes et le menu de complétion continuent de fonctionner.
- Cloche du terminal : visuelle (par défaut), sonore ou désactivée.
- Réglage des ligatures de la police (désactivé par défaut).
- Réglage de la taille de l’historique de défilement.
- Barre de recherche : options expression régulière et mot entier.
- L’accès des programmes au presse-papiers (OSC 52) est désormais un réglage, refusé par défaut, avec un avis quand un programme est refusé.
- Ctrl+Tab peut suivre l’ordre des onglets récemment utilisés.
- Les sections de projet du rail se replient d’un clic sur leur en-tête, mémorisé par fenêtre.
- La couleur d’un onglet teinte désormais tout l’onglet (la barre latérale est une option).
- Un panneau au survol des liens montre la cible avec des boutons Ouvrir et Ouvrir le dossier.
- macOS : un réglage pour la touche Option (par défaut, elle tape les caractères de votre disposition, comme `[ ] { } | @ # \ ~`, tandis que Option+B/D/F/V/Backspace continuent de se déplacer par mot).
- Les blocs en échec sont teintés en rouge (un réglage), et le bloc sélectionné est nettement encadré.
- Le dock peut suivre entièrement le thème du terminal (trois modes de thème pour le dock).

### Améliorations

- Les réglages du terminal s’ouvrent par-dessus toute la fenêtre Terminal, et Ctrl+, les affiche ou les masque.
- Les panneaux d’une division s’affichent comme des lignes dans leur onglet, chacun avec son propre bouton de fermeture et son menu.
- Les nouveaux onglets s’ouvrent à côté de l’onglet actif, et fermer un onglet ramène à l’onglet utilisé juste avant.
- L’espacement des blocs est Confortable par défaut, et le modifier s’applique aux terminaux déjà ouverts.
- Les réglages du terminal sont réorganisés, et le terminal externe par défaut est la fenêtre Terminal de CortX sur toutes les plateformes.
- Le champ de police avertit quand la police n’est pas installée et suggère des polices pour votre plateforme.
- La recherche ne fige plus la fenêtre sur une grosse sortie.
- Les services et les scripts trouvent les outils propres au projet (comme `vite` ou `nodemon` dans `node_modules`), et sous macOS et Linux les outils du PATH de votre shell de connexion.
- Les fermetures groupées dans les fenêtres Terminal (« Fermer les autres », « Tout fermer dans le projet ») couvrent toutes les fenêtres Terminal et le signalent avant de fermer.
- Le zoom au pavé tactile est fluide au lieu de procéder par à-coups.

### Corrections

- macOS : Ctrl+V parvient au terminal, si bien que coller des images dans Claude Code fonctionne ; AltGr+V fonctionne sous Windows et Linux.
- La barre d’outils des blocs n’est plus masquée par les prompts à droite ni par les boutons du panneau, et les séparateurs de blocs sont bien placés après les commandes qui se terminent par des lignes vides.
- Cliquer sur un lien fonctionne désormais à chaque fois, et un éditeur manquant est signalé au lieu d’échouer en silence.
- Le panneau des liens ne disparaît plus quand le pointeur passe dessus.
- Un nouvel onglet n’hérite plus de l’état d’agent d’un terminal qui a été fermé.
- Les badges de numéro des onglets ne restent plus visibles après le relâchement de Ctrl, et le badge 9 est sur le dernier onglet.
- Le sous-menu « Intégration shell ici » s’ouvre à nouveau.
- « Fermer tous les terminaux » du dock ne ferme plus les terminaux des autres fenêtres, « Déplacer vers la fenêtre » ne liste plus les fenêtres vides, et les fenêtres vides ne se rouvrent plus au démarrage.
- Faire glisser un onglet ne l’étire plus.
- Ctrl+R fonctionne dans le dock.
- Un onglet fermé depuis une autre fenêtre ne laisse plus de panneau mort derrière lui.
- L’intégration du shell installée par une ancienne version de CortX n’écrase plus l’actuelle.

## 0.15.0 — 2026-09-05

### Nouveautés

- Blocs de commande : chaque commande et sa sortie forment un bloc avec un séparateur, une barre d’état montrant le code de sortie, et une barre d’outils et un menu au survol pour copier la commande ou la sortie, la relancer, la replier ou défiler jusqu’à ses extrémités. Ctrl+Up/Down saute de bloc en bloc.
- Des complétions plus intelligentes : suggestions classées par fréquence, dossier, projet et succès ; complétion des options et sous-commandes apprises depuis `--help`, des branches git, des scripts de `package.json` et des chemins de fichiers ; un menu de complétion avec Ctrl+Space ; et des suggestions tirées de ce qu’a affiché la dernière commande (comme l’indication set-upstream de git ou un identifiant de reprise de session). Les commandes risquées ne sont jamais suggérées.
- Éditeur de saisie universel (bêta, désactivé par défaut) : tapez votre commande dans un éditeur par-dessus le prompt, et épinglez si vous le souhaitez la ligne de saisie en bas du panneau.
- Détachez un onglet dans sa propre fenêtre Terminal, depuis son menu ou en le faisant glisser hors de la fenêtre.
- Des onglets qui reconnaissent les agents : un onglet où tourne Claude Code prend le nom de sa session, affiche son icône et indique s’il travaille ou vous attend ; un filtre Agents dans le sélecteur de portée n’affiche que ces onglets.
- Choisissez ce que montre un onglet (dossier, commande en cours, état, agent) ; les numéros des onglets apparaissent tant que Ctrl est maintenu.
- Intégration du shell dans les sous-shells (ssh, Docker, WSL…) : une bannière propose de la configurer quand l’un d’eux démarre.
- Images en ligne : les images iTerm2 s’affichent désormais, et les graphiques Kitty sont pris en charge.
- Les chemins de fichiers dans la sortie sont cliquables et s’ouvrent dans votre éditeur à la bonne ligne.
- Fermer un onglet, un panneau ou CortX pendant qu’une commande tourne demande d’abord confirmation en nommant les commandes ; les terminaux occupés sont interrompus et ont le temps de s’arrêter proprement.
- « Tout fermer », « Fermer les autres » et « Tout fermer dans le projet » dans le rail et le menu de l’onglet.
- Copier à la sélection, Shift+Enter (et Ctrl+Enter) pour une nouvelle ligne dans Claude Code, et défilement fluide.
- Les thèmes de terminal peuvent utiliser des fonds en dégradé, les thèmes déposés dans le dossier des thèmes apparaissent sans redémarrage, et le sélecteur de thème est une galerie visuelle avec des onglets Sombre et Clair.
- Les réglages du terminal s’ouvrent dans la fenêtre Terminal (Ctrl+, , bouton de la barre de titre ou palette).

### Améliorations

- Notifications : par défaut, seules les commandes en échec dans un terminal que vous ne voyez pas sont notifiées, les éditeurs, agents et autres programmes de longue durée sont mis en sourdine (liste modifiable), et chaque commande n’est notifiée qu’une fois.
- Les blocs de commande sont plus espacés (espacement Confortable) et leurs séparateurs plus nets.
- Un onglet contenant une division montre ses panneaux en groupe dans le rail et la barre d’onglets.
- Un onglet qu’on fait glisser reste visible par-dessus les autres fenêtres Terminal, et les séparateurs des divisions sont plus fins.
- Le sélecteur de thème a un bouton « Dossier des thèmes » au lieu de Supprimer.
- Démarrer CortX n’ouvre plus le Terminal et ne lance plus ses shells ; les sessions reviennent quand vous ouvrez le Terminal.
- Alt+←/→ se déplacent par mot dans une division au lieu de changer de panneau.
- Le groupe d’onglets sans projet s’appelle « Sans projet ».

### Corrections

- Installateur Windows : installer ou désinstaller CortX n’efface plus un long PATH utilisateur.
- Ctrl+V ne colle plus deux fois.
- La sortie de programmes comme fastfetch ne dérive plus vers le haut.
- Le curseur de saisie est visible, et peut être placé en cliquant sur le prompt.
- Les suggestions en ligne utilisent la police du terminal et s’alignent sur le texte.
- Un fichier de thème copié à la main dans le dossier des thèmes se charge désormais.
- Enregistrer les réglages ne perd plus les réglages du terminal que le formulaire n’affiche pas.

## 0.14.3 — 2026-09-03

### Corrections

- Ce que vous tapez apparaît désormais sur la ligne du prompt, et non quelques lignes au-dessus, quand votre profil de shell affiche beaucoup de choses au démarrage ou qu’une session est restaurée.

## 0.14.2 — 2026-09-03

### Corrections

- Windows PowerShell 5.1 n’affiche plus d’erreur à chaque prompt avec l’intégration du shell.

## 0.14.1 — 2026-09-03

### Corrections

- Une valeur de réglage écrite par une version plus récente de CortX n’empêche plus l’app ni la commande `cortx` de démarrer.

## 0.14.0 — 2026-09-03

### Nouveautés

- Agents (bêta) : une nouvelle section qui trouve vos sessions Claude Code et Codex, rattache chacune à son projet CortX, et montre son état, son titre, sa branche, son dernier échange et son ancienneté. Ouvrez une session pour lire sa transcription, la reprendre ou la dupliquer dans votre terminal, l’annoter (nom, tags, statut, épingle, masquage, notes), ou créer un projet à partir de son dossier. Les sessions sont regroupées globalement ou par projet, avec les vues Actives, Récentes et Toutes, et un onglet Agents apparaît dans chaque projet. La CLI gagne `cortx agents list` et `cortx agents show`.
- Un vrai terminal derrière chaque onglet : couleurs, barres de progression, prompts, programmes plein écran et saisie au clavier fonctionnent comme dans un terminal autonome, avec les images en ligne. Un onglet « Nouveau terminal » ouvre un shell interactif dans le dossier du projet, et le shell est configurable.
- Nouvel aspect : une interface repensée avec une nouvelle barre de titre, une barre latérale regroupée en Espace de travail et Bibliothèque avec une arborescence d’activité en direct (repliable avec Ctrl+B et redimensionnable), et le dock des terminaux dans la colonne principale. Un habillage Classic garde l’ancien aspect, et Réglages → Apparence règle le style, la couleur d’accent, l’arrondi des angles et la police.
- Fenêtre Terminal (bêta) : une fenêtre dédiée aux terminaux avec un rail des sessions regroupées par projet (ou une barre d’onglets), une portée globale ou par projet, des onglets avec divisions, sa propre palette de commandes (Ctrl+K) et des raccourcis reconfigurables à la Warp (Réglages → Raccourcis). Ouvrez-la depuis l’app ou avec `cortx terminal [--project]`.
- Intégration du shell : les onglets suivent le dossier courant, montrent quand une commande tourne et comment elle s’est terminée, et une longue commande qui se termine hors de vue envoie une notification. Les commandes sont enregistrées dans un historique qui alimente des suggestions en ligne (→ pour accepter).
- Restauration des sessions : les onglets de terminal reviennent dans leur dernier dossier avec leur historique de défilement.
- Configurations de lancement : enregistrez un ensemble d’onglets et de commandes et lancez-le depuis la page du projet (« Ouvrir une session de dev »), la fenêtre Terminal, la palette ou `cortx terminal --layout <name>` ; modifiez-les dans les réglages, en formulaire ou en YAML.
- Thèmes de terminal (format Warp) : 8 fournis, import d’un fichier ou d’un dossier entier, aperçu en direct, thèmes clair et sombre distincts, fonds d’écran avec opacité, flou, ajustement et atténuation, transparence de la fenêtre avec les effets acrylic, mica ou vibrancy, et réglages du curseur et des marges.
- Terminal : barre de recherche, agrandir le panneau, rouvrir l’onglet fermé, dupliquer l’onglet, renommer, épingler et colorer les onglets, réordonner les onglets par glisser-déposer, copier le chemin et ouvrir dans l’Explorateur, coller le chemin d’un fichier en le déposant, zoom avec Ctrl+molette et Ctrl+=/−/0 (mémorisé), et une fine barre de défilement.
- « CortX Terminal » est disponible comme terminal externe.
- Nouveaux réglages du texte du terminal : moteur de rendu, police, taille, graisse, espacement des lettres, hauteur de ligne et couleur de sélection.

### Améliorations

- Les réglages sont organisés en onglets avec un champ de recherche, et chaque modification est enregistrée automatiquement.
- La boîte de dialogue « arrêt des services » ne s’affiche que quand des processus sont réellement en cours d’arrêt.
- La barre latérale ne répète plus le logo et le nom déjà présents dans la barre de titre.

### Corrections

- La dernière ligne d’un panneau de terminal n’est plus coupée.
- Les fonds d’écran du terminal ne disparaissent plus, et les suggestions en ligne apparaissent au curseur.
- Les terminaux lancés depuis CortX n’affichent plus d’avertissement de session imbriquée dans Claude Code.

## 0.13.0 — 2026-08-10

### Nouveautés

- Favoris : ajoutez une étoile à n’importe quel projet, script, outil, app ou alias. Les favoris passent en premier dans chaque liste et dans la palette de commandes, et chaque vue a un filtre Favoris.
- Utilitaires : une nouvelle section d’outils du quotidien, accessible aussi depuis la palette de commandes :
  - générateur d’ID et de secrets (UUID, ULID, nano IDs, mots de passe, formats personnalisés) ;
  - convertisseur de casse et slugify, testeur de regex, comparaison de texte, convertisseur de couleurs et générateur de palettes ;
  - redimensionnement et conversion d’images, compression, jeu d’icônes, suppression des métadonnées, recadrage, et un générateur de QR codes ;
  - archives ZIP (intégré) et archives 7z, tar et gzip avec mot de passe via 7-Zip ;
  - compression de PDF (qpdf et Ghostscript) et outils vidéo (ffmpeg).
- Des fichiers peuvent être glissés-déposés sur chaque utilitaire.

### Améliorations

- Le dossier de travail d’un script est désormais facultatif pour le lancer, avec un bouton pour utiliser le dossier propre du script.

### Corrections

- Vider un champ de statut retire désormais réellement le statut.

## 0.12.1 — 2026-08-09

### Corrections

- PowerShell : un alias dont la commande commence par un chemin entre guillemets ne casse plus tous les alias.

## 0.12.0 — 2026-08-08

### Corrections

- Les scripts dont le chemin contient des espaces s’exécutent désormais correctement, y compris pour la détection des paramètres et les arguments supplémentaires.

## 0.11.4 — 2026-06-13

### Corrections

- Windows : ouvrir les réglages ne fait plus clignoter une fenêtre de console et ne fige plus l’app.

## 0.11.3 — 2026-06-13

### Améliorations

- `cortx alias get` et `cortx alias list` indiquent si un alias a un shim, et `cortx docs` explique quand en activer un.

## 0.11.2 — 2026-06-13

### Nouveautés

- Shims d’alias : un alias peut devenir un vrai fichier lanceur, pour être appelé depuis n’importe quel programme (agents IA, tâches planifiées, shells non interactifs), et pas seulement depuis votre shell. Activez-le alias par alias dans l’app, la CLI (`--shim`, `cortx shim`) ou le serveur MCP ; Réglages → Shims d’alias ajoute le dossier des shims à votre PATH en un clic.

## 0.11.1 — 2026-05-28

### Améliorations

- CLI : `cortx script create/update` peut définir le chemin du fichier et la couleur d’un script, et `cortx service update` peut modifier les modes, les presets d’arguments, le port, la couleur et les variables d’environnement.

## 0.11.0 — 2026-05-23

### Nouveautés

- CLI : démarrer, arrêter et suivre des processus : `cortx service start/stop/status/logs`, `cortx project run/stop/status/logs`, `cortx run --detach`, `cortx stop`, `cortx logs` et `cortx ps`.
- L’app, la CLI, le TUI et le serveur MCP voient désormais les mêmes processus en cours : un service démarré dans l’un peut être listé, suivi et arrêté depuis un autre, et le démarrer deux fois est refusé.
- `cortx mcp serve` démarre le serveur MCP.
- CLI : filtres `--name` et `--path` sur les commandes de liste.
- CLI : les erreurs comportent des suggestions « Did you mean…? », et sont en JSON structuré avec des codes stables quand `--json` est utilisé.

### Améliorations

- `cortx project list --json` renvoie une liste compacte par défaut ; ajoutez `--include` pour obtenir les services, les scripts et les fichiers d’environnement.
- `cortx --help` oriente les agents IA vers `cortx docs`, et `cortx` sans terminal affiche cette indication au lieu de rester bloqué.
- Les valeurs des variables d’environnement des fichiers `.env` sont masquées dans la sortie de la CLI, les résultats MCP et les exports.

### Corrections

- La sortie de la CLI ne contient plus de codes de couleur quand elle est redirigée ou capturée (`NO_COLOR` et `--no-color` sont respectés).

## 0.10.0 — 2026-05-17

### Nouveautés

- Palette de commandes (Ctrl+K / Cmd+K) : trouvez les apps, outils, projets, services, scripts et la config shell, et agissez dessus. Chaque entrée a une action principale et des raccourcis secondaires (ouvrir dans CortX, ouvrir le dossier, ouvrir dans VS Code, ouvrir la config, ouvrir le site web) listés dans un panneau d’actions, et `@tools`, `@apps`… limitent la recherche à une catégorie.
- Un raccourci global (Ctrl+Shift+Space par défaut, modifiable dans les réglages) ouvre CortX et sa palette depuis n’importe où.
- Icône dans la zone de notification : fermer la fenêtre réduit CortX dans la zone de notification pour que les services continuent de tourner ; la zone de notification et le menu de la barre de titre proposent « Quitter CortX ».
- TUI : ouvrez l’emplacement d’installation, le site web ou la config d’un outil, lancez des apps, et ouvrez un projet pour démarrer et arrêter ses services et suivre leur sortie.
- Les services affichent chaque port sur lequel ils écoutent, détecté auprès du système au lieu d’être deviné d’après leurs journaux.

### Améliorations

- Les noms, chemins et descriptions longs ne poussent plus les boutons hors de l’écran ; ils sont raccourcis, avec une infobulle.
- Le TUI est lisible sur les thèmes de terminal clairs.
- La section « Projets récents » de la barre latérale et les groupes de scripts inutilisés sont retirés.

### Corrections

- Le port d’un service peut être effacé.
- Les boutons en double dans les panneaux de terminal sont retirés.
- Correction de compilation sous Linux.

## 0.9.0 — 2026-05-04

### Nouveautés

- CortX est disponible sous macOS (Apple Silicon et Intel) et Linux, en plus de Windows.
- Sous macOS, l’analyse des outils trouve aussi les formules et casks Homebrew.

## 0.8.5 — 2026-04-18

### Nouveautés

- `cortx docs` affiche la documentation complète de la CLI, écrite pour les agents IA.

## 0.8.4 — 2026-03-22

### Nouveautés

- Une CLI complète : créer, lire, modifier et supprimer tout (scripts, projets, services, outils, alias, apps, tags, statuts, réglages), plus l’export, l’import et la sauvegarde, avec une option globale `--json`, la recherche par nom ou par id, et une confirmation avant suppression (`--yes` pour la passer).

## 0.8.3 — 2026-03-20

### Nouveautés

- Les entrées de la config shell ont un ordre d’exécution, pour contrôler où elles apparaissent dans `cortx init` (par exemple pour qu’un hook de prompt ne soit pas écrasé).

## 0.8.2 — 2026-03-16

### Nouveautés

- Export et import complets des projets, scripts, outils, apps, config shell, tags, statuts et réglages, avec un aperçu pour choisir quoi importer.
- Sauvegarde Git : définissez un dépôt dans les réglages, puis sauvegardez et poussez toutes vos données en un clic.

### Améliorations

- Les réglages ont une barre d’enregistrement fixe.

## 0.8.1 — 2026-03-15

### Améliorations

- « Alias » devient « Config shell », avec une icône par type.
- Les scripts, outils, apps et la config shell peuvent être triés par nom ou par date de création, et les projets filtrés par statut.
- Les longues commandes sont raccourcies dans les cartes d’alias.
- Le serveur MCP peut définir les chemins de config des outils et des apps.

### Corrections

- Le serveur MCP utilise des noms de statut avec les bonnes majuscules.

## 0.8.0 — 2026-03-14

### Nouveautés

- Trois types d’alias (fonction, script et init), du code de configuration et de script par shell, et des alias liés à un outil, affichés sur la page de l’outil.

### Corrections

- Les longues commandes d’alias ne débordent plus.

## 0.7.0 — 2026-03-12

### Nouveautés

- Apps : enregistrez des applications de bureau avec leur exécutable, leurs arguments de lancement et leurs chemins de config, et lancez-les depuis CortX.
- Des statuts personnalisés en couleur pour les projets, scripts, alias et outils, avec le tri des projets par statut.
- Les projets peuvent avoir un lien vers leur documentation.
- TUI : onglets Projects et Apps.
- Le serveur MCP et l’export/import couvrent les apps et les statuts.

### Corrections

- Choisir une catégorie ou un statut dans un formulaire ne ferme plus la boîte de dialogue.

## 0.6.0 — 2026-03-11

### Nouveautés

- Alias shell : définissez vos alias une fois et utilisez-les dans tous les shells, depuis l’app, la CLI (`cortx alias`, `cortx init`), le TUI et le serveur MCP, avec les instructions de configuration dans les réglages.

## 0.5.2 — 2026-03-11

### Nouveautés

- L’app, le TUI et le serveur MCP restent synchronisés : une modification faite dans l’un apparaît aussitôt dans les autres.
- Le serveur MCP est installé avec l’app.

## 0.5.1 — 2026-03-10

### Nouveautés

- Un serveur MCP donne aux assistants IA accès à tout CortX : scripts, projets, services, outils, tags, processus, découverte et réglages.
- Des tags avec nom, couleur et ordre remplacent les dossiers et les catégories, pour les projets comme pour les scripts et les outils ; gérez-les dans les réglages.
- Analysez les outils installés via Scoop et Chocolatey et choisissez lesquels importer.
- CLI : `cortx scripts`, `cortx tools` et `cortx tools --scan` ; le TUI a des onglets Scripts et Tools, des tags en couleur et un filtre par tag.

### Améliorations

- « Dashboard » devient « Projets ».

## 0.5.0 — 2026-02-27

### Nouveautés

- Outils : gardez la trace de vos outils CLI, configs et composants d’environnement, avec les chemins de config (à ouvrir dans VS Code ou l’explorateur de fichiers), l’emplacement d’installation, le site web et le lien vers la documentation.
- Vues en cartes, en liste et compacte pour les projets, scripts et outils, mémorisées d’une session à l’autre.

## 0.4.4 — 2026-02-15

### Corrections

- TUI : Space et Enter activent et désactivent correctement les paramètres dans le formulaire d’exécution.

## 0.4.3 — 2026-02-15

### Nouveautés

- Les paramètres des scripts peuvent prendre plusieurs valeurs, détectées depuis l’aide du script.

### Corrections

- Les valeurs de paramètres contenant des caractères spéciaux (JSON, espaces) sont transmises aux scripts exactement telles que tapées, dans l’app, le TUI et la CLI.
- Les valeurs par défaut des paramètres sont correctement lues depuis l’aide d’un script.

## 0.4.2 — 2026-02-15

### Corrections

- La détection des paramètres d’un script depuis son `--help` est instantanée au lieu de prendre plusieurs secondes.

## 0.4.1 — 2026-02-15

### Nouveautés

- La commande utilisée pour lancer chaque type de script peut être définie par extension de fichier dans les réglages (par exemple `uv run` pour `.py`).

### Corrections

- Les scripts avec des métadonnées de dépendances en ligne reçoivent leur vraie description.

## 0.4.0 — 2026-02-14

### Nouveautés

- Scripts globaux : enregistrez des scripts avec des paramètres (détectés depuis leur aide), des presets et un historique d’exécution, organisés dans des dossiers en couleur et repliables.
- Une app de terminal (TUI) et un outil en ligne de commande `cortx`, installés avec l’app et ajoutés à votre PATH.

### Corrections

- Corrections de compilation pour les installateurs Windows.

## 0.3.0 — 2025-12-17

### Nouveautés

- Divisez le panneau de terminal en plusieurs panneaux.
- Les services peuvent avoir plusieurs modes et presets d’arguments.
- La barre latérale peut être redimensionnée.

### Corrections

- Le terminal ne casse plus sur une très longue sortie ou des erreurs.

## 0.2.0 — 2025-12-16

### Nouveautés

- Scripts de projet : ajoutez des scripts à un projet et lancez-les dans le panneau de terminal.
- Fichiers d’environnement : trouvez les fichiers `.env` d’un projet, affichez leurs variables et comparez-les.

### Corrections

- Fermer l’app après l’arrêt des services fonctionne de façon fiable.

## 0.1.0 — 2025-12-15

### Nouveautés

- Première version de CortX : regroupez vos services en projets et démarrez-les un par un ou tous à la fois.
- Un panneau de terminal intégré avec un onglet par service, des liens cliquables, le défilement automatique et la détection des ports.
- Les commandes des services dans la barre latérale, avec des indicateurs d’état.
- Ouvrez un projet dans VS Code ou l’explorateur de fichiers, et copiez la commande d’un service.
- Mises à jour automatiques.
