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
  | { action: 'silence' }
  // Carnet de Socrate
  | { action: 'carnet_lire' }
  | { action: 'carnet_noter'; texte: string }
  | { action: 'carnet_oublier' }
  | { action: 'carnet_oublier_tout' }
  | { action: 'carnet_ouvrir' }
  | { action: 'confirmer' }
  | { action: 'refuser' }
  // Responsable informatique (ordinateur d'école, rôle ADMIN ; les actions demandent aussi le PIN)
  | { action: 'responsable_info'; info: InfoResponsable }
  | { action: 'responsable_action'; quoi: ActionResponsable };

export type InfoResponsable = 'version' | 'etat' | 'eleves';
export type ActionResponsable = 'verifier_cle' | 'installer_cle' | 'synchroniser' | 'revenir';
/** Ce que fait chaque action, dit à voix haute avant de demander « oui ». */
export const NOMS_ACTIONS: Record<ActionResponsable, string> = {
  verifier_cle: 'vérifier la clé USB',
  installer_cle: 'installer la mise à jour depuis la clé USB',
  synchroniser: 'synchroniser cet ordinateur avec le site SavoirIA',
  revenir: 'revenir à la version précédente de SavoirIA',
};

export const ACTIONS = ['ouvrir_semaine', 'salle_etude', 'lancer_video', 'pause_video', 'reprendre', 'ou_j_en_suis', 'lire_page', 'repeter', 'silence',
  'carnet_lire', 'carnet_noter', 'carnet_oublier', 'carnet_oublier_tout', 'carnet_ouvrir', 'confirmer', 'refuser',
  'responsable_info', 'responsable_action'] as const;

/** Minuscules, sans accents ni ponctuation, espaces simples. */
/**
 * Réponse à une confirmation attendue (« Dis oui pour commencer ») : seulement quand une confirmation
 * est en cours (reconnaitreIci), sinon « oui » / « non » restent des réponses à Socrate.
 * « Oui », « oui, commence », « oui Socrate », « d'accord, vas-y »… jamais avec un mot d'hésitation.
 */
export function reponseConfirmation(texte: string): 'oui' | 'non' | null {
  const p = normaliser(texte);
  if (!p || p.split(' ').length > 7) return null;
  if (/^(non|non merci|annule|annuler|laisse tomber|pas maintenant|surtout pas)( [a-z0-9]+){0,4}$/.test(p)) return 'non';
  if (/\b(non|pas|mais|attends|attend|annule|pourquoi|comment|quoi)\b/.test(p)) return null;
  if (/^(oui|ouais|ok|okay|d accord|je confirme|confirme|vas y|allez y|c est parti)( [a-z0-9]+){0,5}$/.test(p)) return 'oui';
  return null;
}

export function normaliser(texte: string): string {
  return (texte ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/½/g, ' et demi')
    .replace(/[’']/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/([a-z])(\d)/g, '$1 $2') // « semaine2 » (transcription sans espace)
    .replace(/\s+/g, ' ')
    .trim();
}

const NOMBRES: Record<string, string> = {
  zero: '0', un: '1', une: '1', premiere: '1', deux: '2', trois: '3', quatre: '4', cinq: '5',
  six: '6', sept: '7', huit: '8', neuf: '9', dix: '10', onze: '11', douze: '12',
};

/** « 3 », « trois », « sept et demi », « bonus » -> « 3 », « 7½ », « bonus » ; sinon null. */
export function lireSemaine(mots: string): string | null {
  mots = mots.trim().replace(/^(numero|n|no) /, '');
  if (mots === 'de') return '2';
  const m = /^(\d{1,2}|zero|une?|premiere|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze)( et demi(e)?| demi(e)?| 5)?\b/.exec(mots.trim());
  if (!m) return /^(bonus|cyber)/.test(mots.trim()) ? 'bonus' : null;
  const n = NOMBRES[m[1]] ?? String(Number(m[1]));
  return m[2] ? `${n}½` : n;
}

const ORDINAUX: Record<string, string> = {
  premiere: '1', premier: '1', '1re': '1', '1ere': '1', deuxieme: '2', seconde: '2', '2e': '2', '2eme': '2',
  troisieme: '3', '3e': '3', '3eme': '3', quatrieme: '4', '4e': '4', '4eme': '4', cinquieme: '5', '5e': '5', '5eme': '5',
  sixieme: '6', '6e': '6', '6eme': '6', septieme: '7', '7e': '7', '7eme': '7', huitieme: '8', '8e': '8', '8eme': '8',
  neuvieme: '9', '9e': '9', '9eme': '9', dixieme: '10', '10e': '10', '10eme': '10',
};

// Formules de politesse retirées avant de chercher la commande (« Socrate, est-ce que tu peux… »).
const POLITESSE = /^(((ok|bon|alors|euh|hey|he|dis|eh|bonjour|salut|coucou|oui) )*(socrate )?((est ce que )?(tu peux|peux tu|pourrais tu|tu pourrais|tu veux bien|veux tu|je veux|je voudrais|j aimerais|on peut|peut on) )?(me |m |nous )?)/;
const FIN_POLITESSE = / (s il te plait|s il vous plait|stp|svp|merci|maintenant|tout de suite)$/;

/**
 * Reconnaît une commande par ses mots (immédiat, sans Gemma). Les phrases longues sont des questions :
 * « dans la semaine 3, peux-tu m'expliquer le tri ? » n'ouvre rien.
 */
// « Retiens que… » : la suite de la phrase, telle qu'elle a été dite (accents gardés), devient la note.
const RETENIR = /^(?:(?:ok|bon|alors|euh|dis|bonjour|salut)[\s,]+)*(?:socrate[\s,]+)?(?:(?:est-ce que |est ce que )?(?:tu peux |peux-tu |peux tu |vous pouvez |pouvez-vous |pouvez vous )?)?(?:retiens|retenez|retenir|souviens-toi|souviens toi|souvenez-vous|souvenez vous|rappelle-toi|rappelle toi|rappelez-vous|rappelez vous|note|notez|noter|garde en tête|gardez en tête|n['’]oublie pas|n['’]oubliez pas)(?:\s+(?:bien|aussi))?(?:\s+que\s+|\s+qu['’]|\s+de\s+|\s*:\s*|\s+)(.+)$/i;

/** Commandes du responsable sur la clé USB, dites librement (voir reconnaitreCommande). */
function commandeCleUsb(p: string): Commande | null {
  // Formes libres (transcription imparfaite) : un verbe d'action au début, et la clé USB citée.
  // « Installe les mises à jour à partir de la clef USB », « peux-tu vérifier la clé SAVOIRIA »…
  // Une question (« comment installer… ? ») ou un récit (« j'ai installé… ») n'en est jamais une.
  if (!(/\b(cles?|clefs?) (usb|u s b|savoiria)\b|\b(usb|u s b)\b/.test(p) && p.split(' ').length <= 16)) return null;
  {
    const debut = '^(peux tu |tu peux |pourrais tu |tu pourrais |je veux que tu |je voudrais que tu |il faut |on va |on )?';
    if (new RegExp(`${debut}(installe|installer|installez|mets a jour|mettre a jour|met a jour|fais (la|les) mises? a jour|faire (la|les) mises? a jour|lance (la|les) mises? a jour|lancer (la|les) mises? a jour)\\b`).test(p)) return { action: 'responsable_action', quoi: 'installer_cle' };
    if (new RegExp(`${debut}(verifie|verifier|verifiez|controle|controler|teste|tester|regarde|regarder|analyse)\\b`).test(p)) return { action: 'responsable_action', quoi: 'verifier_cle' };
  }
  return null;
}

export function reconnaitreCommande(texte: string): Commande | null {
  const retenir = RETENIR.exec(String(texte ?? '').trim());
  if (retenir) {
    const note = retenir[1].replace(/[\s.!?…]+$/, '').trim();
    // « Note la semaine 3 » ou « note ça » ne sont pas des notes : il faut une vraie phrase.
    if (note.split(/\s+/).length >= 2 && note.split(/\s+/).length <= 40) return { action: 'carnet_noter', texte: note };
  }
  let p = normaliser(texte);
  if (!p || p.split(' ').length > 16) return null;
  // Avant de retirer les formules de politesse (« oui » en fait partie)
  if (/^(oui|oui (vas y|oublie tout|efface tout|je suis sur|je suis sure|confirme|c est sur)|je confirme|confirme)$/.test(p)) return { action: 'confirmer' };
  p = p.replace(POLITESSE, '');
  for (let i = 0; i < 2; i++) p = p.replace(FIN_POLITESSE, '');
  p = p.trim();
  if (!p) return null;
  if (p.split(' ').length > 10) return commandeCleUsb(p); // phrase longue : une question, sauf une commande sur la clé USB

  if (/^(qu est ce que tu sais (de|sur) moi|que sais tu (de|sur) moi|tu sais quoi (de|sur) moi|qu est ce que tu te rappelles de moi|que savez vous (de|sur) moi|qu est ce que vous savez (de|sur) moi|lis (moi )?mon carnet|lisez (moi )?mon carnet|qu est ce qu il y a dans mon carnet)$/.test(p)) return { action: 'carnet_lire' };
  if (/^(oublie|oubliez|efface|effacez|supprime|supprimez) (tout|toutes mes notes|tout mon carnet|mon carnet|tout ce que tu sais de moi|tout ce que vous savez de moi)$|^(vide|videz) mon carnet$/.test(p)) return { action: 'carnet_oublier_tout' };
  if (/^(oublie|oubliez|efface|effacez) (ca|cela|ceci|cette note|la derniere note|ma derniere note|ce que je viens de dire)$/.test(p)) return { action: 'carnet_oublier' };

  // Responsable informatique
  if (/^((c est )?quelle (est la )?version( de savoiria)?( est installee| tourne| on a| il y a)?( sur (cet|l) ordinateur)?|c est quelle version)$/.test(p)) return { action: 'responsable_info', info: 'version' };
  if (/^((est ce que )?tout (fonctionne|marche)( t il| bien)?|(quel est l |l )?etat (de l ordinateur|du systeme|des services|de savoiria)|verifie (que tout fonctionne|l etat de l ordinateur|l ordinateur))$/.test(p)) return { action: 'responsable_info', info: 'etat' };
  if (/^combien (d eleves|d etudiants)( (aujourd hui|ont travaille( aujourd hui)?|sont venus( aujourd hui)?|cette journee))?$/.test(p)) return { action: 'responsable_info', info: 'eleves' };
  const cle = '(la )?cle( usb)?';
  if (new RegExp(`^(verifie|verifier|controle|teste) ${cle}$`).test(p)) return { action: 'responsable_action', quoi: 'verifier_cle' };
  if (new RegExp(`^((installe|installer|lance|fais|faire) (la )?mise a jour (depuis|a partir de|avec|de) ${cle}|(installe|installer) ${cle}|mets a jour (savoiria |l ordinateur )?(depuis|avec) ${cle})$`).test(p)) return { action: 'responsable_action', quoi: 'installer_cle' };
  const libre = commandeCleUsb(p);
  if (libre) return libre;
  if (/^((synchronise|synchroniser)( toi| l ordinateur| cet ordinateur)?( avec (le serveur|le site|savoiria|internet))?|lance la synchronisation)$/.test(p)) return { action: 'responsable_action', quoi: 'synchroniser' };
  if (/^((reviens|revenir|retourne|reviens en arriere) (a|sur|vers) (la version precedente|l ancienne version)|annule la (derniere )?mise a jour)$/.test(p)) return { action: 'responsable_action', quoi: 'revenir' };

  if (/^(stop|arrete|arretes|arretez|arrete toi|arretez vous|tais toi|taisez vous|chut|silence|attends|attend|attendez|c est bon|ca suffit)$/.test(p)) return { action: 'silence' };

  if (/^(repete|repetes|repetez|repeter|redis|redites|redis le|redites le|repete ca|repetez ca|redis ca|tu peux repeter|vous pouvez repeter|pouvez vous repeter|encore une fois|pardon|quoi|comment)( (ca|la phrase|ta reponse|votre reponse|ce que tu as dit|ce que vous avez dit|encore))?$/.test(p)) return { action: 'repeter' };

  if (/^(ou (est ce que )?j en suis|j en suis ou|ou en suis je|(quelle est |montre |donne |voir |dis )?(moi )?(ma progression|mon avancement)|qu est ce qu il me reste( a faire)?)$/.test(p)) return { action: 'ou_j_en_suis' };

  const verbeAller = '(ouvre moi|ouvrez moi|ouvre nous|ouvre|ouvrir|ouvres|ouvrez|va|aller|vas|allez|allons|emmene moi|amene moi|montre moi|montre|montrez moi|montrez|affiche|affiche moi|affichez|passe|passez|passons|passe a|je vais|mets|met|mettez)';
  const sem = new RegExp(`^${verbeAller}( (a|dans|sur|en))?( la| le)? (semaine|lecon|cours|module) (.+)$`).exec(p)
    ?? /^(la )?(semaine|lecon) (.+)$/.exec(p);
  if (sem) {
    const n = lireSemaine(sem[sem.length - 1]);
    if (n) return { action: 'ouvrir_semaine', semaine: n };
  }
  // « la deuxième semaine », « ouvre la 3e semaine »
  const ord = new RegExp(`^(${verbeAller}( (a|dans|sur|en))?( la| le)? |la )?(\\S+) (semaine|lecon)$`).exec(p);
  if (ord && ORDINAUX[ord[ord.length - 2]]) return { action: 'ouvrir_semaine', semaine: ORDINAUX[ord[ord.length - 2]] };
  if (new RegExp(`^(${verbeAller}( (a|dans|sur|en))?( la| le)? )?(le )?(bonus|cybersecurite)$`).test(p)) return { action: 'ouvrir_semaine', semaine: 'bonus' };
  if (new RegExp(`^(${verbeAller}( (a|dans|sur|en))?( la)? )?salle (d )?etude$`).test(p)) return { action: 'salle_etude' };
  // « Ouvrez mon carnet », « montrez-moi mon carnet », « mon carnet » : la page où l'élève voit et efface tout.
  if (new RegExp(`^(${verbeAller}( (a|dans|sur|en))? )?(mon|le|votre) carnet$`).test(p)) return { action: 'carnet_ouvrir' };

  if (/^(lance|lancez|lancer|demarre|demarrez|demarrer|joue|jouez|jouer|mets|met|mettez|mettre|relance|relancez|reprends|reprenez|reprendre|continue|continuez|play)( la| le)? (video|film|cours en video)( (en francais|en anglais))?$/.test(p)) return { action: 'lancer_video' };
  if (/^((mets|met|mettez|mettre) (la )?(video )?en pause|pause( la video)?|arrete la video|stoppe la video|stop la video)$/.test(p)) return { action: 'pause_video' };

  if (/^(lis|lisez|lire|lis moi|lisez moi|lit|lit moi|tu lis|lecture( de)?)( moi)?( a voix haute)? (cette|la|ma|cette meme|toute la) page( a voix haute)?$/.test(p)) return { action: 'lire_page' };

  if (/^(reprends|reprend|reprenez|reprendre|on reprend|reprenons)( (le cours|ma lecon|mon cours|la ou (je me suis arrete|j en etais|on en etait)|ou je me suis arrete))?$/.test(p)) return { action: 'reprendre' };
  if (/^(continue|continuons|on continue) (le cours|ma lecon|mon cours|la ou (je me suis arrete|j en etais|on en etait)|ou je me suis arrete)$/.test(p)) return { action: 'reprendre' };

  return null;
}
