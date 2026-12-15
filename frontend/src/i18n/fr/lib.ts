import type { CopyTarget, lib as en } from '../en/lib.ts';

/** `la commande`, `le bloc`, `les 3 blocs en Markdown` — and whether it is plural, for agreement. */
function copyNoun(target: CopyTarget): { the: string; bare: string; feminine: boolean; plural: boolean } {
  const md = target.markdown ? ' en Markdown' : '';
  switch (target.what) {
    case 'command':
      return { the: 'la commande', bare: 'Commande', feminine: true, plural: false };
    case 'output':
      return { the: 'la sortie', bare: 'Sortie', feminine: true, plural: false };
    case 'selection':
      return { the: 'la sélection', bare: 'Sélection', feminine: true, plural: false };
    case 'block': {
      const count = target.count ?? 1;
      return count <= 1
        ? { the: `le bloc${md}`, bare: 'Bloc', feminine: false, plural: false }
        : { the: `les ${count} blocs${md}`, bare: `${count} blocs`, feminine: false, plural: true };
    }
  }
}

/** Texts shown from outside components: lib, stores, hooks (toasts, notifications). */
export const lib: typeof en = {
  /** The tab colours' names. */
  tabColors: {
    teal: 'Sarcelle',
    emerald: 'Émeraude',
    sky: 'Ciel',
    blue: 'Bleu',
    indigo: 'Indigo',
    violet: 'Violet',
    pink: 'Rose',
    coral: 'Corail',
    amber: 'Ambre',
    slate: 'Ardoise',
  },
  blocks: {
    status: {
      prompt: 'Prompt',
      running: 'En cours',
      finished: 'Terminé',
      succeeded: 'Réussi',
      failed: (code: number) => `Échec · code ${code}`,
    },
    exit: (code: number) => `code ${code}`,
    foldLabel: (count: number) => (count <= 1 ? `${count} ligne masquée` : `${count} lignes masquées`),
    actions: {
      copyCommand: 'Copier la commande',
      copyOutput: 'Copier la sortie',
      copyBlock: 'Copier la commande et la sortie',
      copyMarkdown: 'Copier en Markdown',
      rerun: 'Relancer',
      reinput: 'Remettre dans le prompt',
      fold: 'Replier la sortie',
      unfold: 'Déplier la sortie',
      selectText: 'Sélectionner le bloc',
      scrollTop: 'Aller en haut du bloc',
      scrollBottom: 'Aller en bas du bloc',
      filter: 'Filtrer la sortie',
      stopFiltering: 'Arrêter le filtre',
      more: 'Plus',
      moreActions: 'Plus d’actions',
    },
    hints: {
      busy: 'occupé',
      inputEditor: 'éditeur de saisie',
    },
    filterPlaceholder: 'Filtrer la sortie…',
    filterCount: (shown: number, total: number) => `${shown} sur ${total}`,
    clickToUnfold: 'Cliquer pour déplier',
    foldStrip: (hidden: string) => `${hidden} — cliquer pour déplier`,
    backToTop: (status: string) => `${status} · retour en haut de ce bloc`,
    goToEnd: 'Aller à la fin de ce bloc',
    copy: {
      nothing: (target: CopyTarget) => {
        const n = copyNoun(target);
        return `Rien à copier (${n.the} ${n.plural ? 'sont vides' : 'est vide'})`;
      },
      copied: (target: CopyTarget) => {
        const n = copyNoun(target);
        const done = n.plural ? 'copiés' : n.feminine ? 'copiée' : 'copié';
        return `${n.bare} ${done}${target.what === 'block' && target.markdown ? ' en Markdown' : ''}`;
      },
      failed: (target: CopyTarget) => `Impossible de copier ${copyNoun(target).the}`,
    },
    rerunFailed: 'Impossible de relancer la commande',
    reinputFailed: 'Impossible de remettre la commande dans le prompt',
  },
  keybindings: {
    categories: {
      Tabs: 'Onglets',
      Panes: 'Panneaux',
      Terminal: 'Terminal',
      Window: 'Fenêtre',
    },
    actions: {
      'tab.new': 'Nouveau terminal',
      'tab.newAgent': 'Nouvel agent',
      'tab.close': 'Fermer le panneau (le dernier panneau ferme l’onglet)',
      'tab.next': 'Onglet suivant',
      'tab.prev': 'Onglet précédent',
      'tab.goto1': 'Aller à l’onglet 1',
      'tab.goto2': 'Aller à l’onglet 2',
      'tab.goto3': 'Aller à l’onglet 3',
      'tab.goto4': 'Aller à l’onglet 4',
      'tab.goto5': 'Aller à l’onglet 5',
      'tab.goto6': 'Aller à l’onglet 6',
      'tab.goto7': 'Aller à l’onglet 7',
      'tab.goto8': 'Aller à l’onglet 8',
      'tab.goto9': 'Aller au dernier onglet',
      'tab.rename': 'Renommer l’onglet',
      'tab.duplicate': 'Dupliquer l’onglet',
      'tab.reopen': 'Rouvrir l’onglet fermé',
      'pane.splitRight': 'Diviser à droite',
      'pane.splitDown': 'Diviser vers le bas',
      'pane.focusLeft': 'Aller au panneau de gauche',
      'pane.focusRight': 'Aller au panneau de droite',
      'pane.focusUp': 'Aller au panneau du dessus',
      'pane.focusDown': 'Aller au panneau du dessous',
      'pane.resizeLeft': 'Redimensionner le panneau vers la gauche',
      'pane.resizeRight': 'Redimensionner le panneau vers la droite',
      'pane.resizeUp': 'Redimensionner le panneau vers le haut',
      'pane.resizeDown': 'Redimensionner le panneau vers le bas',
      'pane.maximize': 'Agrandir / restaurer le panneau',
      'block.previous': 'Bloc précédent',
      'block.next': 'Bloc suivant',
      'agent.prompt': 'Prompt de l’agent (écrire à l’agent en cours)',
      'agent.view':
        'Vue agent (Claude en interface graphique dans ce panneau — une nouvelle session si aucune ne tourne — / retour au terminal)',
      'agent.workspace': 'Espace de travail de la vue agent\u00a0: son menu + (Modifications, Fichiers, Discussion annexe, Tâches en arrière-plan…)',
      'terminal.find': 'Rechercher dans le terminal',
      'terminal.clear': 'Effacer le terminal',
      'terminal.zoomIn': 'Zoom avant',
      'terminal.zoomOut': 'Zoom arrière',
      'terminal.zoomReset': 'Réinitialiser le zoom',
      'terminal.copyCwd': 'Copier le dossier de travail',
      'terminal.openCwd': 'Ouvrir le dossier de travail dans l’Explorateur',
      'window.palette': 'Palette de commandes',
      'window.history': 'Historique des commandes',
      'window.rail': 'Afficher / masquer le rail des sessions',
      'window.grid': 'Mode agent (grille de tous les terminaux)',
      'agents.next': 'Agent suivant qui a besoin de vous',
      'window.scopeGlobal': 'Portée\u00a0: globale',
    },
  },
  closeReach: {
    inWindow: (count: number, name: string) => `${count} dans ${name}`,
    and: ' et ',
    inOtherWindows: (total: number, windows: number) => `${total} dans ${windows} autres fenêtres Terminal`,
    question: (subject: string, reach: string | null) => (reach ? `${subject}, dont ${reach}\u00a0?` : `${subject}\u00a0?`),
  },
  materials: {
    theme: { label: 'Par défaut', hint: 'L’apparence propre de CortX, aux couleurs du thème — rien de personnalisé.' },
    clear: { label: 'Transparent', hint: 'Aucun fond\u00a0: ce qui est derrière apparaît tel quel.' },
    tint: { label: 'Teinté', hint: 'La couleur avec une opacité\u00a0; ce qui est derrière reste net.' },
    blur: { label: 'Flouté', hint: 'La couleur avec une opacité\u00a0; ce qui est derrière est flouté.' },
    frosted: {
      label: 'Givré',
      hint: 'Un flou laiteux\u00a0: ce qui est derrière est flouté et éclairci, avec un liseré clair en haut.',
    },
    solid: { label: 'Uni', hint: 'La couleur, opaque\u00a0: rien ne transparaît.' },
  },
  themeGen: {
    variants: {
      dark: { label: 'Sombre', hint: 'Les ombres de l’image comme fond' },
      light: { label: 'Clair', hint: 'Son ton le plus clair comme fond' },
      vivid: { label: 'Vif', hint: 'Sombre, avec la couleur la plus franche en accent' },
      muted: { label: 'Atténué', hint: 'Sombre, avec un accent plus discret' },
      contrast: { label: 'Contraste élevé', hint: 'Tons écartés pour la lisibilité' },
    },
    notAColour: 'Couleur invalide.',
    lowContrast: (ratio: string, what: string, floor: number) => `${ratio}:1 sur le fond\u00a0; ${what} demande ${floor}:1.`,
    what: {
      bodyText: 'le texte courant',
      accent: 'l’accent (CortX l’affiche aussi en texte)',
      dimTone: 'un ton atténué, qui doit rester visible,',
      terminalColour: 'une couleur du terminal',
    },
    wrongDetails: (dark: boolean, details: string) =>
      `Le fond est ${dark ? 'sombre' : 'clair'} mais le thème indique «\u00a0${details}\u00a0». Les surfaces seront décalées dans le mauvais sens.`,
  },
  voice: {
    errors: {
      notAllowed: 'Le micro ou la reconnaissance vocale a été refusé (réglages du système).',
      serviceNotAllowed: 'La reconnaissance vocale n’est pas autorisée ici.',
      network: 'Le service vocal est injoignable (sous Windows, le mode web échoue souvent\u00a0: essayez la dictée Intégrée).',
      audioCapture: 'Aucun micro trouvé.',
      languageNotSupported: 'Cette langue n’est pas prise en charge par la dictée web.',
      failed: (code: string) => `La dictée a échoué (${code}).`,
      noWebRecognition: 'Cette fenêtre n’a pas de reconnaissance vocale web (Linux, ou un système plus ancien).',
      noNative: 'Pas de dictée intégrée sur ce système\u00a0: essayez le mode web.',
      off: 'La dictée est désactivée (Réglages > Agents > Voix).',
    },
    spoken: {
      codeBlock: 'Bloc de code.',
      table: 'Tableau.',
    },
  },
  links: {
    open: 'Ouvrir',
    copy: 'Copier',
    openFolder: 'Ouvrir le dossier',
    code: 'Code',
    copyPath: 'Copier le chemin',
    openPathFailed: 'Impossible d’ouvrir ce chemin',
    openLinkFailed: 'Impossible d’ouvrir ce lien',
    clickHint: (mac: boolean) => (mac ? '⌘ clic' : 'Ctrl clic'),
    clickHintTitle: (mac: boolean) =>
      mac
        ? '⌘-clic sur le lien pour l’ouvrir — un simple clic sélectionne du texte'
        : 'Ctrl-clic sur le lien pour l’ouvrir — un simple clic sélectionne du texte',
  },
  input: {
    ariaLabel: 'Saisie du terminal',
    firstLineKept: 'Seule la première ligne a été conservée',
    firstLinePasted: 'Seule la première ligne a été collée',
    multiLineLater: 'La saisie multiligne arrivera avec U2\u00a0; rien n’est jamais lancé par accident.',
    completion: {
      fromOutput: 'depuis la sortie ci-dessus',
      programSuggested: 'ce que le programme a suggéré',
      sessionAbove: 'session affichée ci-dessus',
      shellFunction: 'fonction shell',
    },
  },
  clipboard: {
    blocked: 'Accès au presse-papiers bloqué',
    description: (command: string | null, read: boolean) =>
      `${command ? `«\u00a0${command}\u00a0»` : 'Un programme'} a tenté de ${read ? 'lire' : 'modifier'} le presse-papiers via une séquence d’échappement OSC 52. ` +
      'Réglages › Terminal › Clavier et souris › Accès au presse-papiers (OSC 52). ' +
      '«\u00a0Écriture seule\u00a0» est le niveau qui convient à tmux et neovim.',
  },
  time: {
    justNow: 'à l’instant',
    minutesAgo: (n: number) => `il y a ${n} min`,
    hoursAgo: (n: number) => `il y a ${n} h`,
    daysAgo: (n: number) => `il y a ${n} j`,
  },
  themes: {
    loadFailed: 'Impossible de charger les thèmes du terminal',
    saveFailed: 'Impossible d’enregistrer le thème',
    deleteFailed: 'Impossible de supprimer le thème',
    imported: (name: string) => `«\u00a0${name}\u00a0» importé`,
    importedCount: (n: number) => (n <= 1 ? `${n} thème importé` : `${n} thèmes importés`),
    importFailed: 'Échec de l’import',
    skipped: (n: number) => (n <= 1 ? `${n} fichier ignoré (pas un thème)` : `${n} fichiers ignorés (pas des thèmes)`),
    noWarpTheme: 'Aucun thème Warp trouvé dans ce dossier',
  },
  update: {
    checkFailed: (reason: string) => `Impossible de vérifier les mises à jour\u00a0: ${reason}`,
    installFailed: (reason: string) => `La mise à jour a échoué\u00a0: ${reason}`,
  },
  notifications: {
    asksYou: 'Vous pose une question',
    needsPermission: (tool: string | null) => `A besoin de votre autorisation${tool ? ` · ${tool}` : ''}`,
    agentDone: 'Terminé',
    open: 'Ouvrir',
    command: 'Commande',
    commandFinished: (command: string, failed: boolean, exitCode: string, duration: string) =>
      `${command}\u00a0: ${failed ? `échec (code ${exitCode})` : 'terminé'} en ${duration}`,
  },
  items: {
    unknownScript: 'Script inconnu',
  },
};
