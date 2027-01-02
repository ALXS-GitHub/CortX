# Guide de CortX

CortX est le point d’attache de votre travail de développement en local. Il réunit vos **projets** (avec leurs services, leurs scripts et leurs fichiers d’environnement), vos **scripts**, vos **outils**, vos **apps** et vos **alias shell**, les lance dans de vrais terminaux, et vous offre une véritable **app Terminal** avec onglets, divisions, thèmes et une prise en charge complète des agents de code : CortX voit chaque session Claude Code et Codex de votre machine, et peut faire tourner Claude Code soit dans sa propre interface terminal, soit sous forme de conversation.

Ce guide passe en revue chaque écran et chaque réglage. Utilisez le champ de recherche à gauche pour trouver un mot n’importe où dans le guide. Les raccourcis sont indiqués pour Windows et Linux : sur macOS, lisez ⌘ partout où il est écrit `Ctrl`.

## Prise en main

### La fenêtre principale

La fenêtre principale se compose de trois parties :

- **La barre latérale**, à gauche, en deux groupes :
  - **Espace de travail** : **Projets**, **Scripts**, **Agents** (bêta) et **Terminal**, qui ouvre la fenêtre séparée de l’app Terminal.
  - **Bibliothèque** : **Outils**, **Apps**, **Config shell**, **Utilitaires** et **Écran**.
  - En bas : **Réglages** (sa liste de pages se termine par **Guide et nouveautés**, qui ouvre ce guide), un bouton qui fait défiler les modes de couleur (clair, sombre, système), et le bouton qui replie la barre latérale en une colonne d’icônes (`Ctrl+B`).
  - Quand quelque chose tourne, une liste d’activité apparaît dans la barre latérale : les services et les scripts de chaque projet, et vos scripts globaux, chacun avec ses boutons de démarrage, d’arrêt et de fermeture, plus des boutons **Tout démarrer**, **Tout arrêter** et **Tout fermer** par groupe.
- **L’écran**, au milieu : la vue choisie dans la barre latérale.
- **Le dock des terminaux**, en bas : les terminaux des services et des scripts lancés depuis l’app, et les shells que vous y ouvrez (voir *Le dock des terminaux*).

La barre du haut contient le bouton de la **palette de commandes** (`Ctrl+K`) et le **menu de l’application** (Palette de commandes, Masquer dans la barre d’état, Quitter CortX).

### La palette de commandes

Appuyez sur `Ctrl+K` n’importe où dans la fenêtre principale, ou sur le **raccourci global** depuis n’importe où sur votre ordinateur (`Ctrl+Shift+Space` par défaut, `⌘+Shift+Space` sur macOS ; modifiable dans **Réglages > Général**). La palette cherche dans tout ce que CortX connaît :

- **Navigation** : Aller aux projets, aux scripts, aux outils, aux utilitaires, à Écran, aux agents, à la config shell, aux apps, aux réglages, aux infos.
- **Projets**, **Services**, **Scripts**, **Outils**, **Apps**, entrées de **Config shell**, **Utilitaires** et sessions d’**Agents**.

Tapez `@` suivi du nom d’une catégorie pour ne chercher que dans celle-ci, par exemple `@outils yazi`, `@apps` ou `@services api` (le nom anglais de la catégorie fonctionne aussi : `@tools`). La recherche est stricte : un mot correspond d’abord au début d’un nom, puis au début de n’importe lequel de ses mots, puis à n’importe quelle partie du nom.

`Enter` exécute l’action principale de l’élément sélectionné (démarrer un service, lancer un script, ouvrir une app, ouvrir un projet…). Beaucoup d’éléments ont d’autres actions : appuyez de nouveau sur `Ctrl+K` pour les afficher, ou utilisez directement leurs raccourcis :

| Raccourci | Action |
| --- | --- |
| `Enter` | Action principale |
| `Ctrl+Enter` | Ouvrir dans CortX |
| `Ctrl+O` | Ouvrir le dossier (ou l’emplacement d’installation d’un outil) |
| `Ctrl+Shift+C` | Ouvrir dans VS Code |
| `Ctrl+,` | Ouvrir le chemin de config |
| `Ctrl+H` | Ouvrir le site web |
| `Ctrl+K` | Afficher ou masquer les actions de l’élément sélectionné |
| `Esc` | Fermer |

### La zone de notification et la fermeture de l’app

Fermer la fenêtre principale ne quitte pas CortX : l’app se range dans la **zone de notification du système** (le bouton de fermeture s’intitule **Masquer dans la barre d’état**). Un clic sur l’icône affiche ou masque la fenêtre, et son menu propose **Afficher CortX**, **Ouvrir la palette de commandes** et **Quitter CortX**.

Pour quitter, utilisez **Quitter CortX** dans le menu de l’application ou dans celui de l’icône. Si une commande tourne encore dans un terminal et que **Demander avant de fermer un terminal occupé** est activé, CortX liste ce qui serait arrêté et vous demande d’abord confirmation (**Laisser tourner** ou **Quitter quand même**). CortX arrête ensuite les processus qu’il a lancés et affiche **Fermeture de CortX** pendant ce temps.

### Mises à jour

CortX vérifie au démarrage s’il existe une nouvelle version et la propose dans une boîte de dialogue avec ses notes de version (**Plus tard** ou installer). Vous pouvez aussi vérifier à la demande dans **Réglages > Général > Mises à jour** : **Rechercher des mises à jour**, puis **Télécharger et installer**. CortX redémarre tout seul une fois la mise à jour installée.

### L’intégration du shell en une minute

Chaque shell ouvert par CortX (PowerShell, bash, zsh, fish et nushell) reçoit automatiquement l’**intégration du shell** de CortX. Grâce à elle, le shell signale son dossier courant, la commande qui s’exécute et son code de sortie. Les titres d’onglets, les blocs de commande, les suggestions, les notifications, l’historique des commandes et l’éditeur de saisie universel en dépendent tous. Elle est activée par défaut (**Réglages > Terminal > Shell et sessions > Intégration du shell**).

Pour charger aussi vos **alias CortX** dans vos propres shells (en dehors de CortX), ajoutez une ligne au profil de votre shell : voir *Config shell (alias)*.

### Tailles et zooms

Chaque partie de CortX a une **taille** (un réglage, conservé) et un **zoom** (un ajustement rapide par-dessus, ramené à 100 % de la taille avec `Ctrl+0`) ; l’un ne modifie jamais l’autre, et la taille d’une partie ne change pas celle des autres :

- **L’interface de la fenêtre principale** (menus, listes, réglages, barres du dock) : **Réglages > Apparence > Taille de l’interface** (80–150 %), zoom avec `Ctrl+=` / `Ctrl+-` / `Ctrl+0`.
- **L’interface des fenêtres Terminal** (rail, onglets, barres, panneaux), indépendamment de celle de la fenêtre principale : **Réglages > Terminal > Thème et fenêtre > Taille de l’interface**, zoom avec les commandes **Interface : zoom avant / Interface : zoom arrière / Interface : réinitialiser le zoom** de la palette.
- **Les terminaux** : leur taille de police (**Réglages > Terminal > Texte**), et le zoom de la fenêtre Terminal (`Ctrl+=` / `Ctrl+-` / `Ctrl+0`, `Ctrl+molette`).
- **La vue agent (mode GUI)** : **Réglages > Agents > Vue agent > Taille**, et le zoom de chaque panneau (`Ctrl+=` / `Ctrl+-` / `Ctrl+0` dans la conversation).

## Projets

Un **projet** est un dossier sur le disque, avec ce que vous y lancez : des **services** (commandes qui tournent en continu), des **scripts** (commandes ponctuelles), des **fichiers d’environnement**, et les **sessions d’agents** qui y ont tourné.

**Icônes** : les projets, scripts, outils et apps peuvent avoir une icône. Cliquez sur le carré à côté du nom dans le formulaire, puis choisissez une image (un fichier, collée avec Ctrl+V ou déposée sur le carré), un emoji, ou l’un des logos trouvés dans le dossier du projet. **Retirer l’icône** revient à l’aspect par défaut.

### La liste des projets

**Projets**, dans la barre latérale, affiche chaque projet sous forme de carte, de ligne de liste ou de ligne compacte (le sélecteur de vue en haut à droite). La barre d’outils propose :

- un champ de recherche,
- un filtre de statut et un tri (**Utilisés récemment**, **Nom**, **Date de création**, **Statut**),
- **Favoris**, pour n’afficher que les projets étoilés,
- des pastilles de tags pour filtrer par tag (cliquez-en plusieurs ; **Effacer** réinitialise).

Un point vert sur un projet indique que certains de ses services tournent. Le menu de chaque carte propose **Ouvrir dans VSCode**, **Ouvrir le dossier**, **Modifier le projet** et **Supprimer le projet**.

### Créer un projet

Cliquez sur **Ajouter un projet** et remplissez :

- **Nom du projet** et **Chemin du projet** (le dossier racine ; **Parcourir** permet de le choisir),
- **Description**, **Statut** (texte libre, coloré selon vos définitions de statuts), **URL de la toolbox** (un lien de documentation ; un chemin commençant par `/` est ajouté à l’URL de base de **Réglages > Général > Documentation de la boîte à outils**),
- **Tags** (tapez, puis appuyez sur `Enter` ou `,`).

### La page d’un projet

L’en-tête affiche le nom, le statut et le chemin du projet, avec :

- l’étoile (favori),
- **VSCode** (ouvre le dossier dans VS Code) et le bouton de dossier (l’ouvre dans votre gestionnaire de fichiers),
- **Ouvrir une session de dev** : lance la configuration de lancement du projet (voir *Configurations de lancement*). S’il y en a plusieurs, c’est un menu (avec **Gérer…**) ; s’il n’y en a aucune, il ouvre un terminal à la racine du projet,
- **Tout démarrer** / **Tout arrêter**. Quand des services ont des modes ou des presets d’arguments, la flèche à côté de **Tout démarrer** vous permet de choisir un **Mode** et un **Preset** pour tous à la fois,
- le menu : **Modifier le projet**, **Ouvrir la page de la toolbox**, **Supprimer le projet**.

En dessous se trouvent quatre onglets : **Services**, **Environnement**, **Scripts** et **Agents**.

### Services

Un **service** est une commande qui tourne en continu : un serveur de dev, une API, un watcher. **Ajouter un service** demande :

- **Nom du service** et une **Couleur**,
- **Dossier de travail**, relatif à la racine du projet (`.` pour la racine),
- **Commande par défaut** (par exemple `npm run dev`),
- **Port** (facultatif),
- **Modes** (facultatif) : des commandes alternatives nommées, comme `dev` et `prod`. Étoilez-en un pour en faire le mode par défaut ; la commande par défaut vient alors de lui,
- **Arguments supplémentaires** (facultatif), toujours ajoutés à la fin,
- **Presets d’arguments** (facultatif) : des jeux d’arguments nommés (`--config demo.toml`), dont un étoilé comme preset par défaut.

Chaque ligne de service affiche son état (arrêté, en démarrage, en cours, en erreur), le mode et le preset actifs, et les ports sur lesquels CortX l’a détecté en écoute. Ses boutons :

- **Démarrer** (avec les valeurs par défaut), ou la flèche à côté pour choisir un mode et un preset,
- **Arrêter** : CortX envoie d’abord `Ctrl+C` pour que les serveurs de dev s’arrêtent proprement, puis termine ce qui reste,
- **Afficher le terminal**, **Copier la commande de lancement**, **Ouvrir dans un terminal externe** (le programme défini dans **Réglages > Terminal > Terminal externe**),
- le menu : **Modifier le service**, **Supprimer le service**.

Les services et les scripts s’ouvrent par défaut dans le dock ; **Réglages > Terminal > Shell et sessions > Les services et scripts s’ouvrent dans** permet de les envoyer plutôt dans la fenêtre Terminal.

### Environnement

CortX trouve tout seul les fichiers `.env` de l’arborescence du projet (**Réanalyser** relance la recherche) et vous pouvez en ajouter à la main avec **Ajouter un fichier**. Chaque fichier est une carte qui indique sa variante (Base, Local, Dev, Prod, Test, Staging, Exemple, Autre), son nombre de variables et, le cas échéant, le service auquel il est lié. Sur une carte, vous pouvez :

- basculer entre les variables analysées et le contenu brut,
- copier tout le contenu, exporter le fichier, l’actualiser ou le retirer du suivi,
- copier une clé ou une valeur ; les valeurs sont masquées jusqu’à ce que vous cliquiez sur l’œil.

Quand le projet a un `.env.example`, CortX le compare au fichier de base et liste les clés **manquantes** dans celui-ci et celles **en trop**.

### Scripts du projet

L’onglet **Scripts** contient les commandes ponctuelles du projet (build, tests, déploiement). Chacune a un nom, une description, une **Commande**, un **Chemin du script** et un **Dossier de travail** facultatifs, une couleur, et des **Services liés** (pour mémoire). Lancez-la, arrêtez-la ou consultez sa sortie ; la ligne indique si elle est en cours, terminée ou en échec.

### Agents d’un projet

L’onglet **Agents** liste les sessions Claude Code et Codex qui ont tourné dans le dossier de ce projet, comme dans la vue *Agents*.

## Scripts

**Scripts** contient vos **scripts globaux** : des commandes que vous lancez souvent, sans lien avec un projet (un nettoyage, un déploiement, un outil CLI avec ses options).

### La liste des scripts

La liste offre la même recherche, le même filtre de statut, le même tri, les mêmes favoris, pastilles de tags et vues carte / liste / compacte que les projets. Chaque script indique s’il est en cours, terminé ou en échec, avec des boutons **Lancer** et **Arrêter**.

- **Ajouter un script** demande un **Nom**, une **Description**, une **Commande**, un **Fichier du script** facultatif, **S’exécute dans** (son propre dossier, utilisé par défaut : vide, c’est le dossier du fichier du script), des **Variables d’environnement** (`KEY=value`, une par ligne — un jeton de bot, un niveau de log — en plus de l’environnement de votre shell), des **Tags**, un **Statut** et une **Couleur**. Dans la commande, `{{SCRIPT_FILE}}` désigne le fichier du script (`python {{SCRIPT_FILE}} --verbose`). Vider un champ lors d’une modification l’efface.
- **Analyser un dossier** cherche des fichiers de script dans un dossier de votre choix et liste les nouveaux ; cochez ceux à importer. La commande d’un script importé vient de **Réglages > Bibliothèque > Modèles de commande des scripts**, selon l’extension du fichier.

### La page d’un script

La page a quatre onglets :

- **Aperçu** : la façon dont le script est lancé.
- **Paramètres** : les options que prend la commande. **Ajouter un paramètre** à la main (nom, type **Texte**, **Booléen**, **Nombre**, **Liste de choix** ou **Chemin**, options courte et longue, description, valeur par défaut, obligatoire, valeurs attendues, valeurs possibles), ou **Importer depuis --help** : CortX lance le `--help` de la commande et propose ce qu’il y trouve. Les modifications s’enregistrent toutes seules.
- **Presets** : des jeux nommés de valeurs de paramètres (**Production**, **Debug**…). L’un d’eux peut être le preset par défaut.
- **Historique** : chaque exécution, avec sa durée et son code de sortie (**Effacer** le vide).

### Lancer un script

**Lancer** ouvre une boîte de dialogue qui affiche la commande exacte qui sera exécutée et le dossier où elle s’exécutera, mis à jour au fil de vos choix :

- **S’exécute dans** : **le dossier du script** (le sien, sinon celui de son fichier, sinon votre dossier personnel), **le dossier du terminal actif**, le dossier d’un **projet**, ou **un autre dossier** (saisi ou choisi),
- un **preset** pour remplir les paramètres (la flèche de réinitialisation revient aux valeurs par défaut et au preset par défaut), puis chaque paramètre (cochez-le pour l’inclure) : un interrupteur, un choix, un nombre, un chemin (avec un bouton pour parcourir), du texte,
- des **Arguments supplémentaires** ajoutés à la commande, découpés comme le ferait un shell.

Ce qui empêcherait l’exécution s’affiche en rouge, et **Lancer** attend que ce soit corrigé : un paramètre obligatoire laissé vide, un nombre qui n’en est pas un, une valeur absente de sa liste, un dossier qui n’existe pas. La boîte de dialogue s’ouvre sur la dernière exécution du script — depuis l’app, la TUI ou `cortx run` : elles la partagent —, sinon sur ses valeurs par défaut et son preset par défaut. **Lancer** dans la palette de commandes (sans la boîte de dialogue) et le redémarrage du terminal d’un script terminé répètent cette dernière exécution.

L’exécution s’ouvre dans un terminal, comme pour un service. Un script reçoit l’environnement de votre shell (le `PATH` défini par votre `~/.zshrc` ou votre `~/.bashrc`, avec pyenv, nvm et consorts ; les variables que vous y exportez), même quand CortX a été lancé depuis le Dock ou le menu Démarrer, puis ses propres variables d’environnement.

## Agents

**Agents** (bêta) liste les sessions d’agents de code trouvées sur votre machine : les sessions **Claude Code** de son dossier de configuration (`~/.claude`) et les fils **Codex** de son dossier (`~/.codex`). CortX se contente de lire ces dossiers ; il n’y écrit jamais.

### La liste des sessions

- Les sessions **En cours** viennent en premier. Les autres sont regroupées par projet (ou par dossier quand aucun projet ne correspond), chaque groupe pouvant être replié.
- Le point indique l’état : au travail, en attente de votre prochain prompt, arrêtée.
- La recherche porte sur les titres, les dossiers et votre dernier prompt.
- **Récentes** affiche les sessions des derniers jours (7 par défaut, voir **Réglages > Agents > Sessions terminées affichées**) ; **Toutes** les affiche toutes. Le bouton d’actualisation relance l’analyse.

Cliquez sur une session pour l’ouvrir dans la fenêtre Terminal : si elle tourne déjà dans un terminal CortX, ce terminal passe au premier plan ; sinon, CortX la reprend dans un nouvel onglet, dans le mode défini par **Réglages > Agents > Nouvel agent > S’ouvre en**.

Le menu d’une session propose :

- **Ouvrir en mode GUI** (Claude Code uniquement) et **Ouvrir dans le terminal**,
- **Renommer**, **Épingler** / **Désépingler**,
- **Copier la commande de reprise**, **Ouvrir le dossier**,
- **Masquer** : la session quitte la liste (la commande `cortx agents list --all` de la CLI la liste toujours).

Depuis un onglet de terminal où tourne un agent, **Ouvrir dans Agents** dans le menu de l’onglet mène à sa session ici.

## Outils

**Outils** est un registre des outils en ligne de commande que vous avez installés (git, ripgrep, starship…), avec leur emplacement et celui de leur configuration.

- **Ajouter un outil** : **Nom**, **Description**, **Statut**, **Couleur**, **Remplacé par** (un autre outil, pour un outil obsolète), **Tags** ; **Installation** : **Méthode d’installation** (scoop, cargo, winget…), **Version**, **Emplacement d’installation**, **URL du site** ; **Chemins de configuration** (un libellé et un fichier ou un dossier chacun) ; **Documentation** : **URL Toolbox** et **Notes**.
- **Détecter les outils installés** trouve les outils installés par Scoop, Chocolatey (Windows) ou Homebrew (macOS) et vous permet d’importer les nouveaux.
- La page d’un outil affiche ses informations, avec des boutons pour ouvrir l’emplacement d’installation (dans VS Code ou le gestionnaire de fichiers), le site web et la page de la toolbox ; ses chemins de configuration, chacun ouvrable ; **Init du shell** : les alias liés à cet outil (vous pouvez en créer un d’ici) ; et ses notes.

La liste offre la même recherche, les mêmes filtres, favoris, tags et vues que les autres listes.

## Apps

**Apps** est le même genre de registre, pour les applications de bureau (un navigateur, Figma, Obsidian…).

- **Ajouter une app** : **Nom**, **Description**, **Statut**, **Couleur**, **Tags** ; **Lancement** : **Chemin de l’exécutable**, **Arguments de lancement**, **Version**, **URL du site** ; **Chemins de configuration** ; **URL Toolbox** et **Notes**.
- La page d’une app propose un bouton **Lancer**, ses informations, ses chemins de configuration et ses notes.
- Dans la palette de commandes, `Enter` sur une app la lance.

## Config shell (alias)

**Config shell** contient vos raccourcis de shell, générés dans chaque shell qui charge `cortx init`. Il en existe trois types :

- **Fonction** : enveloppe une commande dans une fonction shell ; les arguments sont transmis. `gs` pour `git status`.
- **Script** : du code brut par shell (PowerShell, Bash, Zsh, Fish), injecté tel quel, pour un contrôle total.
- **Init** : une commande dont la sortie est évaluée, comme `zoxide init` ou `starship init`.

Chaque entrée a aussi un **Code de préparation** facultatif par shell (exécuté avant la définition, par exemple pour supprimer un alias intégré), une **Description**, un **Outil lié** (elle apparaît alors sur la page de l’outil), un **Ordre d’exécution** (les plus petits passent en premier dans le script généré ; les vides passent après les entrées ordonnées), un **Statut** et des **Tags**. La page de détail affiche la commande (avec un bouton de copie), le code de chaque shell et les informations.

### Charger vos alias dans un shell

**Réglages > Shell et alias > Profil du shell** donne la ligne à ajouter à votre profil, pour chaque shell :

| Shell | À ajouter à | Ligne |
| --- | --- | --- |
| PowerShell | `$PROFILE` | `cortx init powershell \| Out-String \| Invoke-Expression` |
| Bash | `~/.bashrc` | `eval "$(cortx init bash)"` |
| Zsh | `~/.zshrc` | `eval "$(cortx init zsh)"` |
| Fish | `~/.config/fish/config.fish` | `cortx init fish \| source` |

**Script généré > Afficher** montre ce qu’exécute cette ligne. Les nouveaux alias sont disponibles dans les shells ouverts après le changement.

### Appelables de partout (shims)

Un alias ordinaire n’existe que dans un shell qui a exécuté `cortx init` : un agent, une tâche planifiée ou un shell non interactif ne peut donc pas l’appeler. Activez **Appelable de partout (shim)** sur un alias de type **Fonction**, et CortX écrit pour lui un vrai fichier lanceur dans le **dossier des shims**. Une fois ce dossier dans votre PATH, l’alias fonctionne depuis n’importe quel processus.

Dans **Réglages > Shell et alias > Shims d’alias** :

- **Dossier des shims** : vide, c’est le dossier par défaut (`%LOCALAPPDATA%\CortX\bin` sous Windows, `~/.local/share/CortX/bin` ailleurs),
- **Dans votre PATH** : indique s’il y est ; **Ajouter au PATH** l’y ajoute une fois pour toutes. Redémarrez ensuite vos terminaux et vos agents ; activer ou désactiver un shim devient alors immédiat.

C’est ainsi qu’un alias comme `cc` (pour `claude` avec vos options préférées) devient utilisable par les agents que lance CortX.

## Utilitaires

Les **Utilitaires** sont de petits outils hors ligne : rien n’est envoyé en ligne, rien ne passe par un convertisseur sur le web, et aucun n’a besoin d’un programme à vous. Cherchez-les par nom ou par mot-clé. Ils sont regroupés ainsi :

- **Texte et données** : **Casse et slug** (camelCase, snake_case, kebab-case, Title Case, slug d’URL), **Testeur de regex** (correspondances en direct, groupes de capture, aperçu du remplacement), **Comparaison de textes** (côte à côte ou en ligne, par ligne, par mot ou par caractère), **Encoder / décoder** (Base64, URL, entités HTML, hex, séquences Unicode, dans les deux sens ; et un décodeur de JWT qui montre ses dates et s’il a expiré, sans vérifier la signature).
- **Couleur** : **Convertisseur de couleurs** (hex, rgb, hsl, hsv, oklch, contraste WCAG, gamme de teintes ; sa pipette est la Pipette de couleur de l’écran), **Générateur de palettes** (à partir d’une couleur de base ou extraite d’une image, exportable).
- **Image** : **Générateur d’icônes** (un favicon.ico et toutes les tailles de PNG dont a besoin une app web ou Tauri), **Compression d’images** (selon une qualité ou une taille cible, avec les tailles avant/après), **Recadrer et pivoter**, **Redimensionner et convertir** (PNG, JPEG, WebP, un fichier ou un lot), **Supprimer les métadonnées** (EXIF, GPS et le reste, sans recompresser).
- **Média** : **Vidéo** : un GIF à partir d’un extrait, découper, extraire le son (MP3, M4A, WAV, OGG, FLAC), compresser ou convertir (MP4, WebM, MOV, MKV). Elle utilise ffmpeg : celui de votre PATH si vous l’avez, sinon CortX télécharge sa propre copie en un clic (environ 60 Mo, à supprimer depuis la même page).
- **Fichiers** : **Archives** : compresser des fichiers et des dossiers en ZIP, 7z ou TAR (gz, xz, zst), avec un mot de passe AES-256 pour le ZIP et le 7z, ou voir le contenu d’une archive et l’extraire. **Renommage en lot** : renommer beaucoup de fichiers d’un coup — rechercher et remplacer (regex comprises), changer la casse, numéroter avec `${n}` — avec l’aperçu de chaque nouveau nom, les conflits signalés avant tout changement, et l’annulation du dernier lot. **Compression de PDF** : sans perte, **Équilibrée** (images vers 150 dpi) ou **Forte** (vers 100 dpi) ; le texte, les formulaires et les liens restent tels quels, les schémas et captures restent nets, et un résultat qui n’est pas plus petit n’est pas gardé.
- **Dev** : **Générateur d’ID et de secrets** (UUID, ULID, nano IDs, mots de passe, clés d’API), **Générateur de QR codes** (URL, réseau Wi-Fi, carte de contact ; PNG ou SVG), **Hash et somme de contrôle** (MD5, SHA-1, SHA-256/384/512, CRC32 d’un texte ou de fichiers ; collez la valeur attendue pour la vérifier), **Formateur JSON** (formater, minifier, trier les clés, la position exacte d’une erreur, une vue en arbre ; commentaires et virgules finales sur demande), **Convertisseur d’horodatage** (un timestamp Unix ou une date dans tous les formats courants, le temps relatif et un autre fuseau horaire).

Chaque utilitaire de fichiers suit la même disposition : les options courantes à gauche (les plus rares sous **Avancé**), les fichiers et le bouton principal à droite, puis le résultat, avec **Afficher dans le dossier**.

## Écran

Ce qui marche par-dessus l’écran, quelle que soit l’application : les outils d’écran, et sous Windows les **Curseurs**.

### Outils d’écran

Six outils marchent par-dessus n’importe quelle application, sur l’écran sous le pointeur. Ouvrez-en un depuis sa page dans **Écran** (**Ouvrir maintenant**), avec son raccourci de n’importe où, même quand CortX est en arrière-plan, ou depuis la palette de commandes (`Entrée` ouvre l’outil, `Ctrl+Entrée` sa page) :

| Outil | Raccourci par défaut | Ce qu’il fait |
| --- | --- | --- |
| **Stylo d’écran** | `Ctrl+Alt+Maj+D` | Dessiner sur l’écran |
| **Pipette de couleur** | `Ctrl+Alt+Maj+C` | Copier une couleur de l’écran |
| **Règle d’écran** | `Ctrl+Alt+Maj+M` | Mesurer en pixels |
| **Capture de zone** | `Ctrl+Alt+Maj+S` | Copier ou enregistrer une partie de l’écran |
| **Extraction de texte** | `Ctrl+Alt+Maj+T` | Copier le texte d’une partie de l’écran |
| **Zoom de présentation** | `Ctrl+Alt+Maj+Z` | Agrandir l’écran et dessiner dessus |

Pas besoin de retenir les raccourcis : ouvrez la palette de commandes, de n’importe où avec son raccourci global (`Ctrl+Maj+Espace`), tapez quelques lettres (`zoom`, `texte`, `couleur`…) et appuyez sur `Entrée`. Si CortX n’était affiché que pour la palette, il s’efface et l’outil s’ouvre par-dessus l’application où vous étiez.

(`Cmd` au lieu de `Ctrl` sur Mac.) Changez un raccourci sur la page de l’outil : cliquez dans le champ et appuyez sur les nouvelles touches, ou videz-le pour n’en avoir aucun. Si une autre application utilise déjà une combinaison, la page le signale. Chaque page liste aussi les touches de l’outil et ses options.

- **Stylo d’écran** : stylo, surligneur, laser (son encre s’efface au bout d’un moment), trait, flèche, rectangle, ellipse et texte, en 8 couleurs ou n’importe quelle autre, 4 épaisseurs ; une gomme qui retire des traits entiers ; annuler et rétablir ; un tableau blanc ou noir par-dessus l’écran. La pression d’un stylet est prise en compte. En **mode souris** (`M`, ou `Échap`), vos clics passent aux applications et le dessin reste au-dessus ; appuyez de nouveau sur le raccourci du stylo pour passer du dessin à la souris. `Ctrl+C` copie l’écran avec le dessin, `Ctrl+S` l’enregistre. La barre d’outils se déplace (par sa poignée) ou se replie. Fermer le stylo efface le dessin.
- **Pipette de couleur** : une loupe suit le pointeur ; cliquez pour copier la couleur (HEX, RGB, HSL, HSV ou OKLCH, `Tab` pour changer), `Maj`+clic pour copier et continuer, les flèches avancent d’un pixel, la molette zoome. La page garde vos couleurs récentes.
- **Règle d’écran** : mesure l’espace entre les bords autour du pointeur (dans les deux sens, à l’horizontale seulement ou à la verticale seulement), ou la taille d’un cadre que vous tracez. Un clic garde la mesure et la copie (`300 × 140`).
- **Capture de zone** : tracez une zone, puis déplacez-la ou redimensionnez-la par ses poignées ; copiez-la, enregistrez-la en PNG, ou les deux. `Entrée` fait ce que vous avez choisi sur la page (tout l’écran si rien n’est choisi). Les captures sont enregistrées dans `Images/CortX`, sauf si vous choisissez un autre dossier.
- **Extraction de texte** : tracez une zone sur un texte qu’on ne peut pas sélectionner (une image, une vidéo, un PDF scanné, une boîte de dialogue) ; il est lu et copié aussitôt. La carte affiche le texte pour corriger un mot, ou joindre les lignes en un seul paragraphe, puis `Entrée` le recopie et ferme. L’outil utilise la reconnaissance de texte du système, sur votre ordinateur : l’OCR de Windows (dans les langues de votre profil Windows), Vision d’Apple sur Mac ; sous Linux, Tesseract s’il est installé (`sudo apt install tesseract-ocr`, avec un pack de langue comme `tesseract-ocr-fra`). La page garde vos textes récents.
- **Zoom de présentation** : l’écran agrandi autour du pointeur, qui le suit, pour une présentation ou un partage d’écran. La molette (ou `+` et `-`) zoome de 1× à 12× ; un clic ou `Espace` fige la vue pour dessiner dessus (`R` `Y` `G` `B` `W` `K` choisissent l’encre, `Ctrl+Z` annule, `E` efface), et `Espace` de nouveau suit le pointeur. `H` masque sa barre, `Échap` ferme. La page règle le zoom de départ et la couleur de l’encre.

Chaque outil travaille **en direct**, par-dessus l’écran qui continue de vivre (une vidéo tourne toujours), ou **figé**, sur une image de l’écran prise à l’ouverture. Le stylo, la pipette et la règle sont en direct par défaut ; la capture, l’extraction de texte et le zoom sont figés. La page de l’outil règle ce choix, et `F` bascule pendant que l’outil est ouvert, pour cette fois seulement. Dans la règle et le zoom aussi, `M` est un mode souris : vos clics vont aux applications derrière, et le raccourci de l’outil ou sa barre y met fin. Sous Windows, une pipette, une règle ou un zoom en direct n’apparaît pas dans les partages et enregistrements d’écran : pour présenter avec le zoom, laissez-le figé.

Sur macOS, les outils qui lisent l’écran (tous sauf le stylo, à moins de figer ou de copier l’écran avec lui) ont besoin de l’autorisation **Enregistrement de l’écran** (Réglages Système › Confidentialité et sécurité) : après l’avoir activée, quittez CortX et relancez-le, macOS ne l’applique qu’à ce moment-là. Les outils s’affichent aussi par-dessus une application en plein écran, et quand vous en fermez un, l’application où vous étiez reprend la main. Sous Linux, ils ont besoin d’une session X11 (Wayland n’est pas encore pris en charge), et la pipette, la règle et le zoom y sont toujours figés.

### Curseurs (Windows)

**Pointeurs** change ce que Windows affiche pour chacun de ses 17 pointeurs.

- Cliquez sur un **jeu** pour le choisir pour tous, et sur sa variante : couleur, clair ou sombre. **Appliquer** dessine les pointeurs et les donne à Windows, pour votre compte seulement ; pas besoin d’être administrateur. Ils restent après un redémarrage, et quand CortX est fermé.
- **Taille** vaut pour tous, de 24 à 96 pixels ; l’échelle de votre écran s’y ajoute. Elle remplace la taille du pointeur des réglages d’accessibilité de Windows.
- **Un par un** : pour chaque pointeur, un autre jeu, une autre taille, ou un fichier à vous. **Celui d’avant** laisse ce pointeur comme il était avant CortX.
- **Importer des fichiers** ou **un dossier** ajoute des pointeurs téléchargés (`.cur`, `.ani`). Ce à quoi chacun sert est lu dans le `.inf` du pack, ou d’après les noms (`Link Select.cur`, `aero_busy.ani`…). Ils sont copiés dans le dossier de CortX ; l’installateur du pack n’est jamais lancé.
- **Mes pointeurs d’avant** remet ceux que vous aviez avant le premier **Appliquer**.

**Lapin et effets** dessine autour du pointeur. Le lapin le suit à la traîne, du côté d’où il vient ; repassez sur lui pour le caresser, cliquez et il saute, arrêtez-vous quelques secondes et il s’endort. **Ruban**, **Étincelles**, **Ondes** et **Élastique** peuvent être actifs ensemble, avec ou sans le lapin. **Élastique** déforme le pointeur lui-même : il s’étire dans les gestes rapides, puis rebondit quand il s’arrête ; pendant ce temps, le compagnon le dessine à la place de Windows. Quand vous visez lentement, c’est le pointeur normal.

C’est un petit programme à part, le compagnon, qui les dessine : il démarre avec Windows, n’a pas besoin que CortX soit ouvert, et CortX le met à jour. C’est toujours Windows qui déplace le pointeur : il n’est pas plus lent. La page montre ce que le compagnon consomme. Il s’efface quand une application remplit l’écran (vous pouvez le désactiver), et n’est pas dessiné sur l’écran de verrouillage. Son icône près de l’horloge propose **Pause** et **Quitter** ; le désactiver dans CortX le retire aussi du démarrage de Windows. Désinstaller CortX l’enlève également.

## Le dock des terminaux

Le dock est le panneau de terminaux en bas de la fenêtre principale. Il contient les terminaux de ce que vous lancez depuis l’app (services et scripts, sauf si vous les envoyez dans la fenêtre Terminal) et les shells que vous y ouvrez.

- **Redimensionnez-le** en faisant glisser son bord supérieur ; **Réduire** le replie en une fine barre (cliquez sur la barre pour le rouvrir).
- **Nouveau terminal** (le `+`) ouvre un shell dans le projet de l’onglet actif, sinon dans le projet sélectionné dans la barre latérale, sinon dans votre dossier personnel.
- **Onglets** : chacun affiche son type, son nom, une roue de chargement pendant qu’une commande tourne, les ports détectés d’un service, et une pastille de résultat (ok ou code de sortie) pour une commande qui s’est terminée pendant que vous regardiez ailleurs. Faites glisser les onglets pour les réordonner ; faites glisser un onglet vers le bord gauche ou droit d’un panneau pour ouvrir un nouveau panneau à côté ; faites glisser le séparateur entre deux panneaux pour les redimensionner.
- **Masquer l’onglet** (l’œil sur un onglet) le retire de la vue sans arrêter le processus ; le bouton **Terminaux masqués** le fait revenir.
- **Effacer la sortie**, **Arrêter le service** / **Arrêter le script** / **Tuer le shell** pour l’onglet actif, **Fermer tous les terminaux** (demande d’abord confirmation quand des commandes tournent encore).

Le dock et la fenêtre Terminal sont séparés : chacun a ses propres terminaux. La saisie, le copier et le coller fonctionnent de la même façon dans les deux (voir *Saisir, copier et coller*), tout comme le prompt d’agent (`Ctrl+G`). Les raccourcis clavier du tableau des raccourcis, la vue agent et la barre de recherche appartiennent à la fenêtre Terminal.

**Réglages > Terminal > Thème et fenêtre > Dans le dock, les couleurs du thème** détermine dans quelle mesure le dock reprend le thème du terminal : **Nulle part** (les couleurs de l’app), **Les terminaux seulement**, ou **Tout le dock**.

## L’app Terminal

L’app Terminal est une fenêtre séparée, pour le vrai travail en terminal. Ouvrez-la avec **Terminal** dans la barre latérale de la fenêtre principale, ou lancez `cortx terminal` depuis n’importe quel shell (cela démarre CortX si besoin). Sa barre de titre contient :

- le **sélecteur de portée**, au milieu,
- **Autres fenêtres** (quand d’autres fenêtres Terminal contiennent des sessions),
- le bouton **Mode agents**, et en mode agents le compteur d’agents et les commandes de la grille,
- la **palette de commandes** (`Ctrl+K`), **Réglages du terminal** (`Ctrl+,`) et **Ouvrir CortX** (affiche la fenêtre principale).

### Fenêtres et restauration des sessions

- Fermer la fenêtre Terminal **ne fait que la masquer** : ses shells continuent de tourner, et elle revient telle que vous l’avez laissée.
- Quand CortX redémarre, la fenêtre Terminal se rouvre avec les mêmes onglets et les mêmes divisions, chaque shell dans le dossier où il se trouvait, avec la fin de sa sortie précédente au-dessus d’un trait « session restaurée ». Rien n’est relancé. Les services et les scripts apparaissent comme terminés, avec un bouton **Redémarrer**. (**Réglages > Terminal > Shell et sessions** : **Restaurer les sessions au démarrage**, **Restaurer l’historique de défilement**, **Lignes rejouées au démarrage**.)
- Quand le dernier onglet de la portée se ferme, un nouveau shell s’ouvre aussitôt.

### Fenêtres détachées

Vous pouvez avoir plusieurs fenêtres Terminal (« Terminal 2 », « Terminal 3 »…) :

- faites glisser un onglet hors de la fenêtre et déposez-le sur le bureau, ou utilisez **Déplacer vers une nouvelle fenêtre** dans son menu,
- **Déplacer vers la fenêtre** envoie un onglet dans une autre fenêtre Terminal existante ; faire glisser un onglet sur une autre fenêtre fonctionne aussi.

Déplacer un onglet ne touche jamais au shell : il est seulement affiché ailleurs. Une fenêtre détachée se ferme quand son dernier onglet la quitte ; la fermer avec sa croix ferme aussi ses onglets (avec une confirmation si une commande tourne). Ouvrir le Terminal fait réapparaître toutes les fenêtres qui contiennent encore des onglets, et **Autres fenêtres**, dans la barre de titre de la première fenêtre, les liste.

### Onglets et divisions

- `Ctrl+Shift+T` ouvre un **nouveau terminal** dans la portée actuelle, dans le dossier du panneau actif.
- `Ctrl+Shift+D` **divise à droite**, `Ctrl+Shift+E` **divise vers le bas**. Faites glisser un séparateur pour redimensionner ; `Ctrl+Alt+flèches` déplacent le focus d’un panneau à l’autre, `Ctrl+Alt+Shift+flèches` redimensionnent le panneau actif, `Ctrl+Shift+Enter` l’agrandit (et restaure la disposition).
- Au survol, chaque panneau affiche des boutons flottants en haut à droite : **Claude ici, en mode GUI** (ou **Continuer en mode GUI** quand Claude y tourne), **Diviser à droite**, **Diviser en bas**, **Agrandir le panneau**, **Fermer**.
- `Ctrl+Shift+W` ferme le panneau actif ; fermer le dernier panneau ferme l’onglet. `Ctrl+Shift+O` **rouvre le dernier onglet fermé** (même projet, même titre, même couleur et mêmes divisions, avec de nouveaux shells dans leurs derniers dossiers).
- `Ctrl+Tab` / `Ctrl+Shift+Tab` passent à l’onglet suivant / précédent ; `Ctrl+1` à `Ctrl+8` mènent à l’onglet correspondant et `Ctrl+9` au dernier. Tant que `Ctrl` est enfoncé, les onglets affichent leur numéro.
- Une division apparaît dans la liste des onglets comme un groupe de ses panneaux.
- Quand un service ou un script est terminé, son panneau indique **Processus terminé** avec son code de sortie, un bouton **Redémarrer** et **Fermer**.

Faites un clic droit sur un onglet (ou cliquez sur son menu) pour :

- **Renommer** (`Ctrl+Shift+R`, ou double-cliquez sur l’onglet), **Épingler** / **Désépingler**, **Dupliquer l’onglet**,
- **Ouvrir dans Agents**, quand une session d’agent y tourne,
- **Intégration shell ici** : tape l’intégration CortX dans un shell lancé à l’intérieur de celui-ci (ssh, docker, un simple `bash`) ; choisissez son shell (bash, zsh, fish, PowerShell). Ne le faites qu’à un prompt de shell. Quand CortX repère un tel sous-shell, un bandeau propose la même chose.
- **Projet** : le groupe du rail où se trouve l’onglet. **Automatique** suit le dossier du shell ; choisir un projet (ou **Sans projet**) l’y épingle.
- **Déplacer vers une nouvelle fenêtre**, **Déplacer vers la fenêtre**,
- **Copier le chemin** et **Ouvrir dans l’Explorateur** (le dossier de travail),
- **Couleur** : une teinte pour l’onglet,
- **Fermer**, **Fermer les autres** (les onglets épinglés restent), **Tout fermer dans** le projet de l’onglet.

Les fermetures groupées (**Fermer les autres**, **Tout fermer dans…**) touchent les onglets de la portée actuelle dans toutes les fenêtres Terminal, et le signalent avant d’agir.

### Le rail des sessions et les portées

Par défaut, les onglets se trouvent dans le **rail des sessions**, à gauche (ou dans une **barre d’onglets** en haut : **Réglages > Terminal > Onglets > Onglets de la fenêtre Terminal**). `Ctrl+B` replie ou déplie le rail.

- Les onglets sont regroupés par **projet**, ceux qui n’ont pas de projet sous **Sans projet**. Repliez un groupe par son en-tête (un en-tête replié reste visible quand un onglet qu’il contient a besoin de vous) ; faites glisser l’en-tête d’un groupe pour réordonner les groupes ; faites glisser les onglets pour les réordonner au sein d’un groupe. Les onglets épinglés viennent en premier.
- Clic droit sur un onglet › **Couleur** : aucune, la palette (celle du thème ou celle de CortX), les couleurs que vous avez ajoutées, et **+** pour n’importe quelle couleur (conservée parmi les vôtres).
- Chaque onglet affiche son titre et, selon **Réglages > Terminal > Onglets > Ce que montre un onglet** : le dossier, la commande en cours, l’état (roue de chargement, pastille de fin, point d’exécution), l’agent détecté et ce qu’il est en train de faire, une barre de couleur, et son numéro.
- Avec **Les onglets suivent le dossier de travail** activé, un `cd` dans le dossier d’un autre projet déplace l’onglet dans le groupe de ce projet (un onglet que vous avez placé vous-même reste où il est).
- Dans la barre du haut, un clic du milieu ferme un onglet.

Le **sélecteur de portée**, dans la barre de titre, détermine les onglets que la fenêtre affiche :

- **Global** : tous les terminaux,
- **Agents** (quand un agent tourne) : seulement les sessions où tourne un agent,
- un **projet** : seulement ses onglets. Les projets qui ont des onglets ouverts apparaissent sous forme de pastilles ; le menu `…` propose un champ de recherche (tapez, puis `Enter` pour le premier résultat) et liste les projets **Actifs** (ceux qui ont des onglets, avec leur nombre), puis les **Autres projets**.

Les nouveaux terminaux s’ouvrent dans le projet de la portée ; choisir un projet qui n’a pas encore d’onglet y ouvre un shell. Fermer le dernier onglet de la portée d’un projet ramène la fenêtre sur **Global**. `cortx terminal --project <name>` ouvre la fenêtre limitée à un projet.

### La palette de commandes

`Ctrl+K` (ou `Ctrl+Shift+P`) ouvre la palette de la fenêtre Terminal :

- **Terminal** : Nouveau terminal, Diviser à droite, Diviser en bas, Agrandir le panneau / Restaurer la disposition, Rechercher dans le terminal, Effacer le terminal, Renommer l’onglet, Dupliquer l’onglet, Copier le chemin, Ouvrir dans l’Explorateur, Fermer ce panneau, Rouvrir l’onglet fermé, Zoom avant / arrière / Réinitialiser le zoom, **Historique des commandes…**, Afficher ou masquer le rail des sessions, **Mode agents (grille)**, **Nouvel agent**, **Claude ici, en mode GUI (ou retour au terminal)**, **Prochain agent qui vous attend**.
- **Onglets** : aller à n’importe quel onglet de la fenêtre.
- **Configurations de lancement** : **Enregistrer ces onglets comme configuration de lancement…**, et **Lancer** chacune de celles enregistrées.
- **Portée** : Global ou n’importe quel projet.
- **Fenêtre** : **Ouvrir le sélecteur de thème**, **Réglages du terminal…** (`Ctrl+,`), **Ouvrir CortX**.

Chaque entrée affiche son raccourci actuel.

### Saisir, copier et coller

Le terminal est un vrai terminal (couleurs, barres de progression, prompts et programmes plein écran fonctionnent tous) :

- **Copier à la sélection** est activé par défaut : une sélection à la souris (un glisser, un double ou un triple clic) part dans le presse-papiers dès que vous relâchez le bouton — dans les terminaux et dans la conversation de la vue agent (pas dans sa zone de saisie). Un clic qui ne fait que ramener la fenêtre au premier plan ne copie rien. `Ctrl+C` reste alors l’interruption dont vos programmes (et Claude Code) ont besoin ; `Ctrl+Shift+C` copie. Avec la copie à la sélection désactivée, `Ctrl+C` sur une sélection la copie.
- `Ctrl+V` ou `Ctrl+Shift+V` colle. Le **clic droit** copie la sélection s’il y en a une, sinon il colle.
- Coller une image sans texte la transmet à Claude Code (il lit lui-même le presse-papiers).
- **Déposez des fichiers** sur un panneau : leurs chemins sont tapés dans ce terminal, entre guillemets si nécessaire.
- `Shift+Enter` envoie une nouvelle ligne (`ESC` + `Enter`, ce que lie le `/terminal-setup` de Claude Code, et une nouvelle ligne dans zsh et fish). **Réglages > Terminal > Clavier et souris** permet de lui faire envoyer un simple `Enter`.
- Sur macOS, **⌥ comme touche Meta** ne prend par défaut que les touches de mot (⌥B, ⌥F, ⌥D, ⌥V, ⌥⌫), pour que `[ ] { } | @` restent saisissables sur les claviers français, suisses et autres.

### Liens et chemins de fichiers

- Les URL et les chemins de fichiers qui existent sur le disque (`src/main.rs:42:7`, `C:\dev\build.log`, `./scripts/build.ts`) sont soulignés au survol. **`Ctrl+clic`** les ouvre : une URL dans votre navigateur, une page web (`.html`, `.htm`, `.svg`) comme une page dans votre navigateur, un fichier texte dans votre éditeur à la ligne indiquée par la sortie, tout autre fichier avec son programme par défaut, un dossier dans le gestionnaire de fichiers. **`Ctrl+Alt+clic`** affiche plutôt le fichier dans son dossier.
- Un simple clic n’ouvre jamais rien : il place le curseur et sélectionne du texte.
- Survoler un lien affiche sa cible avec les boutons **Ouvrir** et **Ouvrir le dossier** (**Afficher la cible d’un lien au survol**) ; une page web a aussi **Code**, sa source dans votre éditeur.

### Blocs de commande

Avec l’intégration du shell, chaque commande et sa sortie forment un **bloc** (**Réglages > Terminal > Blocs**) :

- **Disposition en blocs** (par défaut) transforme chaque commande terminée en un bloc de la page, avec de vrais espacements, des replis et la sélection native, comme dans Warp. Un programme plein écran garde tout le panneau.
- **Superposés** dessine les blocs par-dessus le terminal, si bien qu’aucune ligne ne bouge : un séparateur en haut de chaque bloc, une barre de **gouttière** colorée par bloc (verte ou rouge selon le code de sortie), une légère teinte rouge sur les blocs en échec, un fond derrière chaque bloc (fenêtre Terminal uniquement), la commande **épinglée en haut** pendant que vous faites défiler sa sortie (cliquez dessus pour y revenir), et un bouton **aller à la fin** sur les longues sorties.
- **Désactivés** garde un simple historique de défilement.

Ce que vous pouvez faire avec les blocs :

- `Ctrl+↑` / `Ctrl+↓` sautent d’un prompt à l’autre et sélectionnent le bloc correspondant ; `Shift` avec les mêmes touches étend la sélection.
- Quand vous avez remonté un terminal (la conversation d’un agent dans l’interface propre de Claude Code, une longue sortie), une flèche ronde **↓** en bas du panneau vous ramène à la dernière sortie.
- Cliquez sur une barre de gouttière pour sélectionner un bloc, double-cliquez pour le replier, `Shift+clic` pour étendre la sélection, clic droit pour le menu.
- Survoler un bloc affiche une petite barre d’outils ; son `⋯` ouvre le menu complet : **Copier la commande**, **Copier la sortie**, **Copier la commande et la sortie** (`Ctrl+Shift+C` sur un bloc sélectionné), **Copier en Markdown**, **Relancer**, **Remettre dans le prompt**, **Replier la sortie** / **Déplier la sortie**, **Sélectionner le bloc**, **Aller en haut du bloc**, **Aller en bas du bloc**.

### Suggestions et complétion

- **Texte fantôme** : pendant que vous tapez, CortX suggère la fin de la ligne d’après votre historique de commandes, en grisé après le curseur. `→` l’accepte, `Ctrl+→` en accepte un mot, `Esc` le masque jusqu’à la touche suivante. Il suggère aussi ce que la sortie de la dernière commande vous invitait à lancer (un `git push --set-upstream…`, un `claude --resume <id>`). Il n’apparaît que lorsqu’il est suffisamment sûr de lui (**Ne suggérer qu’en cas de certitude** : seulement si c’est certain, équilibré, ou proposer plus souvent).
- **Menu de complétion** : `Ctrl+Space` (ou `Tab`, au choix dans **Réglages > Terminal > Saisie et complétion**) liste tous les candidats : l’historique, les sous-commandes et les options apprises depuis le `--help` d’un programme, les branches git, les scripts de `package.json`, les chemins de fichiers. `↑`/`↓` pour se déplacer, `Enter`/`Tab` pour accepter, `Esc` pour fermer.
- La prédiction propre à PowerShell est désactivée dans CortX, pour que les deux ne se concurrencent pas.

### L’éditeur de saisie universel

L’**Éditeur de saisie universel** (bêta, désactivé par défaut ; **Réglages > Terminal > Saisie et complétion > Ligne de saisie**) vous permet de taper vos commandes dans un éditeur CortX plutôt que dans l’éditeur de ligne du shell :

- les accents et les touches mortes se comportent bien, et un collage sur plusieurs lignes ne s’exécute jamais par accident ; toute la ligne part au shell d’un coup sur `Enter`,
- le texte fantôme (`→`) et le menu de complétion (`Ctrl+Space`) y fonctionnent,
- `Ctrl+R` ouvre l’*historique des commandes* pour choisir une commande, qui remplace votre ligne,
- `Cmd+A` sur Mac, `Ctrl+A` sur Windows sélectionne la commande tapée (jamais l’invite) : `Suppr`, la frappe ou un collage la remplacent alors. Sous Linux, `Ctrl+A` reste le début de ligne, comme dans le shell,
- avec **Rendre au shell les touches inconnues** activé, `Tab`, `Ctrl+R`, `↑` et `↓` passent votre ligne au shell, pour que sa propre complétion et sa propre recherche fonctionnent toujours.

Il n’apparaît qu’à un prompt annoncé par le shell : via `ssh`, dans un REPL ou dans un programme plein écran, le terminal se comporte comme d’habitude. **Position de la ligne de saisie** garde la ligne que vous tapez épinglée en bas du panneau (par défaut) ou la fait suivre la sortie.

### Historique des commandes

Chaque commande lancée dans un terminal CortX est enregistrée avec la date et l’heure, le dossier, le projet, la branche git, son code de sortie et sa durée. `Ctrl+Shift+H` (ou **Historique des commandes…** dans la palette) ouvre la vue de l’historique :

- recherche (chaque mot doit figurer), filtre par **projet** et par **dossier**, **Échecs seulement**, **Plus de** tant de secondes, **Effacer** les filtres,
- colonnes : Commande, Dossier, Projet, Branche, Durée, Sortie, Quand,
- `↑`/`↓` pour se déplacer, `Enter` remet la commande au prompt, `Ctrl+Enter` l’exécute,
- chaque ligne propose les actions des blocs (copier, relancer, remettre dans le prompt), plus **Copier le dossier** et **Ouvrir le dossier**.

Depuis l’éditeur de saisie universel, `Ctrl+R` ouvre la même vue en mode « choix ».

**Réglages > Terminal > Historique** définit la **Taille maximale** du fichier (10 Mo par défaut ; au-delà, le fichier garde sa moitié la plus récente) et **Masquer les secrets** : ce qui ressemble à un jeton, un mot de passe ou une clé d’API est remplacé par des points avant d’être écrit (activé par défaut). **Masquer maintenant…** applique une fois le même filtre à l’historique déjà sur le disque ; c’est irréversible.

### Rechercher, effacer et zoomer

- `Ctrl+Shift+F` ouvre la **barre de recherche** sur le panneau actif : **Respecter la casse**, **Mot entier**, **Expression régulière**, `Enter` / `Shift+Enter` pour le résultat suivant / précédent, `Esc` pour fermer.
- `Ctrl+Shift+L` efface le terminal.
- `Ctrl+=` / `Ctrl+-` / `Ctrl+0` font un zoom avant, un zoom arrière ou réinitialisent le zoom de tous les terminaux de la fenêtre. `Ctrl+molette` fait de même. (Dans un panneau en mode GUI, ils ne zooment que cette conversation.)

### Images dans le terminal

Les programmes peuvent afficher des images dans le terminal avec les protocoles graphiques **Sixel**, **iTerm2** (`imgcat`) et **Kitty**. Les graphismes Kitty peuvent être désactivés dans **Réglages > Terminal > Clavier et souris > Ce que les programmes peuvent faire**, avec l’**Accès au presse-papiers (OSC 52)** : refusé par défaut, **Écriture seule** suffit pour tmux et neovim.

### Notifications

CortX vous prévient quand une commande ou un agent mérite votre attention (**Réglages > Notifications**) :

- **Commandes** : **M’avertir quand** jamais, **une commande échoue** (par défaut), une commande échoue ou dure longtemps (**« Longue » à partir de** 10 secondes par défaut), ou une commande se termine. **Ne jamais avertir pour ces commandes** liste les programmes à ignorer (agents, éditeurs et shells distants, dont le code de sortie indique seulement que vous les avez fermés).
- **Agents** : quand un agent **a besoin de vous** (une question, un plan à approuver, une permission) et quand il **a terminé** (son tour est fini).
- **Affichage** : **Afficher sous forme de** toast dans CortX, de notification système, ou les deux (par défaut : un toast, plus une notification de bureau quand la fenêtre est en arrière-plan) ; **Seulement hors de vue** (rien pour le terminal ou l’agent que vous regardez) ; l’endroit où apparaissent les toasts d’agent (en haut à droite par défaut) ; la matière des **Toasts** (Teinté, Flouté par défaut, Givré ou Uni, avec leur opacité et leur flou).
- **Cloche** : quand un programme fait sonner la cloche, l’ignorer, **faire clignoter le panneau** (par défaut) ou clignoter et biper.

Un toast d’agent a un bouton **Ouvrir** qui fait passer son terminal au premier plan. Les onglets montrent aussi ce qui s’est passé : une roue de chargement pendant qu’une commande tourne, une pastille de résultat pour une commande terminée hors de vue.

### Thèmes et apparence

La fenêtre Terminal porte son thème partout : barre de titre, rail, panneaux, avec un fond d’écran facultatif derrière le tout. Les thèmes utilisent le **format YAML de Warp**, si bien que les thèmes Warp s’importent tels quels. Huit thèmes sont livrés avec CortX : Dark Modern (le thème sombre par défaut), Light Modern (le thème clair par défaut), Dracula, Gruvbox Dark, Halcyon Dark, Halcyon Light, Nord et Solarized Dark.

- **Ouvrir le sélecteur de thème** (palette) ou **Réglages > Terminal > Thème et fenêtre > Choisir un thème…** : recherchez, prévisualisez en direct, choisissez un thème pour le mode sombre et un pour le mode clair. **Importer un fichier…**, **Importer un dossier…** (toute une bibliothèque de thèmes Warp), **Dossier des thèmes** (modifiez, renommez ou supprimez-y des thèmes ; un `.yaml` déposé là apparaît aussitôt), **Nouveau thème…**.
- **Suivre le mode clair / sombre de l’application** : désactivé, le thème du mode sombre est utilisé en permanence.
- **Le studio de thèmes** (**Nouveau thème…**, ou modifier un thème) crée un thème sans toucher au YAML : partez d’**une image** ou de **la couleur de fond** (cinq déclinaisons sont proposées : Sombre, Clair, Vif, Atténué, Contraste élevé, chacune vérifiée pour le contraste), puis ajustez les **couleurs principales** (fond, texte, accent, curseur, sélection), **clair ou sombre**, le **fond d’écran** (opacité, flou, ajustement) et les 16 **couleurs du terminal**. Chaque couleur est vérifiée par rapport à ce sur quoi elle se trouve, et un rapport de lisibilité nomme les problèmes.
  - **Autres couleurs** : le texte sous le curseur, le texte sélectionné, la sélection quand le panneau n’a pas le focus, la barre de défilement, les panneaux et les menus, la barre de titre et le rail, les bordures, le texte secondaire et l’onglet actif. Laissée vide, chacune est déduite des couleurs principales.
  - **Fenêtre (suggestion)** : l’opacité de la fenêtre, l’effet d’arrière-plan, ainsi que la matière, l’opacité et le flou de la barre de titre et du rail que suggère le thème. Chacun est facultatif, et aucun n’est imposé (voir *Aspect de la fenêtre* ci-dessous).
  - **Curseur et marge (suggestion)** : la forme du curseur, son clignotement, le curseur dans un panneau sans le focus et la marge intérieure des terminaux (avec la couleur de **sélection** plus haut). Facultatifs, un par un (voir *Aspect du curseur et de la sélection* ci-dessous).
  - Le **fond d’écran** prend aussi une atténuation, une taille d’image (Mosaïque, Centrer) et une zone, chacune facultative.
  - **Vue agent (suggestion)** : une matière pour n’importe laquelle des surfaces de la vue agent. Facultatif, surface par surface, jamais imposé (voir *Aspect de la vue agent* dans Réglages > Agents).
- **Curseur et sélection** : forme du curseur (barre par défaut, bloc, souligné), clignotement, curseur dans un panneau sans le focus (contour par défaut), marge intérieure, couleur de sélection (vide : celle du thème).
  - **Aspect du curseur et de la sélection** : un thème peut suggérer le curseur, la couleur de sélection et la marge. Cela fonctionne comme *Aspect de la fenêtre* ci-dessous : **Suggestions du thème** (par défaut) applique ce qu’il suggère, verrouillé, et vos réglages pour le reste ; **Mes réglages** utilise toujours les vôtres (une couleur de sélection vide prend alors celle du thème) ; **Utiliser les valeurs du thème** et **Modifier les suggestions** comme pour la fenêtre. Si vous aviez choisi une couleur de sélection avant que ce choix existe, il démarre sur **Mes réglages**, et votre couleur reste.
- **Fenêtre Terminal** : la matière de la **Fenêtre** sur le bureau — **Teinté** (la couleur du thème avec une opacité, le bureau net derrière), **Flouté** (le flou du système : Acrylic ou Mica sous Windows, Vibrancy sur macOS) ou **Uni** — et celle de la **Barre de titre et rail** : Transparent, Teinté, Flouté (par défaut), Givré ou Uni, avec l’opacité et le flou qu’utilise cette matière (voir *Matières* ci-dessous). La **Taille de l’interface** n’appartient qu’à vous : aucun thème ne la change.
  - **Aspect de la fenêtre** : un thème peut *suggérer* des valeurs pour ces réglages. **Suggestions du thème** (par défaut) applique celles qu’il suggère, et vos réglages pour le reste ; **Mes réglages** utilise toujours les vôtres. Changer d’option demande d’abord confirmation, en listant chaque valeur qui change, de l’ancienne à la nouvelle.
  - Tant que les suggestions du thème s’appliquent, ce qu’il suggère est **verrouillé** (son indication le précise) ; ce qu’il ne suggère pas reste à vous et modifiable. Pour changer vous-même une valeur suggérée, choisissez **Mes réglages** : vos propres valeurs y sont, intactes. **Utiliser les valeurs du thème** (dans Mes réglages) copie les suggestions du thème dans vos réglages, après avoir listé ce qui change, avec possibilité d’annuler.
  - **Modifier les suggestions** (dans Suggestions du thème) change ce que suggère le **thème** : les commandes se déverrouillent sur un brouillon, **Enregistrer dans le thème** l’écrit dans le fichier du thème après avoir listé ce qui change, **Annuler** l’abandonne. Vos propres réglages ne sont jamais touchés ; le fichier du thème ne change jamais que par ce biais.
- **Fond d’écran** : opacité, flou, atténuation et **Ajustement** : Couvrir, Contenir, Étirer, Ajuster en largeur, Ajuster en hauteur, Mosaïque ou Centrer. Pour Mosaïque et Centrer, **Taille de l’image** règle la taille de l’image (100 % correspond à sa taille propre sur cet écran). **Zone** : toute la fenêtre (par défaut), ou les panneaux seulement (la barre de titre et le rail gardent la couleur du thème). **Aspect du fond d’écran** fonctionne comme l’aspect de la fenêtre : **Suggestions du thème** utilise les valeurs de fond d’écran du thème (verrouillées, avec **Modifier les suggestions** pour les changer dans le fichier du thème), **Mes réglages** les vôtres (ce que vous n’avez pas défini prend la valeur du thème). Un thème peut tous les définir : opacité, flou, ajustement, atténuation, taille de l’image et zone.
- **Fond d’écran vidéo** : un thème peut jouer une vidéo par-dessus son image (qui lui sert d’affiche et d’aperçu dans le sélecteur). Dans le studio de thèmes, sous Fond d’écran › **Vidéo** : **Choisir une vidéo…** (MP4 ou WebM ; son chemin est gardé relatif au dossier des thèmes ou au dossier de données de CortX quand elle s’y trouve, absolu sinon ; une image de la vidéo devient l’affiche quand le thème n’a pas d’image), ou collez un **lien YouTube** : sa miniature devient l’image, et CortX **télécharge** la vidéo avec **yt-dlp** (récupéré une fois dans son dossier de données, `tools/` ; l’image jusqu’en 1080p) — un badge en bas à droite indique l’avancement. Une **seule** vidéo YouTube est gardée : choisir un thème avec une autre la supprime et télécharge la nouvelle. L’opacité, le flou, l’ajustement, l’atténuation et la zone du fond d’écran s’appliquent à la vidéo comme à une image (Mosaïque la fait couvrir). Elle joue **sans le son** : **Son de la vidéo** (Réglages › Terminal › Thème et fenêtre › Fond d’écran) l’active, avec un volume — une vidéo YouTube télécharge alors aussi son son. Elle se met en pause quand la fenêtre est cachée. Les vidéos YouTube demandent un moteur JavaScript pour yt-dlp : Deno, ou Node ou Bun dans votre PATH.
- **Texte** (**Réglages > Terminal > Texte**) : police (choisissez la version « Nerd Font Mono » d’une Nerd Font), taille, hauteur de ligne, graisse du texte et du gras, espacement des lettres, ligatures, moteur de rendu (**Canvas** par défaut, **GPU**, **Navigateur**), contraste minimal du texte, prise en charge des lecteurs d’écran.

#### Fichiers de thème

Un thème est un fichier YAML dans le **dossier des thèmes** (`terminal/themes/` dans le dossier de données de CortX : `~/Library/Application Support/com.cortx.Cortx/terminal/themes` sur macOS, `%APPDATA%\cortx\Cortx\data\terminal\themes` sous Windows, `~/.local/share/cortx/terminal/themes` sous Linux ; **Dossier des thèmes** l’ouvre). Sa **clé** est le nom du fichier sans `.yaml` ; un fichier enregistré là apparaît aussitôt, et son fond d’écran se place à côté de lui. Le format est celui de Warp, plus un bloc `cortx:` facultatif que Warp ignore :

```yaml
name: Aespa WDA              # shown in the picker; the file name when missing
background: "#713d39"        # or a gradient: { top: "#…", bottom: "#…" }
foreground: "#ffffff"        # the text
accent: "#2dd4bf"            # or a gradient: { left: "#…", right: "#…" }
details: darker              # darker (a dark theme) | lighter (a light one)
background_image:            # optional wallpaper
  path: aespa_wda.jpeg       # next to the yaml, or an absolute path
  opacity: 30                # %
terminal_colors:             # the 16 ANSI colours
  normal: { black: "#…", red: "#…", green: "#…", yellow: "#…", blue: "#…", magenta: "#…", cyan: "#…", white: "#…" }
  bright: { black: "#…", red: "#…", green: "#…", yellow: "#…", blue: "#…", magenta: "#…", cyan: "#…", white: "#…" }
cortx:                       # all optional: what is left out is worked out from the colours above
  cursor: "#2dd4bf"
  cursorText: "#0b0b0b"      # the text under a block cursor
  selection: "#ffffff40"
  selectionText: "#ffffff"
  selectionInactive: "#ffffff20"
  scrollbar: "#ffffff30"
  surface: "#1d1f24"         # panels, menus, cards
  chrome: "#16181c"          # title bar and sessions rail
  border: "#ffffff1f"
  mutedText: "#9aa0a6"       # hints, counts, labels
  tabActive: "#2dd4bf2e"
  blur: 6                    # px, on the wallpaper
  imageFit: cover            # cover | contain | stretch | fit-width | fit-height | tile | center
  imageDim: 20               # 0–90 %, the wallpaper toned down in the theme colour
  imageScale: 100            # 5–400 %, the picture's size for tile and center
  imageArea: window          # window | content (the panes only)
  video:                     # a video as the wallpaper; background_image is its poster
    path: rain.mp4           # relative to the themes folder, then CortX's data folder; or absolute
    # youtube: https://www.youtube.com/watch?v=…   (instead of path: CortX downloads it)
  terminal:                  # suggestions for the cursor and padding (see Cursor and selection look)
    cursorStyle: bar         # block | underline | bar
    cursorBlink: true
    cursorInactiveStyle: outline   # outline | none | bar | block | underline
    padding: 8               # px, 0–48
  window:                    # suggestions for the window (see Window look)
    opacity: 88              # 20–100 %
    effect: acrylic          # none | acrylic | mica (Windows) | vibrancy (macOS)
    chromeMaterial: frosted  # title bar and rail: clear | tint | blur | frosted | solid
    chromeOpacity: 60        # 0–100 %
    chromeBlur: 24           # px
  tabs:                      # suggestions for the tabs (see Tab look)
    current: { material: frosted, opacity: 60, blur: 16 }
    other: { material: clear }
    palette: ["#ff6b6b", "#4ecdc4", "#ffe66d"]   # the colours a tab can be given
  agentView:                 # suggestions for the agent view (see Agent view look)
    card: { material: blur, color: "#1d1f24", opacity: 70, blur: 14 }
    composer: { material: frosted, opacity: 60, blur: 20 }
    # also: bubble (your messages), code, table, panel (Activité et l’espace de travail)
    # material: theme | clear | tint | blur | frosted | solid
```

- Les couleurs sont en hexadécimal : `#rgb`, `#rrggbb`, ou `#rrggbbaa` avec une composante alpha (pratique pour `selection`, `border`, `tabActive`). Les opacités vont de 0 à 100, les flous sont en px (60 au plus pour une surface).
- `details` indique de quel côté se situe le thème. Accordez-le au fond (`darker` pour un thème sombre) : il détermine à quel point les panneaux et les cartes sont éclaircis vers le blanc, si bien qu’une erreur de côté peint des cartes pâles sous un texte clair.
- `window`, `terminal`, `selection`, `tabs`, `agentView` et les valeurs du fond d’écran (`background_image.opacity`, `blur`, `imageFit`, `imageDim`, `imageScale`, `imageArea` ; la `video` vient avec le thème) sont des **suggestions** : chaque utilisateur les applique ou non (**Aspect de la fenêtre**, **Aspect du curseur et de la sélection**, **Aspect des onglets**, **Aspect de la vue agent**, **Aspect du fond d’écran**), et peut les changer depuis les réglages avec **Modifier les suggestions** ; chaque partie est facultative. Un thème qui n’en définit aucune laisse à chacun ses propres réglages.
- Un fichier contenant une valeur incorrecte est refusé avec un message qui la nomme (`cortx.agentView.card.material must be …`) ; le studio de thèmes et le rapport de lisibilité du sélecteur vérifient le contraste.

### Configurations de lancement

Une **configuration de lancement** ouvre un ensemble de terminaux d’un seul coup : des onglets, des divisions, un dossier et une commande facultative pour chacun (tapée dans son shell, pour que votre profil et vos alias s’appliquent).

- **Enregistrer ces onglets comme configuration de lancement…** (palette du Terminal) capture les onglets de la portée actuelle.
- **Réglages > Terminal > Configurations de lancement** les liste, avec **Lancer**, **Modifier**, **Dupliquer** et **Supprimer**, ainsi que **Nouvelle configuration**. L’éditeur a un onglet **Formulaire** (nom, projet ou Global, **S’ouvre dans** la fenêtre Terminal ou le dock, des onglets avec un titre, un sens de division, et des terminaux avec un dossier et une commande) et un onglet **YAML** pour les divisions imbriquées.
- Lancez-en une depuis la page du projet (**Ouvrir une session de dev**), la palette du Terminal, la palette principale, ou avec `cortx terminal --layout <name>`.
- **Réglages > Terminal > Shell et sessions > Les sessions de dev s’ouvrent dans** définit où elles s’ouvrent par défaut (la fenêtre Terminal) ; une configuration peut choisir sa propre destination.

Les configurations de lancement sont stockées en YAML dans le dossier de données de CortX et incluses dans la sauvegarde git.

### Le mode agents (la grille)

Le **mode agents** affiche les agents de la portée sous forme de tuiles en direct — chaque onglet où tourne Claude Code (ou Codex), dans le terminal ou en mode GUI ; les autres shells restent dans le rail — pour garder un œil sur plusieurs agents à la fois. Activez-le ou désactivez-le avec le bouton robot de la barre de titre ou `Ctrl+Shift+G`.

- Les tuiles sont les vrais terminaux, sans fond propre (le fond d’écran transparaît) : la sortie continue de défiler. Avec **Écrire dans les tuiles de la grille** activé (par défaut), vous pouvez taper dans une tuile ; cliquez sur son en-tête pour l’ouvrir en grand. Une barre au-dessus d’une tuile ouverte (ou `Ctrl+Shift+G`) ramène à la grille.
- Le **compteur** de la barre de titre (« 2 vous attendent · 1 terminé ») ouvre la **boîte de réception** : d’abord les agents **qui vous attendent**, puis ceux qui ont terminé et que vous n’avez pas encore regardés, puis ceux qui travaillent. Cliquez sur l’un d’eux pour l’ouvrir. `Ctrl+Shift+J` mène au prochain agent qui vous attend, depuis n’importe où dans la fenêtre.
- Le menu de la **vue grille** : **Tri** (ordre du rail, ceux qui vous attendent d’abord, activité récente d’abord), **Filtre** (masquer les agents inactifs), **En-tête des tuiles** (projet, ce qu’il fait, branche git, modèle, votre dernier prompt, sa dernière réponse) et **Grouper par projet**. Choisissez un projet dans le sélecteur de portée pour afficher la grille de ce projet.
- **Réglages > Agents > Grille** : **Masquer le rail en mode agent**, **Les tuiles gardent la taille de la session** (une tuile de terminal affiche sa session en réduction, pour que la grille ne la redimensionne jamais ; une tuile GUI est affichée à sa propre taille, puisqu’une conversation s’adapte à n’importe quelle largeur), **Taille du texte des tuiles** (Page entière, Petit, Lisible, Grand).

## Claude Code dans le terminal

CortX détecte **Claude Code** et **Codex** quand ils tournent dans l’un de ses terminaux. L’onglet affiche alors l’icône de l’agent, le titre de sa session et son point d’état :

- **au travail** : pulse tant que l’agent est occupé,
- **besoin de vous** : un anneau qui appelle (une question, un plan à approuver, une demande de permission),
- **terminé, pas encore vu** : plein une fois son tour fini, jusqu’à ce que vous le regardiez,
- **inactif** : un anneau, terminé et vu, en attente de votre prochain prompt.

Quand le tour est fini mais que l’agent a laissé du travail en arrière-plan (un sous-agent, une commande en arrière-plan), un fin anneau tourne autour de son point, quel que soit son état ; l’infobulle du point indique combien de tâches et lesquelles. L’agent vous attend toujours : l’anneau indique seulement qu’il n’est pas entièrement inactif.

Ces couleurs ne servent qu’aux agents ; modifiez-les dans **Réglages > Agents > Couleurs des points**.

### Nouvel agent

`Ctrl+Shift+A` (**Nouvel agent** dans la palette) ouvre un nouveau terminal dans la portée actuelle et y démarre un agent :

- en **mode TUI** (par défaut), CortX tape la commande de **Réglages > Agents > Nouvel agent > Le mode TUI lance** (`claude` par défaut, ou un alias comme `cc`, ou `codex`) dès que le shell affiche son prompt ;
- en **mode GUI** (**S’ouvre en : GUI**), le panneau s’ouvre directement en vue conversation.

### Modes TUI et GUI

Un panneau où tourne Claude Code peut être dans l’un de ces deux modes :

- **Mode TUI** : l’interface terminal propre à Claude Code, exactement comme dans n’importe quel terminal.
- **Mode GUI** : une vue conversation dans le style de l’app de bureau Claude. CortX lance lui-même Claude Code, dans le dossier de la session, et dialogue avec lui via son protocole stream-json (comme le fait l’Agent SDK). Le shell du panneau reste en dessous, inutilisé.

**Basculez** avec `Ctrl+Shift+M`, le bouton **Continuer en mode GUI** du panneau, ou le bouton **Terminal** de l’en-tête GUI. La session reste la même : CortX quitte Claude Code dans un mode (dans la TUI, comme vous le feriez, avec deux `Ctrl+C`) et reprend la session dans l’autre avec `--resume`. Si Claude est en plein tour, CortX vous demande confirmation avant de l’interrompre.

Dans un panneau où ne tourne aucun agent, `Ctrl+Shift+M` (ou **Claude ici, en mode GUI**) démarre une nouvelle session Claude en mode GUI, dans le dossier du shell. Seul Claude Code a un mode GUI ; Codex tourne dans sa TUI.

### Le prompt d’agent (Ctrl+G)

Pendant qu’un agent tourne dans sa TUI (Claude Code ou Codex), `Ctrl+G` ouvre le **prompt d’agent** : un vrai champ de texte par-dessus les dernières lignes de l’agent, dans le dock comme dans la fenêtre Terminal. Ce que vous écrivez est transmis à l’agent comme si vous l’aviez tapé dans sa propre zone de saisie et appuyé sur `Enter` ; la saisie propre de l’agent reste donc utilisable comme avant.

- `Enter` envoie, `Shift+Enter` ajoute une ligne, `Esc` revient au terminal.
- `↑` / `↓` dans un champ vide parcourent les prompts déjà envoyés à cet agent.
- **Images** : collez-les ou déposez-les ; elles se placent dans le texte sous forme de marqueurs `[Image #N]`, comme les affiche Claude Code, et sont envoyées à leur place. Les **autres fichiers** sont insérés sous forme de chemins. Le trombone joint des fichiers ou des images.
- Juste après un envoi, `Esc` va à l’agent (il l’arrête) et un prompt encore en attente revient dans le champ.
- La **barre d’état sous le terminal** nomme l’agent, indique ce qu’il fait et affiche un brouillon en attente d’envoi ; cliquez dessus pour ouvrir le prompt.

Dans un panneau en mode GUI, `Ctrl+G` place plutôt le focus dans la zone de saisie. **Réglages > Agents > Prompt d’agent** active ou désactive le prompt et sa barre d’état, et définit la matière de sa **Bulle** (Teinté, Flouté par défaut, Givré ou Uni, sa couleur, son opacité et son flou).

## Le mode GUI

Le mode GUI est une vue conversation d’une session Claude Code : vos messages dans des bulles à droite, les réponses de Claude en texte sur toute la colonne, ses appels d’outils repliés en discrètes lignes d’étapes (« Lu 3 fichiers, exécuté une commande ») qui s’ouvrent d’un clic, avec les commandes, les sorties et les diffs. Une conversation vide affiche « Que construisons-nous ? » et le dossier où travaille Claude.

Il utilise le même programme `claude` que le terminal, connecté avec votre compte : voir la *FAQ*.

**MCP Apps** : un outil MCP qui apporte sa propre interface (un graphique, un formulaire, une carte…) l’affiche sous son étape, dans un cadre isolé (aucun accès à CortX ; aucun accès réseau en dehors de ce que l’app déclare). Quand l’app veut exécuter l’un de ses outils ou ouvrir un lien, CortX vous demande d’abord ; un message qu’elle veut envoyer va dans la zone de saisie, pour que vous l’envoyiez ou non. Dans une conversation reprise, **Afficher l’app de …** la charge (ce qui démarre la session).

**Export** : les options d’affichage (le bouton à curseurs de l’en-tête) proposent **Copier en Markdown** ou **Enregistrer en Markdown…** la conversation — vos prompts et les réponses en entier, chaque étape sur une ligne.

**Répondre à un passage** : sélectionnez des mots dans la conversation — une réponse de Claude ou un de vos propres messages — et cliquez sur **Répondre** au-dessus. Le passage arrive dans la zone de saisie, en entier, en citation (lignes `> …`, teintées) à l’endroit de votre curseur ; ce que vous tapez en dessous y répond. Citez plusieurs passages dans un même message pour répondre à chacun à son tour. Claude lit la citation avec votre message, et votre bulle l’affiche à part, au-dessus de vos mots. Les tableaux, blocs de code et le code en ligne sont cités en Markdown : une ligne ou quelques cellules viennent sous la ligne d’en-tête du tableau (une seule cellule : son texte seul), un bloc de code garde ses délimiteurs et son langage (quelques mots d’une ligne deviennent du code en ligne). Sélectionner copie toujours le texte, comme avant. Une image — la vôtre, ou une image lue ou créée par Claude — a son propre **Répondre**, sur sa vignette et dans la visionneuse : elle est jointe à votre message et citée à l’endroit du curseur (`> [Image #N]`).

**Rechercher** (`Ctrl+F`, comme dans un terminal) : une barre par-dessus la conversation surligne chaque résultat et le résultat courant ; `Enter` / `Shift+Enter` les parcourent, `Esc` ferme.

**Les chemins et les liens** fonctionnent comme dans le terminal : ils s’affichent dans la couleur de lien du thème (un chemin, une fois trouvé sur le disque) ; survolez un chemin de fichier qui existe (dans une réponse, du code en ligne, un bloc de code, une étape), une URL ou un lien Markdown, et un panneau affiche sa cible avec **Ouvrir** et **Ouvrir le dossier** (un chemin ; une page web s’ouvre dans votre navigateur, et **Code** ouvre sa source), ou **Ouvrir** et **Copier** (une URL). **`Ctrl+clic`** l’ouvre, **`Ctrl+Alt+clic`** affiche un fichier dans son dossier ; un simple clic sur un lien Markdown vers un fichier l’ouvre aussi. Les chemins relatifs sont lus depuis le dossier de l’agent, et `file.ts:42` ouvre l’éditeur à cette ligne.

### L’en-tête

De gauche à droite :

- **Claude**, le modèle, et un point pour l’état de l’agent (démarrage, au travail, prêt), plus un badge quand la session est en **Mode plan** ou en **Accepter les modifications**,
- **Options d’affichage** : **Zoom** pour ce panneau, **Largeur** (étroite, large, pleine), **Interligne** (serré, normal, aéré) et **Permissions** (le mode de permission de la session),
- la jauge : affiche ou masque la **barre d’état** sous la zone de saisie,
- **Activité** : affiche ou masque le panneau d’activité (les informations de la session),
- **Espace** : affiche ou masque l’espace de travail (modifications, fichiers, discussion annexe, tâches en arrière-plan, sous-agents…),
- **Terminal** : continue cette session dans le terminal (mode TUI),
- puis les boutons propres au panneau : **Diviser à droite**, **Diviser en bas**, **Agrandir le panneau**, **Fermer**.

### La zone de saisie

Écrivez en bas et appuyez sur `Enter` pour envoyer ; `Shift+Enter` ajoute une ligne.

- **Images et fichiers** : collez une image, déposez des fichiers sur la vue, ou utilisez le trombone. Les images sont envoyées comme images, les autres fichiers sous forme de chemins. Les pièces jointes apparaissent sous forme de pastilles que vous pouvez retirer.
- `↑` / `↓` dans une zone de saisie vide parcourent les prompts déjà envoyés.
- La **correction automatique** (celle du système) est désactivée par défaut ; activez-la dans **Réglages > Agents > Vue agent**.

### Commandes slash

Tapez `/` au début de la zone de saisie pour obtenir la liste des commandes, avec ce que fait chacune : d’abord les panneaux propres à la vue, puis toutes les commandes qu’annonce Claude Code (intégrées, skills, plugins, vos propres commandes). `↑`/`↓` pour se déplacer, `Tab` ou `Enter` pour choisir. Une commande envoyée s’exécute comme dans le terminal (`/compact`, `/init`, `/review`…).

Les commandes qui ouvrent un écran interactif dans la TUI ouvrent plutôt un **panneau** de la vue par-dessus la zone de saisie (`Esc` le ferme). Les listes (skills, plugins, connecteurs, sous-agents, permissions, hooks) se lisent comme les menus du terminal : d’abord un champ de **recherche** (tapez directement ; `Esc` l’efface), des filtres par état et par **portée** — **user** (les vôtres, partout), **project** (partagés via git), **local** (les vôtres, pour ce projet), **plugin**, **claude.ai** (synchronisés depuis votre compte), **managed** (votre organisation), **built-in** —, une ligne par élément avec son interrupteur, ses détails à un clic :

- `/mcp` : les connecteurs (serveurs MCP) par portée, avec leur état (connecté, échec, connexion à votre compte requise, désactivé) et l’erreur s’il y en a une ; un interrupteur active ou désactive chacun, **Reconnecter** se trouve au bout de sa ligne ; **À vérifier** liste ceux en échec.
- `/model` : choisir le modèle de cette session.
- `/effort` : l’intensité de réflexion de Claude, de low à max.
- `/context` : ce qui remplit la fenêtre de contexte, par catégorie, avec le total.
- `/skills` : le menu des skills propre à Claude Code : chaque skill selon sa provenance, ce que coûte sa mention en tokens, et son état. L’interrupteur l’active ou le désactive ; dans ses détails, **Nom seulement** (Claude ne voit que son nom) et **Seulement si vous le tapez** (Claude ne l’utilise pas de lui-même). Enregistré pour vous dans ce projet (`.claude/settings.local.json`), comme le fait le `/skills` du terminal ; les skills d’un plugin s’activent et se désactivent avec le plugin (un cadenas indique pourquoi). Un double clic, `Enter` ou la flèche l’insère.
- `/plugins` : **Installés** — chaque plugin par portée (user, project, local, claude.ai, built-in), activé ou désactivé par son interrupteur, avec sa version et son dossier ; **Mettre à jour** et **Désinstaller** dans ses détails. **Découvrir** — ce que proposent vos marketplaces, à **Installer** pour vous partout (user), pour le projet (partagé) ou pour vous dans ce projet (local). Les changements passent par `claude plugin`, comme dans le terminal, et la session recharge aussitôt ses plugins.
- `/agents` : les sous-agents que Claude peut lancer, les vôtres, ceux des plugins et ceux intégrés ; un double clic ou la flèche insère « Use the … agent to ».
- `/usage` et `/cost` : le coût de cette session et l’utilisation de votre forfait. Avec un forfait Claude, le coût correspond à ce que coûterait la même utilisation via l’API : il n’est pas facturé.
- `/memory` : les fichiers `CLAUDE.md` que lit Claude (le vôtre, celui du projet, celui local au projet), avec un aperçu ; **Ouvrir** ou **Créer** chacun dans votre éditeur, et **Demander à Claude de retenir quelque chose…**.
- `/permissions` : les règles de permission (autorisé, demande d’abord, refusé, avec une recherche et des filtres) et la provenance de chacune, plus les autres dossiers où Claude peut travailler. Les règles se modifient dans les fichiers de réglages, que le panneau ouvre.
- `/hooks` : les hooks exécutés, par événement, avec une recherche.
- `/config` : les réglages avec lesquels tourne cette session, et les fichiers où changer le reste.
- `/fast` : active ou désactive le mode rapide (des réponses plus rapides du même modèle).
- `/btw` : une discussion annexe (voir plus bas). `/btw <question>` l’ouvre avec cette question.
- `/rc` ou `/remote-control` : **Remote Control**, comme dans Claude Code — cette session peut être poursuivie depuis claude.ai/code ou l’app Claude sur votre téléphone. La commande l’active et le panneau affiche le lien de la session et un QR code à scanner, avec **Ouvrir**, **Copier le lien** et **Désactiver** ; `/rc <name>` y nomme la session. Une pastille **À distance** dans la barre d’état indique qu’il est activé (cliquez dessus pour le panneau). Il dure tant que l’agent du panneau tourne, et nécessite que Claude Code soit connecté avec un compte Claude.
- `/resume` : les conversations précédentes de ce dossier, les plus récentes d’abord ; tapez pour y chercher (`/resume <words>` ouvre la liste déjà filtrée), `↑`/`↓` et `Enter` ou un clic pour en reprendre une dans ce panneau. La conversation que vous quittez reste dans l’historique. `Tab` ou **Tous les projets** liste celles de tous les dossiers : une conversation d’un autre dossier s’ouvre dans un nouvel onglet, dans son dossier, et une conversation déjà ouverte dans CortX est affichée plutôt que lancée une seconde fois.
- `/login`, `/logout` et `/status` : le panneau **Compte** — ce avec quoi Claude Code est connecté (méthode, organisation, e-mail) et ce avec quoi tourne cette session (version, session, dossier, modèle, mode de permission). **Se connecter** (compte Claude, Anthropic Console ou SSO) lance la connexion de Claude Code dans le terminal du panneau — votre navigateur s’ouvre ; une fois connecté, la conversation s’y rouvre, et le bouton de mode du panneau la ramène dans cette vue. **Se déconnecter** déconnecte Claude Code (après confirmation). Un agent garde la connexion avec laquelle il a démarré : **Redémarrer l’agent** après un changement.
- `/help` : toutes les commandes et ce qu’elles font, avec une recherche ; celle choisie va dans le composeur.
- `/rewind` (ou `/checkpoint`) : vos messages, les plus récents d’abord, chacun avec les trois façons de revenir en arrière (conversation, code, les deux) — comme sous chaque message.

Certaines commandes de Claude Code ne tournent pas quand un programme le pilote (il répond « isn't available in this environment ») : la vue les fait elle-même, marquées **CortX** dans la liste :

- `/export` : enregistrer la conversation en Markdown. `/copy [n]` : copier la dernière réponse de Claude (ou la n-ième plus récente). `/plan [quoi]` : le mode plan, et ce qui suit est envoyé. `/add-dir <dossier>` : Claude peut aussi travailler dans ce dossier (sans dossier : un sélecteur ; l’agent redémarre sur la même conversation). `/tasks`, `/bashes`, `/todos` : le travail en arrière-plan, dans l’onglet **Tâches en arrière-plan** de l’espace de travail. `/exit`, `/quit` : quitter la vue conversation. `/release-notes` : les nouveautés de Claude Code. `/feedback`, `/bug` : signaler à Claude Code.

Les écrans que seul le terminal de Claude Code possède (`/theme`, `/vim`, `/statusline`, `/terminal-setup`, `/keybindings`, `/ide`, `/doctor`, `/privacy-settings`, `/upgrade`, `/sandbox`, `/install-github-app`…, marqués **terminal**) : le panneau passe au terminal de Claude Code sur cette même conversation et la commande y est tapée ; le bouton de mode du panneau la ramène dans cette vue. Une commande que Claude Code refuse encore dans la vue reçoit sous sa réponse un bouton qui fait de même.

### Mentions et commandes shell

- `@` liste les **fichiers** et les **dossiers** (la recherche approximative propre à Claude Code) et les **sous-agents** (`@agent-<name>`). `↑`/`↓` pour se déplacer, `Tab` ou `Enter` pour insérer. Un dossier continue la complétion.
- `!` en début de ligne exécute une **commande shell** dans le dossier de la session (`!ls`, `!git status`) : la commande et sa sortie s’ajoutent à la conversation sans lancer de tour, et Claude les lit avec votre prochain message.

### Messages en attente, envoi immédiat, arrêt

- Pendant que Claude travaille, `Enter` **met votre message en attente** : Claude le prend après son étape en cours. Un message en attente s’affiche comme **En attente** avec deux boutons : **Envoyer maintenant** (`Ctrl+Enter`) et **le reprendre** pour le modifier (`↑` dans une zone de saisie vide reprend aussi la file d’attente).
- `Ctrl+Enter` dans la zone de saisie envoie aussitôt, en faisant place au prompt au lieu de le mettre en attente.
- **Arrêter** (le bouton carré, ou `Esc`) interrompt le tour. Un prompt arrêté avant que Claude ait répondu quoi que ce soit revient dans la zone de saisie et quitte la conversation ; une fois que Claude a répondu, la réponse reste, marquée comme interrompue.

### Copier, modifier et revenir en arrière

Survolez l’un de vos prompts pour voir son heure et ses boutons :

- **Copier** le prompt.
- **Modifier** : le prompt devient modifiable sur place (`Enter` envoie, `Shift+Enter` pour une nouvelle ligne, `Esc` annule). La conversation revient à avant ce prompt et le nouveau texte est envoyé.
- **Revenir en arrière** jusqu’à avant ce prompt :
  - **Revenir en arrière dans la conversation** : retour à avant le prompt, qui revient dans la zone de saisie. La session bifurque à cet endroit ; l’originale reste telle quelle.
  - **Restaurer le code** : les fichiers reviennent à leur état d’avant le prompt, depuis le point de restauration de Claude Code.
  - **Revenir en arrière pour les deux**.

Revenir en arrière pendant un tour demande d’abord confirmation, puisque cela l’arrête. Chaque réponse de Claude a aussi un bouton **Copier**.

### Prompt suivant suggéré

Après un tour, Claude Code peut deviner ce que vous allez demander ensuite : la suggestion s’affiche en grisé dans la zone de saisie vide, et **Tab** la reprend dans le champ (modifiez-la ou envoyez-la). Il n’y en a pas au premier tour, en mode plan, ni à l’approche de la limite d’utilisation de votre forfait. Désactivez-la dans **Réglages > Agents > Suggérer le prompt suivant** (pour les agents lancés ensuite).

### Images collées

Collez une image dans la zone de saisie et elle s’insère sous la forme **`[Image #1]`** à l’emplacement du curseur, comme dans le terminal de Claude Code : Claude reçoit l’image à cet endroit de votre message, si bien que vous pouvez écrire autour (« compare [Image #1] avec [Image #2] »). Elle apparaît dans le texte sous forme de pastille, **Image #1**, qui se manipule d’un seul bloc (`Backspace` l’efface entièrement, les flèches passent par-dessus) ; l’effacer retire l’image. Survolez la pastille pour voir l’image en plus grand, cliquez dessus pour l’ouvrir dans la visionneuse. Les images déposées ou choisies avec le trombone se placent après votre texte. Une fois envoyé, votre message affiche la pastille là où se trouvait l’image, de la même façon (survol, clic), et les miniatures au-dessus portent leur numéro ; les images déposées ou choisies ne sont que des miniatures.

Ce que vous tapez ou collez dans la vue alors qu’aucun champ n’a le focus (après un clic dans la conversation, par exemple) va dans le composeur, à son curseur : le texte, et les images aussi, comme ci-dessus.

### Tableaux et code longs

Un tableau de plus de 300 px de haut environ, ou un bloc de code de plus de 400 px, défile à l’intérieur de son cadre. Quand une réponse en contient, un bouton **Tout afficher** en dessous les affiche en entier ; **Réduire** remet les cadres. Le bouton plein écran d’un tableau (ou d’un diagramme) l’ouvre toujours par-dessus toute la fenêtre.

### Deux fois Ctrl+C : retour au terminal

Comme dans le terminal de Claude Code, **`Ctrl+C`** arrête le tour en cours (ou vide la zone de saisie quand Claude est inactif), et un second **`Ctrl+C`** dans la seconde qui suit quitte : l’agent GUI s’arrête et le panneau affiche de nouveau son shell (la session reste dans l’historique, pour être reprise plus tard). Quand du texte est sélectionné, `Ctrl+C` le copie plutôt. Cela fonctionne depuis n’importe où dans la vue — la zone de saisie, ou après un clic dans la conversation.

### La barre d’état

La ligne sous la zone de saisie (activée par défaut) affiche, chacun sous forme de commande :

- **Contexte utilisé** : un anneau ; cliquez pour le panneau `/context`,
- **Modèle** et **Effort** : des menus pour les changer,
- **Mode de permission** : **Demander les permissions**, **Accepter les modifications**, **Mode plan**, **Ignorer les permissions**,
- **Utilisation du forfait cette semaine** et **Utilisation du forfait, 5 heures** : la part des limites hebdomadaire et sur 5 heures de votre forfait Claude que vous avez utilisée (désactivé par défaut ; survolez pour savoir quand la période se réinitialise, cliquez pour le panneau d’utilisation). Affiché seulement avec un forfait Claude, pas avec une clé d’API,
- **Coût (équivalent API)** : cliquez pour le panneau d’utilisation,
- **Branche Git**.

Le dernier bouton choisit ce qui s’affiche. Par défaut : contexte, modèle, effort et mode de permission. Le même choix se trouve dans **Réglages > Agents > Vue agent**.

### Permissions, questions, plans et workflows

Quand Claude a besoin de vous, une carte apparaît au-dessus de la zone de saisie (et la zone de saisie attend : « Répondez d’abord à Claude ci-dessus… ») :

- **Permission** : ce que Claude veut exécuter ou modifier, avec un aperçu (la commande, le diff). **Refuser**, **Toujours autoriser** (quand Claude Code propose une règle), **Autoriser une fois**.
- **Question** : la question de Claude avec ses options ; choisissez-en une (ou plusieurs), ou tapez **Autre chose…** ; **Passer** ou **Valider**.
- **Plan** (mode plan) : le plan à lire, puis **Continuer à planifier** (en précisant quoi changer), **Approuver, demander avant les modifications**, ou **Approuver, accepter les modifications automatiquement**.
- **Workflow** : « Lancer le workflow … ? » avec l’avertissement qu’un workflow lance plusieurs agents à la fois et peut consommer une grande part de votre quota ; **Refuser**, **Toujours**, **Une fois**.

### Activité et espace de travail

Deux choses peuvent se placer à côté de la conversation, comme dans l’app Claude desktop : un **panneau d’activité** étroit, à consulter d’un coup d’œil, et un **espace de travail** large, pour travailler.

**Activité** affiche les informations de la session, en sections repliables : **Environnement** (modèle, mode, dossier, branche, version de Claude Code, compte, identifiant de session), **Contexte**, **Utilisation du forfait** (cette semaine, les 5 dernières heures et la limite hebdomadaire propre à un modèle, chacune avec sa date de réinitialisation), **Tâches**, **Tâches en arrière-plan**, **Sous-agents** (un clic ouvre sa conversation), commandes en **Arrière-plan**, **Documents** écrits par Claude (un clic le lit dans l’onglet **Fichiers** ; les fichiers PDF et Office s’ouvrent dans leur app), ou l’affiche dans son dossier, **Modifications** (**Relire dans l’espace de travail** ouvre le diff), **Images**, **Sources** (pages web) et **Connecteurs**. Dans un panneau large, c’est une colonne à côté de la conversation ; dans un panneau étroit, ou quand l’espace de travail est ouvert, c’est une carte par-dessus la vue (`Esc` ou un clic à l’extérieur la ferme).

**Espace** ouvre une zone large à onglets. Son **+** (ou `Ctrl+Shift+K` depuis n’importe où dans la vue, puis une lettre) ouvre :

- **Modifications** (`D`) : ce qui a changé dans le dossier depuis le dernier commit, fichier par fichier, sous forme de diff. Cliquez sur le `+` d’une ligne pour la **commenter** ; **Envoyer N commentaires à Claude** les envoie sous forme d’une seule revue (**Abandonner** les supprime). Ensuite **Commiter…** (écrivez un message et **Tout commiter** avec `Ctrl+Enter`, ou **Laisser Claude l’écrire**), **Push**, et **Créer la PR** (Claude commite ce qui reste, pousse la branche et ouvre la pull request avec `gh`).
- **Fichiers** (`F`) : l’arborescence du projet (telle que git la voit : les fichiers ignorés restent dehors), avec un **filtre** ; le fichier choisi se lit à côté : le code comme dans un éditeur (numéros de ligne, coloration, **Retour à la ligne** ou non), le Markdown **Rendu** ou en **Source**, les images affichées ; sa barre copie le contenu ou le chemin, l’affiche dans son dossier ou l’ouvre dans votre **Éditeur**. Le **@** d’un fichier le mentionne dans votre message. Un chemin de la conversation s’ouvre ici aussi : son panneau de lien propose **Afficher dans Fichiers**.
- **Discussion annexe** (`B`) : voir plus bas.
- **Nouvel agent** (`A`) : un agent que vous lancez vous-même, voir plus bas.
- **Tâches en arrière-plan** (`T`) : toutes les tâches de la session, y compris celles terminées, chacune s’ouvrant sur son détail.
- **Plan** (`P`) : le dernier plan proposé par Claude, à lire à côté du travail.
- **Aperçu** (`W`) : une page web dans le panneau, en général le serveur de dev lancé par Claude (son adresse s’affiche d’elle-même). Saisissez une adresse, **Recharger**, ou **Ouvrir dans le navigateur**. La page s’affiche à 100 %, quelle que soit la taille de la vue agent. Sa largeur : **Ajuster au panneau** (mise en page à la largeur du panneau, comme une fenêtre de navigateur de cette taille), **Bureau** (1280 px, réduit au panneau), **Tablette** (768 px) ou **Téléphone** (390 px) ; **−** / **+** la zooment (un clic sur le pourcentage revient à 100 %). En dézoomant, une page faite pour un grand écran tient dans un panneau étroit.

La conversation d’un **sous-agent** s’ouvre dans son propre onglet : plusieurs peuvent rester ouvertes. Faites glisser le bord gauche de l’espace de travail pour le redimensionner (double-clic : sa largeur par défaut ; la largeur vaut pour tous les panneaux) ; **Occuper toute la vue** lui donne tout le panneau, et son dernier bouton le masque — ses onglets restent, et le bouton **Espace** de l’en-tête indique combien. Dans un panneau étroit, il s’ouvre par-dessus la conversation.

### Tâches en arrière-plan et liste de tâches

- Les **tâches en arrière-plan** (sous-agents, commandes en arrière-plan, workflows) s’affichent sous forme de pastilles au-dessus de la zone de saisie pendant qu’elles tournent, avec leur durée, leurs tokens et un bouton **Arrêter**. Cliquez sur l’une d’elles pour voir ce qu’elle fait : le prompt et l’avancement d’un sous-agent, la dernière sortie d’une commande. Une tâche que le tour attend peut être **passée en arrière-plan** (le tour continue ; `Ctrl+B` dans le terminal fait la même chose). L’onglet **Tâches en arrière-plan** de l’espace de travail les liste toutes, y compris celles terminées.
- **Liste de tâches** : quand Claude tient une liste de choses à faire, elle est épinglée au-dessus de la zone de saisie pendant que Claude la parcourt : son avancement, ce qu’il fait en ce moment, cinq lignes à la fois ; elle se replie en une ligne. **Réglages > Agents > Nouvel agent > Liste de tâches en mode GUI** donne ces outils à Claude (activé par défaut ; les versions récentes de Claude Code ne les proposent plus d’elles-mêmes).

### Claude in Chrome

Quand Claude utilise votre navigateur (Claude in Chrome), ses appels au cours d’une réponse sont regroupés sous une seule ligne : **Claude in Chrome utilisé**, le nombre d’actions et leur durée. En dessous, une carte affiche le site, « Chrome sur votre ordinateur », la dernière capture d’écran (cliquez pour l’ouvrir) et les autres à côté. Cliquez sur la ligne pour voir chaque appel sous forme de ligne en toutes lettres, un **lot** (« Lot · 3 actions ») avec ce qu’il a fait, la capture d’écran de chaque ligne à son extrémité, et ce que Claude a écrit entre deux ; cliquez sur une ligne pour ses détails (l’adresse, le texte tapé, ce qui est revenu). Pendant que Claude travaille dans le navigateur, la ligne indique ce qu’il fait.

Dans la vue agent, Claude in Chrome est activé quand Claude Code l’active par défaut (son propre `/chrome` › Enabled by default, dans le terminal) — Claude Code ne le fait lui-même que dans son terminal, donc CortX démarre l’agent avec. **`/chrome`** indique s’il est activé pour cette conversation et si l’extension est connectée (**Reconnecter**), et l’active ou le coupe pour cette conversation : l’agent redémarre sur la même conversation, qui reprend où elle en était.

### Sous-agents et discussions annexes

- Cliquez sur une étape ou une ligne de **sous-agent** pour ouvrir sa propre conversation dans un onglet de l’espace de travail, à côté de la principale : sa **tâche** et chaque **message de l’agent principal** sous forme de cartes, ce qu’il a lu et exécuté, et son **rapport** (ses derniers mots) dans une carte à part. Elle se met à jour pendant que le sous-agent travaille (son onglet tourne). Plusieurs peuvent rester ouvertes, un onglet chacune.
- Dans la conversation principale, un **message à un sous-agent** (l’étape « Message envoyé à … ») s’ouvre sur ce qui a été dit, et le **rapport d’un sous-agent** arrive dans une carte à part — « Rapport d’un sous-agent », repliée quand elle est longue —, jamais comme un message de votre part. Les deux mènent à la conversation du sous-agent.
- **Écrivez à un sous-agent** depuis le champ sous sa conversation : il lit votre message à sa prochaine étape, et un sous-agent qui a terminé se remet au travail dessus. Vos messages s’affichent à droite, comme dans la conversation principale ; **Arrêter** arrête le sous-agent, pas Claude. Les fichiers et les images partent sous forme de chemins. Si votre version de Claude Code refuse le message, **Le faire transmettre par Claude** demande à Claude de l’envoyer à la place.
- **Nouvel agent** (le **+** de l’espace de travail, puis `A`) lance un agent à vous à côté de la conversation : donnez-lui une tâche et continuez avec Claude pendant ce temps. Avant son premier message, choisissez d’où il part (**De zéro**, ou une copie **De cette conversation**) et, une fois Claude démarré, en tant que quel agent de Claude Code il tourne. Il travaille dans le même dossier, demande ses autorisations dans son propre onglet, et vous pouvez continuer à lui parler. **Rapporter à la conversation** met sa réponse dans la zone de saisie principale, à vous de l’envoyer à Claude. Quand son onglet est masqué, une pastille au-dessus de la zone de saisie indique s’il travaille, vous attend ou a répondu. Chacun est une session Claude Code à part entière : fermer son onglet l’arrête, sa conversation reste dans l’historique.
- Un **message d’une autre session Claude** (deux sessions peuvent s’écrire) s’affiche en une petite ligne au-dessus de la réponse qu’il reçoit : le nom de la session et le début du message. Cliquez dessus pour le lire en entier. Un message que cette session envoie à une autre s’affiche de la même façon, « À … ».
- Une **discussion annexe** (`/btw`, ou le **+** de l’espace de travail › **Discussion annexe**) permet de poser une question à côté du travail : elle reçoit la réponse d’une copie de la conversation jusque-là, et ce que vous y demandez reste en dehors de la conversation principale et de son contexte. Elle s’ouvre dans un onglet de l’espace de travail, à côté de la conversation, avec la même conversation et la même zone de saisie que la vue agent (masquer l’espace de travail, ou passer à un autre onglet, la garde ; fermer son onglet aussi — elle revient telle quelle). Il y en a une par panneau, conservée tant que le panneau existe ; **Nouvelle** la recommence à partir de la conversation telle qu’elle est maintenant.

### Images et zoom

- Les images de la conversation (les vôtres, et celles des réponses de Claude) s’affichent en petit ; cliquez sur l’une d’elles pour l’ouvrir en taille réelle : zoomez avec la molette ou les boutons, faites glisser pour la déplacer, `←`/`→` pour passer d’une image à l’autre dans le même message, **Ajuster** (`0`). Cliquez à côté de l’image pour la fermer, ou près du bord gauche ou droit pour passer à l’image précédente ou suivante s’il y en a une ; `Esc` ferme aussi.
- Les liens des réponses de Claude s’ouvrent dans votre navigateur.
- Un fichier nommé dans une réponse (`src/main.py`, `package.json`, un lien vers un fichier) s’affiche en pastille de fichier, son petit logo devant son nom — Python, JSON, Rust, React… comme dans les éditeurs ; l’onglet **Fichiers** les montre aussi. Un nom seul (`service.yaml`) devient un lien quand un seul fichier lui correspond : un fichier que la conversation a lu ou écrit, sinon un du projet ; deux candidats, et il reste du texte. À désactiver dans **Réglages > Agents > Vue agent > Logos de fichiers dans les réponses**.
- `Ctrl+=` / `Ctrl+-` / `Ctrl+0` et `Ctrl+molette` ne zooment que cette conversation (aussi dans **Options d’affichage**). Le zoom est mémorisé par panneau.
- Sa taille de base est **Réglages > Agents > Vue agent > Taille**, pour tous les panneaux ; le zoom est un ajustement rapide par-dessus, et `Ctrl+0` le ramène à cette taille.

### Erreurs

Si Claude Code s’arrête, la vue affiche **Claude Code s’est arrêté** avec sa sortie d’erreur et un bouton **Relancer**. Si un tour se termine par une erreur, le message s’affiche sous la conversation.

### Réglages du mode GUI

**Réglages > Agents** regroupe tout ce qui concerne les agents dans le terminal :

- **Nouvel agent** : **S’ouvre en** (Terminal (TUI) ou GUI), **Le mode TUI lance** (la commande tapée dans un nouveau terminal), **Le mode GUI lance** (la commande que CortX lance avec les options stream-json, `claude` par défaut), **Les agents GUI démarrent en** (le mode de permission : **Selon la commande**, **Demander**, **Accepter les modifications**, **Plan**, **Contourner les permissions** ; une session peut le changer depuis ses options d’affichage), **Liste de tâches en mode GUI**.
- **Vue agent** : **Fond** (le thème, le fond d’écran et l’opacité du terminal, ou ceux de l’app), **Police** (celle de l’interface ou celle du terminal), **Taille** (toute la vue, 80–150 %, quelle que soit la taille de l’interface ; le zoom du panneau s’y ajoute), **Largeur**, **Interligne**, **Correction automatique en écrivant à un agent**, **Logos de fichiers dans les réponses**, **Barre d’état sous la zone de saisie** et ce qu’elle montre.
- **Surfaces de la vue agent** : la matière de chaque surface (vos messages, le code, les tableaux, les cartes, la zone de saisie, les panneaux latéraux : Activité et l’espace de travail, y compris quand ils flottent par-dessus la conversation), chacune dans sa propre carte avec un aperçu : **Par défaut** (l’apparence propre de CortX, aux couleurs du thème), **Transparent**, **Teinté**, **Flouté**, **Givré** ou **Uni**, plus sa couleur, son opacité et son flou quand la matière les utilise (voir *Matières* ci-dessous).
  - **Aspect de la vue agent** : un thème peut suggérer une matière pour certaines surfaces. **Suggestions du thème** (par défaut) les applique à ces surfaces, et vos réglages aux autres ; **Mes réglages** utilise toujours les vôtres. Indépendant de l’aspect de la fenêtre ; changer d’option demande d’abord confirmation, en listant ce qui change. Une surface stylée par le thème indique **du thème · verrouillé** tant qu’elles s’appliquent ; les autres restent à vous et modifiables. Pour changer vous-même une surface stylée, choisissez **Mes réglages** : vos propres valeurs y sont, intactes. **Utiliser les valeurs du thème** (dans Mes réglages) copie les suggestions dans vos réglages et **Tout par défaut** remet chaque surface sur **Par défaut**, avec possibilité d’annuler dans les deux cas. **Modifier les suggestions** (dans Suggestions du thème) modifie ce que suggère le thème, sur un brouillon enregistré dans son fichier avec **Enregistrer dans le thème**.

### Matières

Un même modèle pour toutes les surfaces transparentes (celles de la vue agent, la barre de titre et le rail de la fenêtre Terminal) :

| Matière | Fond | Ce qui est derrière |
| --- | --- | --- |
| **Par défaut** | celui de CortX, aux couleurs du thème | tel que CortX le dessine |
| **Transparent** | aucun | apparaît tel quel |
| **Teinté** | la couleur avec l’opacité | apparaît, net |
| **Flouté** | la couleur avec l’opacité | apparaît, flouté |
| **Givré** | la couleur avec l’opacité, éclaircie vers le blanc | plus flouté, couleurs éclaircies, un liseré clair en haut |
| **Uni** | la couleur, opaque | masqué |

L’opacité ne compte que pour Teinté, Flouté et Givré, le flou que pour Flouté et Givré : les réglages n’affichent que ceux-là. Un flou ne se voit que là où quelque chose se trouve derrière la surface (un fond d’écran, une fenêtre transparente, la conversation qui défile sous la zone de saisie) ; sur un fond uni, Flouté et Givré ressemblent à Teinté.
- **Voix (expérimental)**, désactivée par défaut :
  - **Dictée** : **Désactivée**, **Web** (la reconnaissance vocale de la fenêtre : celle d’Apple sur macOS, qui demande l’accès au micro et à la reconnaissance vocale la première fois ; le service en ligne de Microsoft sous Windows, qui échoue souvent à l’intérieur d’une app) ou **Intégrée** (la dictée propre au système, qui tape dans la zone de saisie avec son propre panneau : la dictée de macOS — activez-la dans Réglages Système › Clavier › Dictée — ou la saisie vocale de Windows, Win+H, qui nécessite Paramètres › Confidentialité et sécurité › Voix › Reconnaissance vocale en ligne), **Locale temps réel** ou **Locale hors ligne** (voir ci-dessous). Un bouton micro se place alors à côté du trombone dans la zone de saisie de la vue agent : ce que vous dites s’écrit dans le texte, au curseur (après le texte quand le champ n’avait pas de curseur, à la place d’une sélection) ; la phrase en cours d’écoute s’y affiche et se met à jour jusqu’à ce qu’elle soit terminée. Un nouveau clic sur le micro l’arrête. **Enter pendant l’écoute** arrête le micro et envoie le prompt une fois le texte définitif : transcrit (modes locaux), mis au propre par Claude quand c’est activé, ses passages dictés balisés comme toujours ; la ligne d’état l’indique en attendant. À sa hauteur maximale, le champ défile avec les mots à mesure qu’ils s’écrivent. **Langue** : Français (par défaut) ou English — la dictée web n’écoute qu’une langue à la fois ; la dictée intégrée suit celle du système.
  - Dictée **Locale temps réel** et **Locale hors ligne** : un modèle sur cette machine, gratuit, hors ligne et sans limite. Un modèle **temps réel** est conçu pour le streaming et transcrit ce que vous dites au fur et à mesure, avec une demi-seconde à deux secondes de retard selon le modèle : avec **Locale temps réel**, son texte est le texte final (quand le micro s’arrête, il transcrit les derniers mots). Un modèle **hors ligne** transcrit un enregistrement une fois celui-ci complet, et le transcrit mieux : avec **Locale hors ligne**, il transcrit ce que vous avez dit quand vous vous arrêtez — tout d’un coup quand le modèle le permet (Parakeet par morceaux de 20 secondes au plus, coupés aux pauses) — et son texte remplace un **aperçu** qui montre ce que vous dites en attendant, grisé et souligné en pointillés au curseur. **Aperçu pendant que vous parlez** : **Web** (par défaut : la reconnaissance vocale de la fenêtre, pour l’affichage seulement — sous Windows le service en ligne de Microsoft, qui peut échouer dans une app, la dictée continuant alors sans lui), **Modèle temps réel** (un de vos modèles temps réel, choisi sous **Modèle de l’aperçu** : tout reste sur cette machine) ou **Désactivé**. **Transcrire les phrases aux longues pauses** (activé par défaut) : chaque fois que vous marquez une pause d’une seconde, le modèle hors ligne transcrit la phrase qui précède à la place de son aperçu, si bien qu’il ne reste que la dernière quand vous vous arrêtez (« Transcription de ce que vous avez dit… » en attendant) ; désactivé, tout est transcrit quand vous vous arrêtez. Déplacez le curseur pendant la dictée et ce qui a été dit jusque-là reste où il était, tel qu’il s’affichait ; la suite va au nouvel emplacement. **Modèle** liste les modèles du mode, des légers (moins de 600 Mo) aux lourds (plus de 2 Go) : d’abord les recommandés et ceux que vous avez, et tous avec **Voir les … modèles**. Chacun indique sa taille de téléchargement, la mémoire qu’il occupe une fois chargé (le chiffre mesuré, une fois qu’il l’a été), ses langues et la part de mots faux dans nos tests. Survolez son **?** pour savoir à quoi il est bon et voir ses chiffres, en français et en anglais : ceux qu’annoncent ses auteurs, et ceux que nous avons mesurés (avec vos mots, sur des termes techniques, sa vitesse ou son retard). Un modèle qui fait les deux, comme Fluid Speech Pro, apparaît dans les deux modes. **Téléchargez-le** (une barre de progression, **Annuler** ; un téléchargement interrompu reprend), choisissez-le avec son bouton rond, supprimez-le avec la corbeille. Recommandés en temps réel : **Confucius4-R2T2** (2,5 Go, environ une seconde de retard, prend vos mots en indice), **Fluid Speech Pro** (920 Mo, le moins d’erreurs, deux secondes de retard) et **Kroko** (156 Mo, sans carte graphique, en français). Recommandés hors ligne : **Whisper Large v3 compact** (1,2 Go, le plus juste avec vos mots) et sa version **Turbo compacte** (574 Mo), **Cohere Transcribe 2.0** (2,4 Go, le plus juste sans liste de mots), **Fluid Speech Pro**, et **Cohere Transcribe 2.0 Nano** (528 Mo) sans carte graphique. Certains modèles ont besoin d’un programme de plus, téléchargé avec le premier d’entre eux : **ONNX Runtime** (20 à 35 Mo) pour Parakeet V3 et Nemotron 3.5 Streaming, **audio.cpp** (50 à 80 Mo, celui des voix naturelles) pour Fluid Speech, R2T2, Kroko, CrisperWhisper et VibeVoice. **Tourne sur** : **Automatique** (la carte graphique quand il existe un moyen d’y accéder — DirectML ou Vulkan sous Windows, Core ML ou Metal sur macOS —, sinon le processeur, et de nouveau le processeur si la carte échoue), **GPU** ou **CPU** ; la ligne en dessous indique quels modèles sont en mémoire, où, et ce qu’ils occupent, avec **Charger maintenant** / **Décharger**. **Libérer la mémoire après** : les modèles quittent la mémoire après ce délai sans dictée (10 minutes par défaut ; **Jamais**). **Mots à corriger** : corrigés après chaque dictée (`cortex` → `CortX`), mots entiers, quelle que soit la casse. **Vos mots** : les noms et termes que vous dites, un par ligne (Zorg, CortX…) ; avec les mots corrigés, ils sont donnés en indice aux modèles qui prennent une liste (Whisper, R2T2, VibeVoice), et à Claude s’il met la dictée au propre. D’autres modèles : ajoutez-les à votre fichier catalogue (`cortx voice models path`) ou avec `cortx voice models add` — `cortx docs` en donne le format.
  - **Mettre au propre avec Claude** (tous les modes sauf Intégrée, désactivé par défaut) : quand une dictée est finie, Claude la corrige — ponctuation, mots mal entendus, hésitations, ce que vous avez repris, nombres et noms de fichiers écrits comme il faut — sans la réécrire. Une seconde ou deux, le texte dicté grisé et « Claude met le texte au propre… » en attendant ; si vous modifiez ce texte avant son retour, votre modification est conservée (la version de Claude figure parmi ses versions). Avec Locale hors ligne, **Donner l’aperçu à Claude** (activé par défaut) transmet aussi les mots entendus par l’aperçu que le modèle a écrits différemment, signalés comme venant d’un outil de reconnaissance plus approximatif — pas le texte : Claude n’en utilise un que là où le modèle semble avoir mal entendu un nom ou un terme ; désactivé, Claude ne reçoit que le texte du modèle. Cela passe par votre Claude Code (`claude -p`, sans outils, sans serveurs MCP, sans fichiers de réglages, non enregistré comme session) ; **Modèle** : Haiku (par défaut) ou Sonnet. **Instructions** : ce qui lui est demandé, à vous de le changer (la flèche de réinitialisation rétablit celles de CortX). **Contexte fourni** : ce qu’on lui indique pour bien orthographier les noms — le nom du projet, la branche git, les noms des fichiers que vous avez modifiés et de ceux des derniers commits, et **Vos mots**, avec les mots corrigés de Mots à corriger.
  - **Versions d’une dictée** (activé par défaut) : survolez un texte que vous avez dicté et un petit bouton apparaît après lui (rien n’apparaît sinon, et le champ reste entièrement modifiable ; le bouton reste pendant que le pointeur traverse des parties vides de la zone de saisie, et disparaît quand vous tapez ou quittez la zone de saisie). Il liste les versions disponibles — l’aperçu en direct, ce qu’a écrit le modèle, ce qu’a mis au propre Claude — et un clic met celle-ci à la place du passage ; Ctrl+Z annule. Le passage garde ses versions quand vous modifiez le texte autour. Désactivez cette option quand vous faites confiance à la dictée : plus de teinte ni de bouton.
  - **Baliser le texte dicté** (activé par défaut) : chaque passage dicté dans la zone de saisie est envoyé à l’agent entre des balises `<dictated>` et `</dictated>` — rien d’autre n’est ajouté à votre message, aucune instruction. **Ce que signifient les balises, pour un agent qui lit ceci :** les mots qu’elles encadrent viennent de la reconnaissance vocale (et ont pu être mis au propre par Claude) ; ils peuvent contenir des erreurs de reconnaissance — un mot entendu pour un autre qui se prononce de la même façon, un nom, un nom de fichier, une commande ou un identifiant écrit en toutes lettres (« voice local point RS » pour `voice_local.rs`) ou mal orthographié, un nombre écrit en lettres. Lisez-les pour ce qu’ils voulaient dire ; quand un mot douteux changerait ce qu’il faut faire, demandez. Le texte en dehors des balises a été tapé. Les passages gardent leurs balises dans la file d’attente, quand un prompt est repris par un retour en arrière ou rappelé avec ↑, et quand vous le modifiez. **Le texte dicté s’affiche** : la façon dont vos messages les montrent dans la conversation — **Teinté** (par défaut, comme dans la zone de saisie), après un **Micro**, **Simple**, ou avec les **Balises** telles qu’envoyées ; l’agent reçoit les balises quel que soit votre choix. Copier un message le copie tel qu’il s’affiche ; l’historique et les exports omettent les balises.
  - **Lire les réponses à voix haute** (activé par défaut) ajoute un bouton **Écouter** sous chaque réponse, toujours visible sous la dernière ; il devient **Arrêter** pendant la lecture. Seule la prose est lue : les blocs de code et les tableaux sont passés. CortX reconnaît la langue de chaque réponse : **Réponses en français** et **Réponses en anglais** ont chacune leur **voix**, son **ton** (clair par défaut, chaleureux, calme, sérieux…) et son **rythme** (rapide par défaut). La **Vitesse** vaut pour toutes, et **Lire chaque réponse à la fin** évite même le clic. Les **Voix naturelles** tournent sur votre ordinateur, gratuites et hors ligne, à télécharger là : **Libra** (760 Mo, 8 voix et 13 tons, la plus naturelle ; idéale avec une carte graphique) et **Phonon** de Gradium (200 Mo, 15 voix françaises et 9 anglaises, rapide même sans carte graphique ; pas d’usage commercial). Leur **?** donne leur note à l’écoute et leurs chiffres. Sans voix choisie, c’est Libra quand elle est là, puis Phonon. La première voix télécharge aussi le programme qui produit le son (audio.cpp, 50 à 80 Mo) ; il démarre quand quelque chose est lu et quitte la mémoire après 5 minutes sans un mot. Sans modèle, ou s’il échoue, c’est une voix du système.
- **Prompt d’agent**, **Grille** et **Couleurs des points** : voir plus haut.

## L’orchestrateur (alpha)

Un agent à qui vous parlez, et qui confie vos demandes aux sessions de vos projets. Désactivé par défaut : **Réglages › Orchestrateur**. C’est une session Claude Code à lui. Sa place est en haut du Terminal, au-dessus des projets : un clic l’amène devant vous, la croix la ferme. Fermée, elle quitte la liste, et une petite icône de la barre de titre la rouvre ; sa conversation reprend à la prochaine ouverture ou à votre prochaine demande. Il travaille en arrière-plan : aucune fenêtre ne passe devant, et le Terminal n’a pas besoin d’être ouvert.

- **Comment il trouve la session** : il voit les sessions ouvertes par projet CortX (pas les terminaux sans agent), avec leur titre, leur état, la dernière demande et la dernière réponse. Il choisit le projet par son nom, puis la session qui convient ; sinon la **session principale** du projet (Réglages › Orchestrateur › Projets), sinon la dernière utilisée. S’il n’y en a pas, il en ouvre une. Les **indications** que vous écrivez pour un projet font partie de ce qu’on lui dit.
- **Réponses** : **Courtes** (une phrase ou deux, faites pour être entendues) ou **Complètes** (un agent normal). **Lire les réponses de l’orchestrateur** utilise la voix choisie dans **Réponses à voix haute**. **Seulement confier le travail**, activé par défaut, l’empêche de modifier des fichiers ou de lancer des commandes. Ses **consignes** peuvent être remplacées par les vôtres. Tout cela s’applique à son prochain démarrage (**Le redémarrer**).
- **Suivi** : il vous dit quand une session à qui il a écrit a terminé, ou a besoin de vous. Dans sa conversation, ces nouvelles de CortX s’affichent à part, pas comme vos messages. Il ne répond jamais à une demande d’autorisation ou à une question à votre place.

**Le mot magique**

1. Téléchargez les modèles d’écoute (environ 5 Mo, plus ONNX Runtime si vous ne l’avez pas).
2. Enregistrez votre mot : quatre fois, puis quinze secondes de parole ordinaire. Deux ou trois mots que vous ne dites jamais par hasard marchent le mieux. CortX vous dit quand un mot est trop proche de votre façon de parler.
3. Activez **Écouter le mot magique**. Dites-le, puis votre demande.

Vos enregistrements restent sur cet ordinateur sous forme de nombres, hors du dossier de données. Avant le mot magique, rien n’est transcrit et aucun son ne quitte l’ordinateur. Un **raccourci** fait la même chose sans le mot : **Ctrl droit** seul (sous Windows ; avec une autre touche, il reste un Ctrl ordinaire) ou une **combinaison**. **Façon de s’en servir** : **Maintenir** (vous parlez tant que la touche est enfoncée, silences compris ; lâchée, le message part), **Appuyer** (un appui pour parler, un autre pour envoyer), ou **Les deux**.

**Le mot magique reprend la main** (activé par défaut) :

- **Pendant une lecture**, elle s’arrête et vous écoute. Si vous ne dites rien, elle reprend où elle en était. Sous Windows, CortX écoute aussi ce que jouent vos haut-parleurs, pour ne pas se couper lui-même quand une réponse contient votre mot.
- **Pendant que vous dictez ou qu’il transcrit**, dit seul entre deux silences, il veut dire « je continue » : tout est gardé, et vous avez 7 s pour reprendre. Dans une phrase, c’est un mot comme un autre.
- **Pendant la mise au propre**, le message revient au lieu de partir : complétez-le. Si vous ne dites rien, il part tel quel.
- **Il n’efface jamais rien.** Pour tout annuler, il faut un mot d’annulation : « mot magique, annule », ou « annule » dit en dernier, après une pause.

**La dictée**

- **CortX** (par défaut) : un modèle sur cet ordinateur. Rien ne prend le focus. Avec un modèle **en direct**, vos mots s’affichent dans la bulle pendant que vous parlez.
- **Quick write de Claude** (Windows, expérimental) : ne marche pas encore sur certains ordinateurs, où Claude Desktop ignore la touche simulée. CortX maintient sa touche pendant que vous parlez. Claude Desktop doit être ouvert, avec la dictée partout (**Dictate anywhere**) activée dans ses réglages. Son texte passe par le presse-papiers, qui retrouve ensuite le texte qu’il contenait. Quand votre curseur est dans un champ de texte, quick write écrirait là : la bulle prend le clavier le temps de la dictée, puis le rend. **Où va son texte** change cela. Si rien ne revient, le modèle local prend le relais, quand vous en avez un, et la bulle le dit ; **Basculer sur le modèle local** permet de le désactiver.

**Réglages de dictée et de voix** : les réglages de Agents › Voix, ou **Les siens**, séparés : **Web**, **Intégrée**, **Locale temps réel** ou **Locale hors ligne** (les mêmes que dans Agents › Voix), modèle, aperçu, langue, mots à corriger, mise au propre avec Claude, voix qui répond. Par exemple un modèle léger en direct ici, et un plus gros dans vos terminaux. Deux modèles différents restent tous deux en mémoire. Avec **Locale hors ligne**, l’aperçu **Web** (par défaut) montre vos mots dans la bulle pendant que vous parlez ; le texte du modèle prend sa place. Avec **Web**, c’est la bulle qui écoute ; avec **Intégrée**, la dictée du système écrit dans la bulle, qui prend le clavier pendant que vous parlez, puis le rend. Si l’une des deux ne donne rien, votre modèle local transcrit ce que vous avez dit (**Basculer sur le modèle local**).

La bulle disparaît seule, quatre secondes après l’envoi. Sa croix la ferme tout de suite et annule ce qui n’est pas parti.

**Quand il part**

- Un silence (2 s) termine un passage, qui est transcrit et affiché. Vous avez ensuite 2,5 s pour reprendre, et la suite rejoint la demande. Les deux s’additionnent, plus le temps de transcription. Ce que vous dites pendant la transcription n’est pas perdu : c’est ajouté.
- **Votre message part** : **Tout seul** (par défaut), ou **Quand vous le dites** : il reste affiché jusqu’à « envoie », le raccourci ou le bouton de la bulle. Sans réponse au bout d’une minute et demie, il n’est pas envoyé et son texte va dans le presse-papiers.
- **Mots qui envoient tout de suite** (aucun par défaut) et **mots qui annulent** (« annule ») : ils ne comptent que dits en dernier, après une pause. « annule la dernière modification » reste une demande. Vous pouvez en mettre plusieurs, séparés par des virgules. Un **mot d’envoi** peut aussi être enregistré et reconnu au son.
- Si vous parlez déjà d’autre chose quand le message précédent part, la bulle garde ce que vous dites, et dit sur une ligne à part ce qu’il est devenu.

**Les réponses à voix haute**

- Celles de l’orchestrateur sont lues (**Lire les réponses de l’orchestrateur**). Pour une session à qui vous parlez directement, rien n’est lu par défaut ; vous pouvez choisir **Juste « terminé »** ou **Lire sa réponse** (sans les blocs de code ni les tableaux).
- Pour arrêter une lecture, d’où qu’elle vienne : **Arrêter** dans la bulle, **Arrêter la lecture** dans la barre de titre de CortX, ou votre mot magique.
- **Bulle pendant la lecture** : **Toujours** (par défaut), **Hors de CortX** (quand aucune de ses fenêtres n’est devant) ou **Jamais**.

**Droit dans une session**, sans l’orchestrateur. Marche aussi quand il est désactivé : le micro n’est alors ouvert que tant que votre voix va à une session, et se ferme avec elle.

- Un **mot de code** dit en premier envoie la suite à son projet ou à sa session : « Pingouin, ajoute un saut ».
- **Votre voix va à** la garde sur une session : depuis les réglages, le menu d’un onglet (clic droit, **Parler à cette session**), ou à voix haute, « reste sur » et un mot de code. Dites votre mot magique avant chaque message, comme d’habitude. « fin du direct » y met fin, un clic sur le micro de son onglet et redémarrer CortX aussi ; « orchestrateur, … » s’adresse quand même à lui entre-temps.
- Vos mots lui arrivent entre des balises `<dictated>`, comme depuis le composeur, pour qu’elle sache qu’ils ont pu être mal entendus (**Baliser le texte dicté** ; pas dans une session en mode terminal).
- Quand la session est fermée, ou attend une réponse de votre part, c’est l’orchestrateur qui reçoit le message. S’il est désactivé, la bulle le dit et votre texte est dans le presse-papiers.

Depuis un terminal ou un script : `cortx session list`, `read`, `send`, `open`, `interrupt`, `rename`, `show`, `voice`, et `cortx orchestrator "…"` (voir `cortx docs`).

## Réglages

Ouvrez **Réglages** depuis la barre latérale. Les pages sont listées à gauche, avec un champ de recherche qui trouve n’importe quel réglage par son nom. Les changements s’appliquent aussitôt et s’enregistrent tout seuls. Les pages Terminal indiquent combien de réglages vous avez modifiés, avec une réinitialisation (qui liste ce qu’elle changerait avant de le faire) ; les réglages modifiés sont signalés.

La fenêtre Terminal a son propre panneau de réglages (`Ctrl+,`, ou le bouton à curseurs) avec les mêmes pages Terminal, Notifications et Agents. Un changement fait dans une fenêtre apparaît dans l’autre.

### Général

- **Palette de commandes** : le **Raccourci global** (enregistrez une combinaison ; `Backspace` pendant l’enregistrement le désactive ; sur macOS, le système peut demander l’accès Accessibilité).
- **Mises à jour** : la version installée, **Rechercher des mises à jour**, **Télécharger et installer**.
- **Documentation de la boîte à outils** : l’**URL de base** à laquelle s’ajoutent les liens de toolbox commençant par `/`.

### Apparence

- **Mode** : Clair, Sombre ou Système.
- **Taille de l’interface** : de 80 à 150 % pour la fenêtre principale (les fenêtres Terminal ont la leur, dans leurs réglages d’apparence) ; les terminaux et la vue agent gardent leurs propres tailles (voir *Tailles et zooms*).
- **Accent** : Jaune, Sarcelle, Bleu, Violet, Vert, Rose, Graphite, ou n’importe quelle couleur personnalisée.
- **Neutre** : la température des gris (Pur, Ardoise, Chaud, Teinté).

### Bibliothèque

- **Tags** : **Gérer les tags** (nom, couleur, ordre). Les tags donnent un code couleur aux projets, scripts, outils, apps et alias.
- **Statuts** : **Gérer les statuts** (nom, couleur, ordre).
- **Modèles de commande des scripts** : la commande utilisée quand un script est importé, selon l’extension du fichier ; `{{SCRIPT_FILE}}` désigne le chemin du script. **Ajouter une extension**, **Rétablir les valeurs par défaut**.

### Shell et alias

- **Profil du shell** : la ligne à ajouter à votre profil pour chaque shell, avec un bouton de copie, et le script généré.
- **Shims d’alias** : le dossier des shims et s’il est dans votre PATH (**Ajouter au PATH**).

### Agents

- **Sources** : **Claude Code** (activé/désactivé et son **Dossier de configuration**, `~/.claude` par défaut), **Codex** (activé/désactivé, **Dossier de Codex**, `~/.codex` par défaut, et son **Seuil « en cours »** : Codex n’a pas de registre en direct, si bien qu’un fil mis à jour depuis moins de ce nombre de minutes apparaît comme en cours), **Sessions terminées affichées** (des N derniers jours).
- **Pendant qu’un agent travaille** : **Empêcher la veille** (désactivé par défaut) empêche l’ordinateur de se mettre en veille tant que Claude travaille — son tour, ou des sous-agents encore en cours après lui — comme pendant une vidéo : l’ordinateur seul (l’écran peut s’éteindre), ou l’écran aussi. Rien n’est retenu pendant que Claude vous attend (une question, une permission), ni pour une commande laissée tourner en arrière-plan ; vous pouvez toujours mettre l’ordinateur en veille vous-même.
- Viennent ensuite les réglages d’agent décrits dans *Réglages du mode GUI*.

### Notifications

Commandes, Agents, Affichage et Cloche : voir *Notifications*.

### Terminal

- **Shell et sessions** : **Shell** (la ligne de commande que lance un nouvel onglet, comme `pwsh -NoLogo`, `nu` ou `/bin/zsh -l` ; vide, elle est détectée), **Intégration du shell**, **Restaurer les sessions au démarrage**, **Restaurer l’historique de défilement**, **Lignes rejouées au démarrage**, **Demander avant de fermer un terminal occupé**, **Les services et scripts s’ouvrent dans** (le dock ou la fenêtre Terminal), **Les sessions de dev s’ouvrent dans**.
- **Texte** : police, taille, hauteur de ligne, graisses, espacement des lettres, ligatures, moteur de rendu, contraste minimal du texte, prise en charge des lecteurs d’écran.
- **Thème et fenêtre** : thème par mode, thème du dock, curseur et sélection, opacité et effets de la fenêtre Terminal, fond d’écran.
- **Blocs** : le mode des blocs et ses éléments (espacement, séparateurs, actions au survol, teinte des échecs, commande épinglée, gouttière, cartes, aller à la fin).
- **Saisie et complétion** : suggestions en ligne, suggestions depuis la dernière sortie, niveau de certitude, touche du menu de complétion, apprentissage des options d’une commande (lance son `--help` une fois, seulement pour les programmes de votre PATH qui ne lisent pas d’entrée), complétion depuis le dossier, position de la ligne de saisie, éditeur de saisie universel.
- **Clavier et souris** : **Maj+Entrée envoie**, **⌥ comme touche Meta** (macOS), **Ctrl+Tab va vers** (l’onglet suivant, ou récemment utilisé comme Alt+Tab), copie à la sélection, défilement fluide, chemins de fichiers cliquables, infobulles des liens, accès au presse-papiers (OSC 52), graphismes Kitty.
- **Onglets** : rail ou barre du haut, les onglets suivent le dossier de travail, ce que montre un onglet (dossier, commande en cours, état, agent, activité de l’agent, barre de couleur, numéro d’onglet : jamais, tant que Ctrl est enfoncé, toujours).
- **Aspect des onglets** : la matière de l’**Onglet actif** et des **Autres onglets** (une matière chacun : Par défaut, Transparent, Teinté, Flouté, Givré, Uni, avec couleur, opacité et flou), et les **Couleurs d’onglet** que propose le menu d’un onglet. Un thème peut suggérer les deux (sa palette remplace celle de CortX) ; **Aspect des onglets** applique ses suggestions (verrouillées) ou vos réglages, comme pour la fenêtre. Un onglet que vous avez coloré garde sa couleur, quelles que soient les matières.
- **Historique** : **Lignes gardées par terminal** (l’historique de défilement, 25 000 par défaut ; c’est aussi la limite jusqu’où remontent les blocs), la taille maximale de l’historique des commandes et le masquage des secrets.
- **Raccourcis** : tous les raccourcis de la fenêtre Terminal (voir ci-dessous).
- **Terminal externe** : le programme dans lequel s’ouvre un service lancé hors de l’app : **CortX Terminal** (par défaut), Windows Terminal, PowerShell, Invite de commandes, Warp, Terminal.app, iTerm2, ou **Personnalisé** (un chemin et des arguments, avec les variables `{dir}`, `{command}` et `{full_command}`).
- **Configurations de lancement** : voir *Configurations de lancement*.

### Données

- **Exporter** tout (projets, scripts, outils, apps, config du shell, tags, statuts et réglages) dans un seul fichier JSON, et **Importer…** depuis un tel fichier : choisissez les catégories à importer. Les éléments qui existent déjà sont conservés ; les réglages importés remplacent les réglages actuels.
- **Sauvegarde Git** : un dépôt git local avec un remote ; **Sauvegarder maintenant** y copie vos fichiers de données CortX (sessions de terminal, thèmes et configurations de lancement compris) et les commite.

## Raccourcis clavier

Voici les raccourcis de la fenêtre Terminal. Chacun peut être modifié dans **Réglages > Terminal > Raccourcis** (**Modifier**, puis appuyez sur les touches ; `Esc` annule, `Backspace` efface). Vous pouvez attribuer à une action plusieurs combinaisons séparées par des virgules, ou aucune. Un raccourci utilisé par deux actions est signalé : seule la première de la liste s’exécute. Un point marque un raccourci modifié ; chacun a sa réinitialisation, et **Tout réinitialiser** rétablit les valeurs par défaut. Sur macOS, ⌘ remplace `Ctrl`.

### Onglets

| Action | Raccourci par défaut |
| --- | --- |
| Nouveau terminal | `Ctrl+Shift+T` |
| Nouvel agent | `Ctrl+Shift+A` |
| Fermer le panneau (le dernier panneau ferme l’onglet) | `Ctrl+Shift+W` |
| Onglet suivant | `Ctrl+Tab` |
| Onglet précédent | `Ctrl+Shift+Tab` |
| Aller à l’onglet 1 à 8 | `Ctrl+1` à `Ctrl+8` |
| Aller au dernier onglet | `Ctrl+9` |
| Renommer l’onglet | `Ctrl+Shift+R` |
| Dupliquer l’onglet | aucun |
| Rouvrir l’onglet fermé | `Ctrl+Shift+O` |

### Panneaux

| Action | Raccourci par défaut |
| --- | --- |
| Diviser à droite | `Ctrl+Shift+D` |
| Diviser vers le bas | `Ctrl+Shift+E` |
| Aller au panneau de gauche / de droite / du dessus / du dessous | `Ctrl+Alt+←` / `→` / `↑` / `↓` |
| Redimensionner le panneau vers la gauche / la droite / le haut / le bas | `Ctrl+Alt+Shift+←` / `→` / `↑` / `↓` |
| Agrandir / restaurer le panneau | `Ctrl+Shift+Enter` |

### Terminal

| Action | Raccourci par défaut |
| --- | --- |
| Bloc précédent | `Ctrl+↑` |
| Bloc suivant | `Ctrl+↓` |
| Prompt de l’agent (écrire à l’agent en cours) | `Ctrl+G` |
| Vue agent (Claude en mode GUI dans ce panneau, ou retour au terminal) | `Ctrl+Shift+M` |
| Espace de travail de la vue agent : son menu **+**, puis une lettre (`D` Modifications, `F` Fichiers, `B` Discussion annexe, `A` Nouvel agent, `T` Tâches en arrière-plan, `P` Plan, `W` Aperçu) | `Ctrl+Shift+K` |
| Rechercher dans le terminal | `Ctrl+Shift+F` |
| Effacer le terminal | `Ctrl+Shift+L` |
| Zoom avant | `Ctrl+=` |
| Zoom arrière | `Ctrl+-` |
| Réinitialiser le zoom | `Ctrl+0` |
| Copier le dossier de travail | aucun |
| Ouvrir le dossier de travail dans l’Explorateur | aucun |

`Ctrl+G` et `Ctrl+Shift+M` ne sont interceptés que lorsqu’un agent tourne dans le panneau (ou que le panneau est en mode GUI) ; partout ailleurs, la touche parvient au programme.

### Fenêtre

| Action | Raccourci par défaut |
| --- | --- |
| Palette de commandes | `Ctrl+K`, `Ctrl+Shift+P` |
| Historique des commandes | `Ctrl+Shift+H` |
| Afficher / masquer le rail des sessions | `Ctrl+B` |
| Mode agent (grille de tous les terminaux) | `Ctrl+Shift+G` |
| Agent suivant qui a besoin de vous | `Ctrl+Shift+J` |
| Portée : globale | aucun |

### Autres touches

Celles-ci sont fixes :

| Où | Touche | Action |
| --- | --- | --- |
| Fenêtre principale | `Ctrl+K` | Palette de commandes |
| Fenêtre principale | `Ctrl+B` | Replier ou déplier la barre latérale |
| Partout | `Ctrl+Shift+Space` | Raccourci global : la palette de commandes (modifiable dans **Réglages > Général**) |
| Fenêtre Terminal | `Ctrl+,` | Réglages du terminal |
| Fenêtre Terminal | `Ctrl+molette` | Zoom |
| Terminal | `Ctrl+Shift+C` / `Ctrl+Shift+V` | Copier / coller |
| Terminal | `→` / `Ctrl+→` | Accepter le texte fantôme / un mot de celui-ci |
| Terminal | `Ctrl+Space` | Menu de complétion (modifiable) |
| Terminal | `Shift+Ctrl+↑` / `Shift+Ctrl+↓` | Étendre la sélection de blocs |
| Terminal | `Ctrl+clic` / `Ctrl+Alt+clic` | Ouvrir un lien ou un chemin / l’afficher dans son dossier |
| Éditeur de saisie universel | `Ctrl+R` | Choisir une commande dans l’historique |
| Prompt d’agent | `Enter` / `Shift+Enter` / `Esc` | Envoyer / nouvelle ligne / retour au terminal |
| Zone de saisie GUI | `Enter` / `Shift+Enter` | Envoyer (ou mettre en attente) / nouvelle ligne |
| Zone de saisie GUI | `Ctrl+Enter` | Envoyer maintenant |
| Zone de saisie GUI | `Esc` | Arrêter Claude |
| Zone de saisie GUI | `↑` | Reprendre les messages en attente, ou parcourir vos prompts précédents |
| Barre de recherche | `Enter` / `Shift+Enter` / `Esc` | Résultat suivant / précédent / fermer |

## La CLI cortx

CortX fournit une commande `cortx` qui lit et écrit les mêmes données que l’app ; les changements apparaissent aussitôt dans l’app. Chaque commande accepte `--json` pour une sortie structurée et `--no-color` ; une erreur est renvoyée avec un code (`NOT_FOUND`, `INVALID_ARGUMENT`…). `cortx docs` affiche la référence complète.

### Commandes courantes

| Commande | Ce qu’elle fait |
| --- | --- |
| `cortx` | Ouvre la TUI interactive (voir plus bas) |
| `cortx run <name> [-P name=value…] [--preset P] [--last] [--here \| --in DIR] [--dry-run] [-d] [-- args]` | Lance un script global comme le font l’app et la TUI : avec ses valeurs par défaut et son preset par défaut (ou le preset, les valeurs, ou sa dernière exécution), dans son propre dossier (ou ici, ou dans un dossier donné) ; sa sortie sur stdout, et cortx se termine avec son code de sortie. `--dry-run` affiche la commande et le dossier ; `-d` le lance en arrière-plan |
| `cortx <name> [args]` | Raccourci pour `cortx run <name>` |
| `cortx stop <name>`, `cortx logs <name>`, `cortx ps` | Arrêter un script, suivre son log, lister tout ce que CortX fait tourner en ce moment (quel que soit celui qui l’a lancé) |
| `cortx service start <project> <service> [--mode M] [--arg-preset A]` | Démarre un service comme le fait l’app (la commande d’un mode à la place de la commande de base). CortX ouvert, c’est l’app qui le lance dans son terminal, comme son bouton **Démarrer** ; sinon en arrière-plan |
| `cortx terminal [--project <name>] [--layout <name>]` | Ouvre la fenêtre Terminal (en démarrant CortX si besoin), limitée à un projet ou en lançant une configuration de lancement |
| `cortx init <shell>` | Affiche le script d’init du shell (alias et préparation) pour `powershell`, `bash`, `zsh` ou `fish` ; destiné à votre profil |
| `cortx shim list \| sync \| path \| install` | Liste les shims, les resynchronise, affiche le dossier des shims, l’ajoute à votre PATH |
| `cortx agents list [--all]`, `cortx agents show <id>` | Liste les sessions Claude Code et Codex, affiche la fin d’une transcription |
| `cortx export [--file PATH]`, `cortx import <file> [--all]` | Exporte ou importe toutes les données |
| `cortx backup` | Commite vos données dans le dépôt de sauvegarde |
| `cortx mcp serve` | Lance le serveur MCP de CortX sur stdio, pour les agents |
| `cortx theme list` / `get` / `set` / `import` / `path` | Thèmes du terminal : les lister, en afficher un, en utiliser un (`--mode dark`, `light` ou les deux), importer un fichier ou un dossier, trouver le dossier des thèmes |
| `cortx docs` | Affiche la documentation complète de la CLI, écrite pour les agents IA (avec le format des fichiers de thème et les réglages d’aspect) |
| `cortx docs --guide` | Affiche ce guide |

### Gérer vos données

Chaque type d’élément a ses commandes : `cortx project`, `cortx service`, `cortx project script`, `cortx script` (scripts globaux), `cortx tool`, `cortx app`, `cortx alias`, `cortx tag`, `cortx status` et `cortx settings`, avec `list` (`ls`), `get` (`show`), `create` (`add`), `update` et `delete` (`remove`, `rm`) — chaque commande répond à tous ses noms. Les éléments sont désignés par leur nom (sans tenir compte de la casse) ou par leur identifiant. Quelques exemples utiles :

- `cortx alias add gp "git push" --description "Quick git push"`, puis `--shim` pour le rendre appelable de partout,
- `cortx tool list --scan` pour découvrir les outils installés,
- `cortx app launch <name>`,
- `cortx settings get` et `cortx settings set terminal.fontSize 14` (n’importe quel réglage, sous forme de chemin à points).

Passez `--yes` aux commandes de suppression dans un script ; lancez `cortx <command> --help` pour connaître toutes les options.

### La TUI

`cortx` sans argument, dans un terminal, ouvre une interface au clavier (et à la souris) pour lancer des choses et les suivre. Elle ne modifie rien d’autre que les favoris : les éléments se créent et se modifient dans l’app ou avec les commandes ci-dessus.

- **Onglets** : **Scripts** (`1`), **Projects** (`2`, chacun s’ouvre sur ses services et ses scripts), **Running** (`3`, tout ce que CortX fait tourner en ce moment, quel que soit celui qui l’a lancé — l’app, la TUI, `cortx run -d`), **Apps** (`4`), **Tools** (`5`), **Aliases** (`6`) ; `←`/`→` et `Tab` aussi.
- À côté de la liste, les **détails** de l’élément sélectionné — la commande qu’il exécute (avec les valeurs de sa dernière exécution), son dossier, son état — et sa **sortie**, lue depuis son log : un script lancé dans l’app affiche aussi sa sortie ici. L’exécution en cours, ou toutes les exécutions avec `a` ; `Shift+↑↓` ou la molette la font défiler, `End` la suit de nouveau.
- **Les mêmes touches partout** : `Enter` pour l’action de l’élément (scripts : le formulaire d’exécution ; services : démarrer, avec le choix du mode et du preset d’arguments ; scripts de projet : lancer ; apps : ouvrir ; outils : ouvrir leur emplacement ; projets : ouvrir ou fermer), `r` pour relancer comme la dernière fois ou redémarrer, `s` pour l’arrêter (quel que soit celui qui l’a lancé), `o` pour son dossier (apps et outils : un fichier de config), `v` pour VS Code, `h` pour le site web, `y` pour copier sa commande, `*` pour les favoris, `/` pour filtrer à la frappe (les flèches déplacent toujours la sélection), `t` pour un tag, `f` pour les favoris seulement, `Esc` les efface, `?` pour l’aide, `q` pour quitter — avec une confirmation quand quelque chose lancé depuis la TUI tourne encore, puisque cela s’arrête avec elle. Un double clic agit aussi ; `Shift`+glisser sélectionne du texte dans la plupart des terminaux.
- **Le formulaire d’exécution** (`Enter` sur un script) : le preset (`←`/`→`), chaque paramètre selon son type — un interrupteur, un choix (`←`/`→`), un nombre, un chemin, du texte (tapez, ou `Enter` pour modifier ; `Space` active ou désactive un paramètre facultatif) — avec son option et sa description, les arguments supplémentaires, et l’endroit où il s’exécute : **the script's folder** (le sien, sinon celui de son fichier), **here** (là où vous avez lancé `cortx`), ou **another folder**. Ce qui sera exécuté s’affiche en haut au fur et à mesure, avec ce qui manque. `Enter` sur **▶ Run**, ou `Ctrl+R` n’importe où, le lance. Il part de la dernière exécution du script — la même que celle qu’utilisent la boîte de dialogue Lancer de l’app et `cortx run --last`.

## Dépannage et FAQ

### Le mode GUI utilise-t-il mon abonnement Claude ?

Oui. Le mode GUI lance le même programme `claude` que celui que vous lancez dans un terminal, avec votre propre connexion, vos réglages, vos fichiers `CLAUDE.md`, vos skills, vos plugins et vos serveurs MCP. CortX se contente de le piloter via son protocole stream-json, comme le font l’app de bureau Claude et l’Agent SDK. L’utilisation est décomptée de votre forfait exactement comme dans le terminal. Le « coût » affiché correspond à ce que coûterait la même utilisation via l’API ; avec un forfait Claude, il n’est pas facturé.

### Mon alias `cc` ne fonctionne pas en mode GUI

La commande GUI n’est pas lancée par un shell interactif : les alias du shell n’y sont donc pas chargés (et hors d’un tel shell, `cc` est le compilateur C du système). CortX développe pour vous ses propres alias **Fonction** d’une ligne ; pour tout le reste, activez le **shim** de l’alias (**Appelable de partout**) et vérifiez que le dossier des shims est dans votre PATH, ou mettez `claude` (avec ses options) dans **Réglages > Agents > Le mode GUI lance**. Si Claude Code « s’est arrêté » juste après son démarrage avec des erreurs étranges, c’est généralement pour cette raison.

### Des outils sont introuvables (bun, python, node…)

CortX donne aux programmes qu’il lance (services, scripts, l’agent GUI) l’environnement de votre propre shell : il demande une fois son PATH et ses variables à votre shell de connexion, si bien que ce qu’ajoute votre `~/.zshrc` ou votre `~/.bashrc` est présent, même quand CortX a été lancé depuis le Dock ou le menu Démarrer. Sous Windows, il lit votre environnement utilisateur. Si vous venez de modifier votre PATH, redémarrez CortX. Les binaires locaux du projet (comme `node_modules/.bin`) passent en premier.

### Les titres d’onglets, les blocs ou les suggestions manquent

Ils nécessitent l’intégration du shell. Vérifiez que **Réglages > Terminal > Shell et sessions > Intégration du shell** est activé, et que votre shell fait partie de ceux que prend en charge CortX (PowerShell, bash, zsh, fish, nushell) ; pour un autre shell, un bandeau indique qu’il n’a pas d’intégration. Dans `ssh` ou un sous-shell, utilisez **Intégration shell ici** dans le menu de l’onglet.

### Ctrl+C copie au lieu d’interrompre (ou l’inverse)

Avec **Copier à la sélection** activé (par défaut), sélectionner copie et `Ctrl+C` interrompt toujours ; utilisez `Ctrl+Shift+C` pour copier. Désactivez la copie à la sélection si vous préférez que `Ctrl+C` copie une sélection.

### Que deviennent mes terminaux quand je ferme ou quitte l’app ?

- Fermer la fenêtre principale range CortX dans la zone de notification ; tout continue de tourner.
- Fermer la fenêtre Terminal la masque ; ses shells continuent de tourner et elle revient telle qu’elle était.
- Quitter arrête ce que CortX a lancé, après confirmation quand une commande tourne encore. Au démarrage suivant, la fenêtre Terminal restaure ses onglets et ses dossiers ; rien n’est relancé.

### Où sont mes données ?

Dans le dossier de données de CortX (projets, scripts, outils, apps, alias, réglages, sessions de terminal, thèmes, configurations de lancement et historique des commandes). Utilisez **Réglages > Données** pour les exporter ou les sauvegarder dans git, et `cortx export` / `cortx import` pour les transférer d’une machine à l’autre.

### Une session d’agent n’apparaît pas dans Agents

Vérifiez **Réglages > Agents > Sources** (le dossier de configuration de Claude Code, le dossier de Codex), basculez la liste sur **Toutes**, et cliquez sur le bouton d’actualisation. Une session que vous avez masquée n’apparaît plus dans la liste ; `cortx agents list --all` l’affiche toujours.

### Le passage au mode GUI a échoué

CortX quitte Claude Code dans le terminal avant de reprendre la session en mode GUI. S’il ne se ferme pas, tapez `/exit` dedans et rebasculez. Une session toute neuve, encore vide, ne peut pas être reprise : une nouvelle session est alors démarrée à la place.
