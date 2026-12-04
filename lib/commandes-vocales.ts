// Commandes vocales de Socrate (« Jarvis ») : reconnaissance seulement, sans rien exécuter.
// Liste FERMÉE, reconnue par les mots (immédiat) : une phrase qui n'y correspond pas est une question normale
// pour Socrate. (Demander à Gemma de trancher les phrases douteuses a été mesuré : 4 à 7 s de plus, une erreur
// sur cinq, et risque de faire oublier à Gemma le contexte de la leçon déjà lu. Les mots-clés suffisent.)
// Aucune commande ne supprime de données, n'en modifie, ni n'affiche de clé : elles ouvrent une page,
// lancent la vidéo, lisent à voix haute ou répètent. Ce fichier est partagé par le navigateur et le serveur.

export type Commande =
  | { action: 'ouvrir_semaine'; semaine: string }
  | { action: 'salle_etude' }
  | { action: 'lancer_video' }
  | { action: 'pause_video' }
  | { action: 'reprendre' }
  | { action: 'ou_j_en_suis' }
  | { action: 'lire_page' }
  | { action: 'repeter' }
  | { action: 'silence' };

export const ACTIONS = ['ouvrir_semaine', 'salle_etude', 'lancer_video', 'pause_video', 'reprendre', 'ou_j_en_suis', 'lire_page', 'repeter', 'silence'] as const;

/** Minuscules, sans accents ni ponctuation, espaces simples. */
export function normaliser(texte: string): string {
  return (texte ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/½/g, ' et demi')
    .replace(/[’']/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const NOMBRES: Record<string, string> = {
  zero: '0', un: '1', une: '1', premiere: '1', deux: '2', trois: '3', quatre: '4', cinq: '5',
  six: '6', sept: '7', huit: '8', neuf: '9', dix: '10', onze: '11', douze: '12',
};

/** « 3 », « trois », « sept et demi », « bonus » -> « 3 », « 7½ », « bonus » ; sinon null. */
export function lireSemaine(mots: string): string | null {
  const m = /^(\d{1,2}|zero|une?|premiere|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze)( et demi(e)?| demi(e)?| 5)?\b/.exec(mots.trim());
  if (!m) return /^(bonus|cyber)/.test(mots.trim()) ? 'bonus' : null;
  const n = NOMBRES[m[1]] ?? String(Number(m[1]));
  return m[2] ? `${n}½` : n;
}

// Formules de politesse retirées avant de chercher la commande (« Socrate, est-ce que tu peux… »).
const POLITESSE = /^(((ok|bon|alors|euh|hey|he|dis|eh) )*(socrate )?((est ce que )?(tu peux|peux tu|pourrais tu|tu pourrais|tu veux bien|veux tu|je veux|je voudrais|j aimerais|on peut|peut on) )?(me |nous )?)/;
const FIN_POLITESSE = / (s il te plait|s il vous plait|stp|svp|merci|maintenant|tout de suite)$/;

/**
 * Reconnaît une commande par ses mots (immédiat, sans Gemma). Les phrases longues sont des questions :
 * « dans la semaine 3, peux-tu m'expliquer le tri ? » n'ouvre rien.
 */
export function reconnaitreCommande(texte: string): Commande | null {
  let p = normaliser(texte);
  if (!p || p.split(' ').length > 16) return null;
  p = p.replace(POLITESSE, '');
  for (let i = 0; i < 2; i++) p = p.replace(FIN_POLITESSE, '');
  p = p.trim();
  if (!p || p.split(' ').length > 10) return null;

  if (/^(stop|arrete|arretes|arrete toi|tais toi|chut|silence|attends|attend|c est bon|ca suffit)$/.test(p)) return { action: 'silence' };

  if (/^(repete|repetes|repeter|redis|redis le|repete ca|redis ca|tu peux repeter|encore une fois|pardon|quoi|comment)( (ca|la phrase|ta reponse|ce que tu as dit|encore))?$/.test(p)) return { action: 'repeter' };

  if (/^(ou (est ce que )?j en suis|j en suis ou|ou en suis je|(quelle est |montre |donne |voir |dis )?(moi )?(ma progression|mon avancement)|qu est ce qu il me reste( a faire)?)$/.test(p)) return { action: 'ou_j_en_suis' };

  const verbeAller = '(ouvre|ouvrir|ouvres|va|aller|vas|allons|emmene moi|amene moi|montre moi|montre|affiche|affiche moi|passe|passons|passe a|je vais|mets|met)';
  const sem = new RegExp(`^${verbeAller}( (a|dans|sur|en))?( la| le)? (semaine|lecon|cours|module) (.+)$`).exec(p)
    ?? /^(la )?(semaine|lecon) (.+)$/.exec(p);
  if (sem) {
    const n = lireSemaine(sem[sem.length - 1]);
    if (n) return { action: 'ouvrir_semaine', semaine: n };
  }
  if (new RegExp(`^(${verbeAller}( (a|dans|sur|en))?( la| le)? )?(le )?(bonus|cybersecurite)$`).test(p)) return { action: 'ouvrir_semaine', semaine: 'bonus' };
  if (new RegExp(`^(${verbeAller}( (a|dans|sur|en))?( la)? )?salle (d )?etude$`).test(p)) return { action: 'salle_etude' };

  if (/^(lance|lancer|demarre|demarrer|joue|jouer|mets|met|mettre|relance|reprends|reprendre|continue|play)( la| le)? (video|film|cours en video)( (en francais|en anglais))?$/.test(p)) return { action: 'lancer_video' };
  if (/^((mets|met|mettre) (la )?(video )?en pause|pause( la video)?|arrete la video|stoppe la video|stop la video)$/.test(p)) return { action: 'pause_video' };

  if (/^(lis|lire|lis moi|lit|lit moi|tu lis|lecture( de)?)( moi)?( a voix haute)? (cette|la|ma|cette meme|toute la) page( a voix haute)?$/.test(p)) return { action: 'lire_page' };

  if (/^(reprends|reprend|reprendre|on reprend|reprenons)( (le cours|ma lecon|mon cours|la ou (je me suis arrete|j en etais|on en etait)|ou je me suis arrete))?$/.test(p)) return { action: 'reprendre' };
  if (/^(continue|continuons|on continue) (le cours|ma lecon|mon cours|la ou (je me suis arrete|j en etais|on en etait)|ou je me suis arrete)$/.test(p)) return { action: 'reprendre' };

  return null;
}
