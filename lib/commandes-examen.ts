// Commandes vocales pendant la défense orale (examen, conversation en direct Gemini Live).
// Seules quelques commandes sont permises : se taire, répéter, parler plus lentement, temps écoulé, terminer
// (avec « oui »). Les autres (navigation, carnet, responsable…) sont refusées : quitter la page ferait perdre
// la défense. Une phrase reconnue comme commande est marquée dans la transcription et ne compte pas dans la note.
import { normaliser, reconnaitreCommande, reponseConfirmation } from '@/lib/commandes-vocales';

export type CommandeExamen = 'silence' | 'repeter' | 'lentement' | 'temps' | 'terminer' | 'confirmer' | 'refuser' | 'interdite';

export const MOTS_MAX = 8;
const PREFIXE = /^((ok|bon|alors|euh|dis|dites|socrate|s il te plait|s il vous plait) )*(est ce que )?((tu peux|peux tu|pourrais tu|tu pourrais|vous pouvez|pouvez vous|pourriez vous|vous pourriez) )?/;
const FIN = / (s il te plait|s il vous plait|stp|svp|merci|socrate)$/;

/**
 * Reconnaît une commande d'examen. `attente` : une confirmation (« termine la défense ») attend « oui » / « non ».
 * Une réponse normale à Socrate renvoie null (elle compte dans la défense).
 */
export function reconnaitreExamen(texte: string, attente = false): CommandeExamen | null {
  if (attente) {
    const r = reponseConfirmation(texte);
    if (r === 'oui') return 'confirmer';
    if (r === 'non') return 'refuser';
  }
  let p = normaliser(texte);
  // Une commande est une phrase COURTE qui ne contient que la commande (8 mots au plus, formules de
  // politesse comprises) ; chaque forme ci-dessous est ancrée du début à la fin de la phrase.
  // « La boucle répète les instructions » ou « le programme s'arrête » sont des réponses.
  if (!p || p.split(' ').length > MOTS_MAX) return null;
  p = p.replace(PREFIXE, '').replace(FIN, '').replace(FIN, '').trim();
  if (!p) return null;
  if (/^((termine|terminez|terminer|finis|finissez|finir|arrete|arretez|arreter|clos|cloture|cloturez|cloturer|on termine|on arrete|je veux terminer|je voudrais terminer)( la| ma| cette)? (defense|soutenance|examen|epreuve)( orale)?|fin de (la )?(defense|soutenance|l examen)( orale)?|j ai (fini|termine)( ma defense| ma soutenance| l examen| mon examen)?|c est (fini|termine) pour moi)$/.test(p)) return 'terminer';
  if (/^(taisez vous|tais toi|arretez|arrete|stop|silence|chut|stop silence)$/.test(p)) return 'silence';
  if (/^(combien de (temps|minutes)|depuis combien de temps|ca fait combien de temps|il (me |nous )?reste combien de temps|quel est le temps|on en est a combien de temps)( (ca fait|il reste|j ai parle|on a parle|que je parle|que ca dure|deja|encore|ecoule))*$/.test(p)) return 'temps';
  if (/^((parle|parlez|parler)( un peu)? (plus lentement|moins vite|plus doucement)|(plus lentement|moins vite|doucement))$/.test(p)) return 'lentement';
  if (/^(repete|repeter|repetez|redis|redites|redire)( (la|ta|cette|ma) (question|phrase|derniere question))?( encore)?$/.test(p)) return 'repeter';
  const c = reconnaitreCommande(texte);
  if (!c) return null;
  switch (c.action) {
    case 'silence': return 'silence';
    case 'repeter': return 'repeter';
    // « Oui » / « non » sans confirmation attendue, « note que… » / « retiens que… » : réponses normales à Socrate.
    case 'confirmer': case 'refuser': case 'carnet_noter': return null;
    default: return 'interdite';
  }
}

// « Termine la défense » : le « oui » n'est accepté que dans les 10 secondes qui suivent la question de Socrate
// (« Dis oui pour terminer »). Silence ou autre phrase : la demande est annulée, la défense continue.
export const OUI_MS = 10_000;
// Le temps que Socrate pose la question (son délai de 10 s part quand il a fini de parler).
const QUESTION_MS = 20_000;
let attenteJusqua = 0;
let delaiDemarre = false;
let questionEnCours = false;

/** La voix du site commence à parler : après « terminez la défense », c'est la question « Voulez-vous terminer ? ». */
export function socrateParle() {
  if (attenteJusqua && !delaiDemarre && Date.now() <= attenteJusqua) questionEnCours = true;
}
/** La voix du site s'est tue : si elle venait de poser la question, le délai de 10 s commence. (Le silence qui
 * suit l'interruption de Socrate par la commande elle-même ne compte pas.) */
export function socrateAFiniDeParler() {
  if (questionEnCours && !delaiDemarre && Date.now() <= attenteJusqua) { delaiDemarre = true; attenteJusqua = Date.now() + OUI_MS; }
  questionEnCours = false;
}

export type OutilsExamen = {
  /** Dit une phrase PRÉVUE avec la voix du site (jamais par Gemini) et l'écrit dans la transcription (« commande »). */
  dire: (t: string) => void;
  /** Note silencieuse pour Gemini (il ne répond pas) : la phrase de l'élève était une commande. */
  noter: (t: string) => void;
  /** Termine et envoie la défense (comme le bouton « Terminer »). */
  terminer: () => void;
  /** Temps écoulé depuis le début de la défense, en secondes. */
  secondes: () => number;
};

const duree = (s: number) => {
  const m = Math.floor(s / 60), r = s % 60;
  if (m === 0) return `${r} seconde${r > 1 ? 's' : ''}`;
  return `${m} minute${m > 1 ? 's' : ''}${r ? ` et ${r} seconde${r > 1 ? 's' : ''}` : ''}`;
};

/** Phrases dites pendant la défense (vouvoiement, comme Socrate pendant l'examen). */
export const PHRASES_EXAMEN = {
  silence: "D'accord, je vous écoute.",
  lentement: "D'accord, je vais parler plus lentement.",
  temps: (s: number) => `La défense dure depuis ${duree(Math.max(0, Math.round(s)))}.`,
  terminer: 'Voulez-vous terminer la défense et l’envoyer ? Dites « oui » pour terminer, ou « non » pour continuer.',
  refuser: "D'accord, la défense continue.",
  interdite: 'Pendant la défense orale, je ne peux pas faire cela. Dites « terminez la défense » d’abord.',
};
const NOTE = "[NOTE DE L'APPLICATION — ne réponds pas à cette note] La dernière phrase de l'élève était une commande pour l'application, pas une réponse à ta question : ignore-la et ne la commente pas. L'application lui a déjà répondu. Continue la défense normalement quand il reprendra la parole.";

/**
 * Pendant la défense orale : la phrase de l'élève est-elle une commande ? Si oui, elle est exécutée et la
 * fonction renvoie true : la réponse de Gemini est coupée, seule la réponse prévue est dite (voix du site),
 * et la phrase est marquée « commande » dans la transcription. Gemini ne reçoit qu'une note silencieuse.
 * « Répétez » est laissé à Socrate, qui redit sa question (false).
 */
export function commandeExamen(texte: string, ex: OutilsExamen): boolean {
  const attente = Date.now() <= attenteJusqua;
  const c = reconnaitreExamen(texte, attente);
  // Une confirmation attendue ne survit pas à une autre phrase (ni au délai dépassé).
  if (c !== 'confirmer' && c !== 'refuser') attenteJusqua = 0;
  if (!c || c === 'repeter') return false;
  switch (c) {
    case 'silence':
      ex.noter(NOTE); ex.dire(PHRASES_EXAMEN.silence);
      return true;
    case 'lentement':
      ex.noter(`${NOTE} L'élève demande que tu parles plus lentement : jusqu'à la fin de la défense, parle plus lentement, avec des phrases courtes.`);
      ex.dire(PHRASES_EXAMEN.lentement);
      return true;
    case 'temps':
      ex.noter(NOTE); ex.dire(PHRASES_EXAMEN.temps(ex.secondes()));
      return true;
    case 'terminer':
      attenteJusqua = Date.now() + QUESTION_MS + OUI_MS;
      delaiDemarre = false; questionEnCours = false;
      ex.noter(`${NOTE} Elle demande si l'élève veut terminer la défense : ne dis surtout pas que la défense est terminée.`);
      ex.dire(PHRASES_EXAMEN.terminer);
      return true;
    case 'confirmer':
      attenteJusqua = 0;
      ex.terminer();
      return true;
    case 'refuser':
      attenteJusqua = 0;
      ex.noter(`${NOTE} L'élève a choisi de continuer la défense.`); ex.dire(PHRASES_EXAMEN.refuser);
      return true;
    case 'interdite':
      ex.noter(NOTE); ex.dire(PHRASES_EXAMEN.interdite);
      return true;
  }
}

/** Pour les tests : oublie une confirmation en attente. */
export function oublierAttenteExamen() { attenteJusqua = 0; delaiDemarre = false; questionEnCours = false; }
