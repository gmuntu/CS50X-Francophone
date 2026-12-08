// Carnet de Socrate (« second cerveau » de l'élève), côté serveur.
// - Notes de l'élève : ce qu'il a demandé à Socrate de retenir (« retenez que… »). 20 au plus.
// - Remarques de Socrate : une phrase sur sa façon d'apprendre, écrite par Socrate à la fin d'un échange. 10 au plus.
// - Rien de sensible (santé, religion, politique, famille, argent, coordonnées…) : voir donneeSensible.
// - Résumé : 5 lignes au plus, relues par Socrate au début de chaque échange. La progression et les quiz
//   sont lus à la source (jamais recopiés) : ils restent exacts, et « oublie » ne peut pas les effacer.
// Les notes sont écrites par l'élève : dans la consigne, elles sont présentées comme des données.
import { prisma } from '@/lib/prisma';
import { CS50_PROGRAMME, numeroModule } from '@/config/course-modules';
import { IA_SLUG, IA_WEEKS } from '@/lib/courses/ia-essentiels';
import { passedWeeks } from '@/lib/courses/progress';
import { donneeSensible, lireRemarque, REMARQUE_MAX, RESUME_MAX } from '@/lib/carnet-texte';

export { blocCarnet, CONSIGNE_REMARQUE, donneeSensible, lireRemarque, REFUS_SENSIBLE, RESUME_MAX, texteRemarque } from '@/lib/carnet-texte';

/** origine : 'eleve' (dictée par l'élève) ou 'socrate' (remarquée par Socrate). */
export type Note = { texte: string; date: string; origine: 'eleve' | 'socrate' };

export const NOTES_MAX = 20;
export const REMARQUES_MAX = 10;
export const NOTE_MAX = 200;

/** Texte d'une note : une ligne, sans caractères de contrôle, 200 caractères au plus. */
export function nettoyerNote(texte: unknown): string {
  return String(texte ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NOTE_MAX);
}

/** Liste de notes valide (données venant de la base, d'un poste ou du site). Une note sensible est écartée. */
export function notesValides(brut: unknown): Note[] {
  if (!Array.isArray(brut)) return [];
  const out: Note[] = [];
  for (const n of brut) {
    const texte = nettoyerNote((n as any)?.texte);
    const d = new Date(String((n as any)?.date ?? ''));
    const origine = (n as any)?.origine === 'socrate' ? 'socrate' : 'eleve';
    if (texte && !donneeSensible(texte)) out.push({ texte: origine === 'socrate' ? texte.slice(0, REMARQUE_MAX) : texte, date: Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString(), origine });
  }
  return borner(out);
}

/** Garde les 20 notes de l'élève et les 10 remarques de Socrate les plus récentes, dans leur ordre. */
function borner(notes: Note[]): Note[] {
  const garder = new Set([
    ...notes.filter((n) => n.origine === 'eleve').slice(-NOTES_MAX),
    ...notes.filter((n) => n.origine === 'socrate').slice(-REMARQUES_MAX),
  ]);
  return notes.filter((n) => garder.has(n));
}

const pareil = (a: string, b: string) => {
  const p = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return p(a) === p(b);
};

export async function lireNotes(userId: string): Promise<Note[]> {
  const c = await prisma.carnetEleve.findUnique({ where: { userId }, select: { notes: true } }).catch(() => null);
  return notesValides(c?.notes);
}

async function ecrireNotes(userId: string, notes: Note[]) {
  const data = { notes: borner(notes) as any, modifieLe: new Date() };
  await prisma.carnetEleve.upsert({ where: { userId }, update: data, create: { userId, ...data } });
}

/** « Retiens que… » : ajoute une note (la plus ancienne part au-delà de 20). Rien si elle est vide ou sensible. */
export async function ajouterNote(userId: string, texte: unknown): Promise<Note | null> {
  const t = nettoyerNote(texte);
  if (!t || donneeSensible(t)) return null;
  const note: Note = { texte: t, date: new Date().toISOString(), origine: 'eleve' };
  await ecrireNotes(userId, [...(await lireNotes(userId)), note]);
  return note;
}

/**
 * Remarque de Socrate (sortie brute du modèle) : gardée si elle est utile, non sensible et pas déjà notée.
 * Renvoie la remarque enregistrée, ou null.
 */
export async function ajouterRemarque(userId: string, sortie: unknown): Promise<Note | null> {
  const t = lireRemarque(sortie);
  if (!t) return null;
  const notes = await lireNotes(userId);
  if (notes.some((n) => pareil(n.texte, t))) return null;
  const note: Note = { texte: t, date: new Date().toISOString(), origine: 'socrate' };
  await ecrireNotes(userId, [...notes, note]);
  return note;
}

/** « Oubliez ça » : retire la dernière note DICTÉE par l'élève (une remarque de Socrate écrite entre-temps reste). */
export async function oublierDerniere(userId: string): Promise<Note | null> {
  const notes = await lireNotes(userId);
  const i = notes.map((n) => n.origine).lastIndexOf('eleve');
  if (i < 0) return null;
  const [derniere] = notes.splice(i, 1);
  await ecrireNotes(userId, notes);
  return derniere;
}

/** Page « Mon carnet » : efface UNE note ou remarque, reconnue par sa date et son texte. Vrai si elle a été trouvée. */
export async function supprimerNote(userId: string, date: unknown, texte: unknown): Promise<boolean> {
  const notes = await lireNotes(userId);
  const i = notes.findIndex((n) => n.date === String(date ?? '') && n.texte === String(texte ?? ''));
  if (i < 0) return false;
  notes.splice(i, 1);
  await ecrireNotes(userId, notes);
  return true;
}

/** Ce qui vient des résultats (progression, quiz) : lu à la source, il ne s'efface pas depuis le carnet. */
export async function progressionCarnet(userId: string): Promise<string[]> {
  const { lignes } = await lignesCarnet(userId);
  return lignes.filter((l) => !l.startsWith("Notes de l'élève") && !l.startsWith('Socrate a remarqué'));
}

/** « Oubliez tout » (après confirmation) : vide les notes et les remarques. Les quiz et la progression ne sont pas touchés. */
export async function oublierTout(userId: string): Promise<number> {
  const n = (await lireNotes(userId)).length;
  if (n) await ecrireNotes(userId, []);
  return n;
}

const pourcent = (x: number) => `${Math.round(x * 100)} %`;
const semaineDe = (lessonId: number) => {
  const m = CS50_PROGRAMME.find((x) => x.id === lessonId);
  return m ? `semaine ${numeroModule(m)?.replace('½', ' et demie')}` : null;
};

/**
 * Ce que Socrate sait de l'élève, en lignes courtes (5 au plus) : progression CS50, quiz réussis et
 * difficiles, L'essentiel de l'IA, puis ses notes les plus récentes.
 */
export async function lignesCarnet(userId: string): Promise<{ lignes: string[]; notes: Note[] }> {
  const [progres, essais, notes, iaReussies] = await Promise.all([
    prisma.progress.findMany({ where: { userId }, select: { lessonId: true, status: true } }).catch(() => []),
    prisma.quizAttempt.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, take: 200,
      select: { score: true, total: true, quiz: { select: { lessonId: true } } },
    }).catch(() => []),
    lireNotes(userId),
    passedWeeks(userId, IA_SLUG).catch(() => new Set<number>()),
  ]);
  const lignes: string[] = [];

  const terminees = new Set(progres.filter((p) => p.status === 'COMPLETED').map((p) => p.lessonId));
  const suivante = CS50_PROGRAMME.find((m) => !terminees.has(m.id));
  if (terminees.size || essais.length) {
    const faites = CS50_PROGRAMME.filter((m) => terminees.has(m.id)).map((m) => numeroModule(m)).filter(Boolean);
    lignes.push(`CS50 : ${faites.length ? `semaines terminées ${faites.join(', ')}` : 'aucune semaine terminée'}${suivante ? ` ; en cours : ${semaineDe(suivante.id)} (${suivante.title.replace(/^Semaine [^:]+:\s*/, '')})` : ''}.`);
  }

  // Quiz : moyenne par semaine. 70 % et plus = réussie ; moins de 50 % = difficile.
  const parSemaine = new Map<number, { s: number; t: number }>();
  for (const e of essais) {
    const id = e.quiz?.lessonId;
    if (typeof id !== 'number' || !(e.total > 0)) continue;
    const v = parSemaine.get(id) ?? { s: 0, t: 0 };
    v.s += e.score; v.t += e.total;
    parSemaine.set(id, v);
  }
  const reussies: string[] = [], difficiles: string[] = [];
  for (const [id, v] of parSemaine) {
    const nom = semaineDe(id);
    if (!nom) continue;
    const taux = v.s / v.t;
    if (taux >= 0.7) reussies.push(nom);
    else if (taux < 0.5) difficiles.push(`${nom} (${pourcent(taux)})`);
  }
  if (reussies.length || difficiles.length) {
    lignes.push([reussies.length ? `Quiz réussis : ${reussies.join(', ')}` : '', difficiles.length ? `quiz difficiles : ${difficiles.join(', ')}` : '']
      .filter(Boolean).join(' ; ') + '.');
  }

  if (iaReussies.size) {
    const semaines = IA_WEEKS.filter((w) => w.ready);
    lignes.push(`L'essentiel de l'IA : ${iaReussies.size} semaine${iaReussies.size > 1 ? 's' : ''} réussie${iaReussies.size > 1 ? 's' : ''} sur ${semaines.length}.`);
  }

  // Notes de l'élève puis remarques de Socrate : les plus récentes, dans la place qui reste (5 lignes au total).
  const place = 5 - lignes.length;
  const recentes = notes.filter((n) => n.origine === 'eleve').slice(-Math.max(1, Math.min(2, place)));
  if (recentes.length) lignes.push(`Notes de l'élève : ${recentes.map((n) => `« ${n.texte} »`).join(' ; ')}.`);
  const remarques = notes.filter((n) => n.origine === 'socrate').slice(-2);
  if (remarques.length && lignes.length < 5) lignes.push(`Socrate a remarqué : ${remarques.map((n) => n.texte.replace(/[.\s]+$/, '')).join(' ; ')}.`);
  return { lignes: lignes.slice(0, 5), notes };
}

// Retour de l'élève : sa première conversation de la journée. Un compteur par élève et par jour (table Compteur),
// pour que chaque élève ait son rappel, même sur un ordinateur d'école partagé.
const cleRetour = (userId: string) => `carnet-retour:${userId}:${new Date().toISOString().slice(0, 10)}`;

/** Vrai si Socrate n'a pas encore fait son rappel aujourd'hui. Base en panne : faux (pas de rappel à chaque question). */
export async function retourDuJour(userId: string): Promise<boolean> {
  try {
    return (await prisma.compteur.findUnique({ where: { cle: cleRetour(userId) } })) === null;
  } catch {
    return false;
  }
}

/** Note que le rappel du jour a été fait. */
export async function noterRetour(userId: string): Promise<void> {
  const cle = cleRetour(userId);
  try {
    await prisma.compteur.upsert({
      where: { cle }, create: { cle, nombre: 1, expireLe: new Date(Date.now() + 2 * 24 * 3600_000) }, update: { nombre: { increment: 1 } },
    });
  } catch {}
}

/** Bloc ajouté à la consigne de Socrate (vide si le carnet ne contient rien). */
export async function resumeCarnet(userId: string | undefined | null): Promise<string> {
  if (!userId) return '';
  const { lignes } = await lignesCarnet(userId).catch(() => ({ lignes: [] as string[] }));
  return lignes.join('\n').slice(0, RESUME_MAX);
}

/** « Qu'est-ce que tu sais de moi ? » : phrase à dire à voix haute. */
export async function phraseCarnet(userId: string): Promise<string> {
  const { lignes, notes } = await lignesCarnet(userId);
  const sansNotes = lignes.filter((l) => !l.startsWith("Notes de l'élève") && !l.startsWith('Socrate a remarqué'));
  const morceaux = [...sansNotes];
  const dictees = notes.filter((n) => n.origine === 'eleve');
  const remarques = notes.filter((n) => n.origine === 'socrate');
  if (dictees.length) morceaux.push(`Vous m'avez demandé de retenir : ${dictees.slice(-5).map((n) => n.texte).join(' ; ')}.`);
  if (remarques.length) morceaux.push(`J'ai aussi remarqué : ${remarques.slice(-3).map((n) => n.texte.replace(/[.\s]+$/, '')).join(' ; ')}.`);
  if (!morceaux.length) return "Je ne sais encore presque rien de vous. Dites-moi « retenez que… » pour que je note quelque chose.";
  return `Voici ce que je sais de vous. ${morceaux.join(' ')} Vous pouvez me dire « oubliez ça » pour effacer votre dernière note.`;
}


/**
 * Synchronisation (site central) : carnet reçu d'un ordinateur d'école. Gardé seulement s'il est plus récent
 * que celui du site. Renvoie vrai s'il a été enregistré. L'appelant vérifie l'élève et la date.
 */
export async function recevoirCarnet(userId: string, notesRecues: unknown, modifieLe: Date): Promise<boolean> {
  const avant = await prisma.carnetEleve.findUnique({ where: { userId }, select: { modifieLe: true } });
  if (avant && avant.modifieLe.getTime() >= modifieLe.getTime()) return false;
  const data = { notes: notesValides(notesRecues) as any, modifieLe };
  await prisma.carnetEleve.upsert({ where: { userId }, update: data, create: { userId, ...data } });
  return true;
}
