// Mode démo : Moseka, élève fictif remis à zéro par l'administrateur, jamais compté dans les statistiques.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import bcrypt from 'bcryptjs';

const { base, session } = vi.hoisted(() => ({
  session: { valeur: null as null | { user: { id: string } } },
  base: { appels: [] as [string, any][], roles: new Map<string, string>() },
}));
vi.mock('@/auth', () => ({ auth: async () => session.valeur }));
vi.mock('@/lib/prisma', () => {
  const note = (nom: string, rendu: any = { count: 0 }) => vi.fn(async (args: any) => { base.appels.push([nom, args]); return rendu; });
  const tx = {
    quizAttempt: { deleteMany: note('quizAttempt.deleteMany'), createMany: note('quizAttempt.createMany') },
    compteur: { deleteMany: note('compteur.deleteMany') },
    user: {
      findMany: vi.fn(async (args: any) => { base.appels.push(['user.findMany', args]); return [{ id: 'eleve-demo-moseka-ancien' }]; }),
      deleteMany: note('user.deleteMany'), create: note('user.create'),
    },
    inscriptionFormation: { create: note('inscriptionFormation.create') },
    progress: { createMany: note('progress.createMany'), create: note('progress.create') },
    carnetEleve: { create: note('carnetEleve.create') },
  };
  return {
    prisma: {
      ...tx,
      $transaction: vi.fn(async (f: any) => f(tx)),
      lesson: { findMany: vi.fn(async () => [0, 1, 2, 3, 4].map((id) => ({ id }))) },
      quiz: { findMany: vi.fn(async () => [0, 1, 2, 3, 4].map((id) => ({ id: `quiz-${id}`, lessonId: id }))) },
      user: { ...tx.user, findUnique: vi.fn(async ({ where }: any) => (base.roles.has(where.id) ? { role: base.roles.get(where.id), updatedAt: new Date() } : null)) },
    },
  };
});

import { carnetDemo, DEMO_EMAIL, DEMO_PREFIXE, estDemo, reinitialiserDemo, SANS_DEMO } from '@/lib/demo';
import { donneeSensible, notesValides } from '@/lib/carnet-texte';
import { GET, POST } from '@/app/api/admin/demo/route';

const appel = (nom: string) => base.appels.find(([n]) => n === nom)?.[1];

beforeEach(() => {
  base.appels.length = 0;
  base.roles = new Map([['admin-1', 'ADMIN'], ['eleve-1', 'STUDENT']]);
  session.valeur = null;
});

describe('Moseka : élève fictif', () => {
  it('rien de réel : adresse en « .invalid », carnet sans donnée sensible, notes et remarques bien rangées', () => {
    expect(DEMO_EMAIL).toMatch(/\.invalid$/);
    const notes = carnetDemo();
    expect(notes.every((n) => !donneeSensible(n.texte))).toBe(true);
    expect(notesValides(notes)).toHaveLength(4); // la synchronisation et la lecture les gardent toutes
    expect(notes.map((n) => n.origine)).toEqual(['eleve', 'socrate', 'eleve', 'socrate']);
    expect(notes.some((n) => /pointeurs/.test(n.texte))).toBe(true);
    expect(estDemo({ email: DEMO_EMAIL })).toBe(true);
    expect(estDemo({ id: 'eleve-demo-moseka-0123456789abcdef' })).toBe(true);
    expect(estDemo({ id: 'eleve-1', email: 'vrai@exemple.cd' })).toBe(false);
  });

  it('remise à zéro : tout effacé, puis semaines 0 à 3 faites, semaine 4 en cours, quiz mémoire raté, carnet rempli', async () => {
    const { email, motDePasse } = await reinitialiserDemo();
    expect(email).toBe(DEMO_EMAIL);
    expect(motDePasse).toMatch(/^moseka-[a-hj-km-np-z2-9]{10}$/);
    const ordre = base.appels.map(([n]) => n);
    expect(ordre.slice(0, 4)).toEqual(['user.findMany', 'quizAttempt.deleteMany', 'compteur.deleteMany', 'user.deleteMany']);
    // Seuls les anciens Moseka sont cherchés et effacés : par leur adresse « .invalid » ou leur identifiant de démo.
    expect(appel('user.findMany').where).toEqual({ OR: [{ email: DEMO_EMAIL }, { id: { startsWith: DEMO_PREFIXE } }] });
    expect(appel('user.deleteMany').where).toEqual({ id: { in: ['eleve-demo-moseka-ancien'] } });
    expect(appel('compteur.deleteMany').where.cle.contains).toBe(DEMO_PREFIXE); // quotas et rappel du jour remis à zéro
    const u = appel('user.create').data;
    // Nouvel identifiant à chaque fois : une session d'une démo précédente ne correspond plus à aucun compte.
    expect(u.id).toMatch(/^eleve-demo-moseka-[0-9a-f]{16}$/);
    expect(u.id).not.toBe('eleve-demo-moseka-ancien');
    expect(appel('progress.create').data.userId).toBe(u.id);
    expect(u).toMatchObject({ email: DEMO_EMAIL, firstName: 'Moseka', role: 'STUDENT', status: 'ACTIVE' });
    expect(u.institutionId).toBeUndefined(); // jamais envoyé à un ordinateur d'école
    // Compte fermé tout seul 48 h après : un mot de passe vu pendant la démo ne sert plus ensuite.
    const reste = u.accessExpiresAt.getTime() - Date.now();
    expect(reste).toBeGreaterThan(47.9 * 3600_000);
    expect(reste).toBeLessThanOrEqual(48 * 3600_000);
    expect(await bcrypt.compare(motDePasse, u.password)).toBe(true);
    expect(appel('inscriptionFormation.create').data).toMatchObject({ formation: 'cs50x', statut: 'VALIDEE' });
    expect(appel('progress.createMany').data.map((p: any) => [p.lessonId, p.status])).toEqual([[0, 'COMPLETED'], [1, 'COMPLETED'], [2, 'COMPLETED'], [3, 'COMPLETED']]);
    expect(appel('progress.create').data).toMatchObject({ lessonId: 4, status: 'IN_PROGRESS' });
    const quiz = appel('quizAttempt.createMany').data;
    expect(quiz.find((q: any) => q.quizId === 'quiz-4')).toMatchObject({ score: 4, total: 10, passed: false });
    expect(appel('carnetEleve.create').data.notes).toHaveLength(4);
    // Un nouveau mot de passe à chaque fois
    expect((await reinitialiserDemo()).motDePasse).not.toBe(motDePasse);
    const ids = base.appels.filter(([n]) => n === 'user.create').map(([, a]) => a.data.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('réservé aux administrateurs', async () => {
    expect((await POST()).status).toBe(401);
    session.valeur = { user: { id: 'eleve-1' } };
    expect((await POST()).status).toBe(403);
    expect((await GET()).status).toBe(403);
    session.valeur = { user: { id: 'admin-1' } };
    expect((await POST()).status).toBe(200);
    expect(await (await GET()).json()).toMatchObject({ existe: false, ouvert: false });
  });

  it('jamais compté ni listé avec les vrais élèves', () => {
    expect(SANS_DEMO).toEqual({ NOT: { email: DEMO_EMAIL } });
    const admin = readFileSync('app/admin/page.tsx', 'utf8');
    expect(admin).toContain('prisma.user.count({ where: SANS_DEMO })');
    expect(admin).toContain('prisma.quizAttempt.count({ where: { OR: [{ userId: null }, { user: SANS_DEMO }] } })');
    expect(readFileSync('app/admin/users/page.tsx', 'utf8')).toContain('where: SANS_DEMO');
    expect(readFileSync('app/api/admin/inscriptions/route.ts', 'utf8')).toContain("user: { role: 'STUDENT', ...SANS_DEMO }");
  });
});
