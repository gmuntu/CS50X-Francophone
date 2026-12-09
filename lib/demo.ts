// Mode démo : Moseka, élève FICTIF, pour présenter le carnet de Socrate (investisseurs, partenaires).
// - Aucune vraie donnée : nom inventé, adresse électronique en « .invalid » (aucun message ne peut partir).
// - Remis dans le même état à chaque fois par l'administrateur (/admin/demo), sur le site ou sur un ordinateur
//   d'école (démo hors ligne avec Gemma) : semaines 0 à 3 terminées, semaine 4 « La Mémoire » en cours,
//   difficultés sur les pointeurs, carnet déjà rempli.
// - Jamais compté dans les statistiques ni listé avec les vrais élèves (voir SANS_DEMO).
// - Sans établissement : jamais envoyé à un ordinateur d'école ni suspendu par sa synchronisation.
// - Sécurité : le mot de passe est montré pendant les démos. Il change à chaque remise à zéro (10 caractères
//   aléatoires) et le compte se ferme tout seul 48 h après (accessExpiresAt, vérifié à la connexion).
//   Moseka reçoit aussi un NOUVEL identifiant à chaque remise à zéro : une session ouverte lors d'une démo
//   précédente ne correspond plus à aucun compte, et le site la ferme à sa requête suivante (auth.ts relit le compte
//   de Moseka à chaque requête, au lieu de toutes les 5 minutes pour les autres comptes).
import { randomBytes, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import type { Note } from '@/lib/carnet-texte';

import { DEMO_PREFIXE, estIdDemo } from '@/lib/demo-id';

export { DEMO_PREFIXE } from '@/lib/demo-id';
const nouvelId = () => `${DEMO_PREFIXE}-${randomBytes(8).toString('hex')}`;
export const DEMO_EMAIL = 'moseka.demo@demo.savoiria.invalid';
export const DEMO_PRENOM = 'Moseka';

/** À ajouter aux recherches d'élèves (statistiques, listes) pour écarter l'élève de démo. */
export const SANS_DEMO = { NOT: { email: DEMO_EMAIL } } as const;

export const estDemo = (u: { id?: string | null; email?: string | null } | null | undefined) =>
  !!u && (estIdDemo(u.id) || u.email === DEMO_EMAIL);

/** Semaines CS50 terminées par Moseka (identifiants de config/course-modules.ts) et semaine en cours. */
export const SEMAINES_FAITES = [0, 1, 2, 3];
export const SEMAINE_EN_COURS = 4; // « La Mémoire » : les pointeurs

const JOUR = 24 * 3600_000;
const ilYa = (jours: number) => new Date(Date.now() - jours * JOUR);

/** Le carnet de départ : deux notes dictées par Moseka, deux remarques de Socrate. */
export function carnetDemo(): Note[] {
  return [
    { texte: 'Je veux créer une application pour le marché de mon quartier', date: ilYa(12).toISOString(), origine: 'eleve' },
    { texte: 'Comprend mieux avec des exemples de la vie courante.', date: ilYa(9).toISOString(), origine: 'socrate' },
    { texte: 'Je révise le soir, après les cours', date: ilYa(5).toISOString(), origine: 'eleve' },
    { texte: 'A du mal avec les pointeurs en C (adresse et valeur).', date: ilYa(1).toISOString(), origine: 'socrate' },
  ];
}

/** Durée d'ouverture du compte après une remise à zéro. */
export const DUREE_DEMO_MS = 48 * 3600_000;

// Lettres et chiffres faciles à dicter et à recopier (sans 0/o, 1/l/i).
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
/** « moseka- » + 10 caractères aléatoires (environ 50 bits). Nouveau à chaque remise à zéro. */
const nouveauMotDePasse = () => `moseka-${Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')}`;

/**
 * Crée Moseka ou le remet dans son état de départ (tout ce qu'il a fait pendant une démo est effacé).
 * Renvoie l'adresse et le nouveau mot de passe, à montrer à l'administrateur.
 */
export async function reinitialiserDemo(): Promise<{ email: string; motDePasse: string; expireLe: string }> {
  const motDePasse = nouveauMotDePasse();
  const expireLe = new Date(Date.now() + DUREE_DEMO_MS);
  const hache = await bcrypt.hash(motDePasse, 10);

  // Quiz et semaines existants dans cette base (un ordinateur d'école peut ne pas tout avoir).
  const lecons = await prisma.lesson.findMany({ where: { id: { in: [...SEMAINES_FAITES, SEMAINE_EN_COURS] } }, select: { id: true } });
  const existe = new Set(lecons.map((l) => l.id));
  const quiz = await prisma.quiz.findMany({
    where: { lessonId: { in: [...SEMAINES_FAITES, SEMAINE_EN_COURS] } },
    select: { id: true, lessonId: true },
    orderBy: { createdAt: 'asc' },
  });
  const unQuiz = (lessonId: number) => quiz.find((q) => q.lessonId === lessonId);

  const id = nouvelId();
  await prisma.$transaction(async (tx) => {
    // Tout effacer : quiz (non supprimés avec le compte), compteurs (quotas, rappel du jour), puis le compte
    // (inscriptions, progression, carnet, conversations… partent avec lui).
    // Anciens Moseka : par leur adresse ou le début de leur identifiant (jamais un vrai compte).
    const anciens = (await tx.user.findMany({ where: { OR: [{ email: DEMO_EMAIL }, { id: { startsWith: DEMO_PREFIXE } }] }, select: { id: true } })).map((u) => u.id);
    if (anciens.length) await tx.quizAttempt.deleteMany({ where: { userId: { in: anciens } } });
    await tx.compteur.deleteMany({ where: { cle: { contains: DEMO_PREFIXE } } });
    if (anciens.length) await tx.user.deleteMany({ where: { id: { in: anciens } } });

    await tx.user.create({
      data: {
        id, email: DEMO_EMAIL, emailVerified: new Date(), password: hache,
        name: DEMO_PRENOM, firstName: DEMO_PRENOM, lastName: '(démo)',
        role: 'STUDENT', status: 'ACTIVE', studentType: 'LIBRE', paymentStatus: 'PAID',
        accessExpiresAt: expireLe, // compte fermé 48 h après la remise à zéro
        createdAt: ilYa(30),
      },
    });
    await tx.inscriptionFormation.create({
      data: { userId: id, formation: 'cs50x', statut: 'VALIDEE', studentType: 'LIBRE', paymentStatus: 'PAID', valideeLe: ilYa(30) },
    });
    const faites = SEMAINES_FAITES.filter((id) => existe.has(id));
    if (faites.length) {
      await tx.progress.createMany({
        data: faites.map((lessonId, i) => ({ userId: id, lessonId, status: 'COMPLETED' as const, score: 80, completedAt: ilYa(25 - i * 6) })),
      });
    }
    if (existe.has(SEMAINE_EN_COURS)) {
      await tx.progress.create({ data: { userId: id, lessonId: SEMAINE_EN_COURS, status: 'IN_PROGRESS' } });
    }
    // Quiz : réussis pour les semaines faites ; 4 sur 10 sur la mémoire (« quiz difficile » dans le carnet).
    const essais = [
      ...faites.flatMap((id, i) => { const q = unQuiz(id); return q ? [{ quizId: q.id, score: 8, total: 10, passed: true, createdAt: ilYa(24 - i * 6) }] : []; }),
      ...(() => { const q = unQuiz(SEMAINE_EN_COURS); return q ? [{ quizId: q.id, score: 4, total: 10, passed: false, createdAt: ilYa(1) }] : []; })(),
    ];
    if (essais.length) await tx.quizAttempt.createMany({ data: essais.map((e) => ({ ...e, userId: id, answers: {} })) });

    await tx.carnetEleve.create({ data: { userId: id, notes: carnetDemo() as any, modifieLe: ilYa(1) } });
  });

  return { email: DEMO_EMAIL, motDePasse, expireLe: expireLe.toISOString() };
}

/** État de Moseka pour la page d'administration : existe-t-il, et quand a-t-il été remis à zéro ? */
export async function etatDemo(): Promise<{ existe: boolean; ouvert: boolean; expireLe: string | null }> {
  const u = await prisma.user.findUnique({ where: { email: DEMO_EMAIL }, select: { accessExpiresAt: true } }).catch(() => null);
  const expire = u?.accessExpiresAt ?? null;
  return { existe: !!u, ouvert: !!expire && expire.getTime() > Date.now(), expireLe: expire ? expire.toISOString() : null };
}
