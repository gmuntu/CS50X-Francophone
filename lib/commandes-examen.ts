// Commandes vocales pendant la défense orale (examen, conversation en direct Gemini Live).
// Seules quelques commandes sont permises : se taire, répéter, parler plus lentement, temps écoulé, terminer
// (avec « oui »). Les autres (navigation, carnet, responsable…) sont refusées : quitter la page ferait perdre
// la défense. Une phrase reconnue comme commande est marquée dans la transcription et ne compte pas dans la note.
import { normaliser, reconnaitreCommande, reponseConfirmation } from '@/lib/commandes-vocales';

export type CommandeExamen = 'silence' | 'repeter' | 'lentement' | 'temps' | 'terminer' | 'confirmer' | 'refuser' | 'interdite';

export const MOTS_MAX = 8;
// Formules de politesse et mots d'appel autour d'une commande (« Socrate, parlez lentement, s'il vous plaît »).
const POLI = 's il te plait|s il vous plait|stp|svp|merci( beaucoup)?|pardon|excusez moi|excuse moi';
// Petits mots de début mal transcrits (« Ja. Ouvre la semaine 2 », « Euh, combien de temps »).
// (« Hey, terminer la défense », « Amen. Terminer… », « Aí. Terminei a defesa », « Je dirais à terminer la défense »)
const HESITATIONS = 'ja|ah|eh|euh|heu|hum|hmm|bah|ben|oh|allo|alo|hein|donc|et|hey|he|amen|ai|je dirais a|je dirais|je dis|j ai dit de|j ai dit';
const PREFIXE = new RegExp(`^((ok|bon|alors|dis|dites|socrate|monsieur|${HESITATIONS}|${POLI}) )*(est ce que )?((tu peux|peux tu|pourrais tu|tu pourrais|vous pouvez|pouvez vous|pourriez vous|vous pourriez) )?`);
// « …, quoi », « …, hein » en fin de commande (« termine la défense, quoi ») : retirés aussi.
const FIN = new RegExp(` (${POLI}|socrate|monsieur|quoi|hein|donc|alors|quand meme)$`);
// « défense » mal transcrit par Gemini (essais réels : « Terminé la defensa. », « terminer la défensive ») : defensa, défence, défenses, défensive.
// « Oui » après « Voulez-vous terminer ? » : aussi « terminer », « je veux terminer », « oui terminez »…
// « défense » telle que Gemini la transcrit parfois (y compris en portugais : « terminei a defesa »).
const DEF = 'defense|defenses|defensa|defence|defens|defensive|defensif|defesa';
const TERMINER = 'termine|terminez|terminer|terminei|termina|terminar|finis|finissez|finir|arrete|arretez|arreter|clos|cloture|cloturez|cloturer|on termine|on arrete|je veux terminer|je voudrais terminer';
// « Terminer la défense » (avec ou sans « oui » à la fin : « Terminé la défense. Oui. »)
const TERMINER_DEFENSE = new RegExp(`^((${TERMINER})( la| ma| cette| a| o)? (${DEF}|soutenance|examen|epreuve)( orale)?|fin de (la )?(${DEF}|soutenance|l examen)( orale)?|j ai (fini|termine)( ma defense| ma soutenance| l examen| mon examen)?|c est (fini|termine) pour moi)( oui)?$`);
// « Oui » après « Voulez-vous terminer ? » : aussi « terminer », « je veux terminer », « oui terminez »,
// « terminer la défense, oui »…
const OUI_TERMINER = new RegExp(`^(oui )*(terminer|termine|terminez|terminei|je (veux|voudrais) terminer|on termine|c est bon|valider|validez|envoyer|envoyez)(( la| a)? (${DEF}))?( oui)?$`);

/**
 * Reconnaît une commande d'examen. `attente` : une confirmation (« termine la défense ») attend « oui » / « non ».
 * Une réponse normale à Socrate renvoie null (elle compte dans la défense).
 */
/** Mots répétés en hésitant (« ouvrez la la semaine 2 », « oui oui ») : gardés une seule fois. */
export const sansRepetitions = (p: string) => p.replace(/\b([a-z0-9]+)( \1\b)+/g, '$1');

export function reconnaitreExamen(texte: string, attente = false): CommandeExamen | null {
  let p = sansRepetitions(normaliser(texte));
  if (attente) {
    const r = reponseConfirmation(texte);
    if (r === 'oui') return 'confirmer';
    if (r === 'non') return 'refuser';
    const q = p.replace(PREFIXE, '').replace(FIN, '').replace(FIN, '').trim();
    if (OUI_TERMINER.test(q)) return 'confirmer';
  }
  // Une commande est une phrase COURTE qui ne contient que la commande (8 mots au plus, formules de
  // politesse comprises) ; chaque forme ci-dessous est ancrée du début à la fin de la phrase.
  // « La boucle répète les instructions » ou « le programme s'arrête » sont des réponses.
  if (!p || p.split(' ').length > MOTS_MAX) return null;
  p = p.replace(PREFIXE, '').replace(FIN, '').replace(FIN, '').trim();
  if (!p) return null;
  if (TERMINER_DEFENSE.test(p)) return 'terminer';
  if (/^(taisez vous|tais toi|arretez|arrete|stop|silence|chut|stop silence)$/.test(p)) return 'silence';
  if (/^(combien de (temps|minutes)|depuis combien de temps|ca fait combien de temps|il (me |nous )?reste combien de temps|quel est le temps|on en est a combien de temps)( (ca fait|il reste|j ai parle|on a parle|que je parle|que ca dure|deja|encore|ecoule))*$/.test(p)) return 'temps';
  if (/^((parle|parlez|parler)( un peu)?( plus)? (lentement|doucement)|(parle|parlez|parler)( un peu)? moins vite|(plus )?lentement|moins vite|(plus )?doucement)( (un peu|svp|merci))*$/.test(p)) return 'lentement';
  if (/^(repete|repeter|repetez|redis|redites|redire)( (la|ta|cette|ma) (question|phrase|derniere question))?( encore)?$/.test(p)) return 'repeter';
  const c = reconnaitreCommande(p);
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
/** Retard possible de la transcription de Gemini (le « oui » dit à temps arrive parfois quelques secondes après). */
export const RETARD_TRANSCRIPTION_MS = 8_000;
let attenteJusqua = 0;
let derniereDite = '';
// L'application parle (réponse prévue, lue par le lecteur) : ce que le micro entend alors peut être son ÉCHO
// (« …dites oui pour terminer ») : ignoré. finParole : moment où elle s'est tue.
export const ECHO_RETARD_MS = 3_000;
let parle = false;
let finParole = 0;
let delaiDemarre = false;
let questionEnCours = false;

/** La voix du site commence à parler : après « terminez la défense », c'est la question « Voulez-vous terminer ? ». */
export function socrateParle() {
  parle = true;
  if (attenteJusqua && !delaiDemarre && Date.now() <= attenteJusqua) questionEnCours = true;
}
/** La voix du site s'est tue : si elle venait de poser la question, le délai de 10 s commence. (Le silence qui
 * suit l'interruption de Socrate par la commande elle-même ne compte pas.) */
export function socrateAFiniDeParler() {
  if (parle) { parle = false; finParole = Date.now(); }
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
  tropCourte: 'La défense est encore trop courte. Répondez aux questions de Socrate, puis dites « terminez la défense ».',
};
export const NOTE_TROP_COURTE = "[NOTE DE L'APPLICATION — ne réponds pas à cette note] L'élève a voulu terminer, mais la défense est trop courte : elle continue. Reprends ta question en cours, en français.";
const NOTE = "[NOTE DE L'APPLICATION — ne réponds pas à cette note] La dernière phrase de l'élève était une commande pour l'application, pas une réponse à ta question : ignore-la et ne la commente pas. L'application lui a déjà répondu. Continue la défense normalement, en français, quand il reprendra la parole.";

/**
 * Pendant la défense orale : la phrase de l'élève est-elle une commande ? Si oui, elle est exécutée et la
 * fonction renvoie true : la réponse de Gemini est coupée, seule la réponse prévue est dite (voix du site),
 * et la phrase est marquée « commande » dans la transcription. Gemini ne reçoit qu'une note silencieuse.
 * « Répétez » est laissé à Socrate, qui redit sa question (false).
 */
export function commandeExamen(texte: string, ex: OutilsExamen, debut = Date.now()): boolean {
  // Un morceau sans mot (« . ») n'est pas une phrase : il n'annule rien. L'écho de la phrase que
  // l'application vient de dire (entendue par le micro) non plus.
  const n = normaliser(texte);
  if (!n) return false;
  // Phrase commencée pendant que l'application parlait : écho possible → ignorée (marquée, hors note, sans
  // effet). Un « oui » ne compte donc qu'APRÈS la fin de la question « Voulez-vous terminer ? ».
  if (parle || debut < finParole) return true;
  // Écho transcrit en retard (morceau de la phrase que l'application vient de dire, juste après) : ignoré aussi.
  if (n.includes(' ') && derniereDite.includes(n) && debut < finParole + ECHO_RETARD_MS) return true;
  const dire = (t: string) => { derniereDite = normaliser(t); ex.dire(t); };
  // Le « oui » compte s'il a été DIT pendant la question ou dans les 10 s qui suivent (`debut` = premier mot
  // de la phrase) ; sa transcription peut arriver un peu plus tard (au plus RETARD_TRANSCRIPTION_MS).
  const attente = attenteJusqua > 0 && debut <= attenteJusqua && Date.now() <= attenteJusqua + RETARD_TRANSCRIPTION_MS;
  const c = reconnaitreExamen(texte, attente);
  if ((!c || c === 'interdite') && n.includes(' ') && derniereDite.includes(n)) return false;
  // Une confirmation attendue ne survit pas à une autre phrase (ni au délai dépassé).
  if (c !== 'confirmer' && c !== 'refuser') attenteJusqua = 0;
  if (!c || c === 'repeter') return false;
  switch (c) {
    case 'silence':
      ex.noter(NOTE); dire(PHRASES_EXAMEN.silence);
      return true;
    case 'lentement':
      ex.noter(`${NOTE} L'élève demande que tu parles plus lentement : jusqu'à la fin de la défense, parle plus lentement, avec des phrases courtes.`);
      dire(PHRASES_EXAMEN.lentement);
      return true;
    case 'temps':
      ex.noter(NOTE); dire(PHRASES_EXAMEN.temps(ex.secondes()));
      return true;
    case 'terminer':
      attenteJusqua = Date.now() + QUESTION_MS + OUI_MS;
      delaiDemarre = false; questionEnCours = false;
      ex.noter(`${NOTE} Elle demande si l'élève veut terminer la défense : ne dis surtout pas que la défense est terminée.`);
      dire(PHRASES_EXAMEN.terminer);
      return true;
    case 'confirmer':
      attenteJusqua = 0;
      ex.terminer();
      return true;
    case 'refuser':
      attenteJusqua = 0;
      ex.noter(`${NOTE} L'élève a choisi de continuer la défense.`); dire(PHRASES_EXAMEN.refuser);
      return true;
    case 'interdite':
      ex.noter(NOTE); dire(PHRASES_EXAMEN.interdite);
      return true;
  }
}

/** Une confirmation (« Voulez-vous terminer ? ») est-elle en attente ? La réponse de Gemini est alors retenue
 *  tant que la phrase de l'élève n'est pas vérifiée : si c'est « oui », Socrate ne pose pas d'autre question. */
export function confirmationEnAttente(): boolean {
  return attenteJusqua > 0 && Date.now() <= attenteJusqua + RETARD_TRANSCRIPTION_MS;
}

/** Pour les tests : oublie une confirmation en attente. */
export function oublierAttenteExamen() { attenteJusqua = 0; derniereDite = ''; parle = false; finParole = 0; delaiDemarre = false; questionEnCours = false; }
