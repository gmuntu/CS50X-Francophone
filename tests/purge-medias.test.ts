// Visage et voix supprimés 6 mois après la validation du projet final (et avec le compte de l'élève).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

type Projet = { id: string; userId: string; status: string; reviewedAt: Date | null; voiceRefUrl: string | null; voiceDefenseUrl: string | null; examFaceUrls: string[] | null; defenseTranscript: unknown };
type Empreinte = { id: string; userId: string; faceUrls: string[]; voiceUrl: string };
const { base, fichiers, refuses } = vi.hoisted(() => ({
  base: { projets: [] as any[], empreintes: [] as any[] },
  fichiers: new Set<string>(),
  refuses: new Set<string>(), // fichiers dont la suppression échoue
}));
vi.mock('@/lib/blob', () => ({
  deleteBlob: async (u: string) => { if (refuses.has(u)) return false; fichiers.delete(u); return true; },
}));
// Petite base en mémoire : seulement les filtres utilisés par lib/purge-medias.ts.
const date = (c: any, v: Date | null) => {
  if (c === undefined) return true;
  if (c === null) return v === null;
  if (c.lte) return !!v && v <= c.lte;
  if (c.gt) return !!v && v > c.gt;
  return true;
};
const correspond = (p: any, w: any): boolean => {
  if (!w) return true;
  if (w.userId?.in && !w.userId.in.includes(p.userId)) return false;
  if (typeof w.userId === 'string' && p.userId !== w.userId) return false;
  if (typeof w.status === 'string' && p.status !== w.status) return false;
  if (w.status?.not && p.status === w.status.not) return false;
  if ('reviewedAt' in w && !date(w.reviewedAt, p.reviewedAt)) return false;
  if (w.OR && !w.OR.some((o: any) => {
    if (o.voiceRefUrl) return p.voiceRefUrl !== null;
    if (o.voiceDefenseUrl) return p.voiceDefenseUrl !== null;
    if (o.examFaceUrls) return p.examFaceUrls !== null;
    return correspond(p, o);
  })) return false;
  return true;
};
vi.mock('@prisma/client', () => ({ Prisma: { DbNull: null } }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    finalProject: {
      findMany: async ({ where }: any) => base.projets.filter((p) => correspond(p, where)),
      update: async ({ where, data }: any) => Object.assign(base.projets.find((p) => p.id === where.id), data),
      delete: async ({ where }: any) => { base.projets = base.projets.filter((p) => p.id !== where.id); },
    },
    identityProfile: {
      findMany: async ({ where }: any) => base.empreintes.filter((e) => where.userId.in.includes(e.userId)),
      findUnique: async ({ where }: any) => base.empreintes.find((e) => e.userId === where.userId) ?? null,
      delete: async ({ where }: any) => { base.empreintes = base.empreintes.filter((e) => e.id !== where.id); },
    },
  },
}));

import { dateLimite, purgerMediasExpires, supprimerDonneesSensibles } from '@/lib/purge-medias';

const MAINTENANT = new Date('2027-07-01T12:00:00Z');
const ilYa = (mois: number, jours = 0) => { const d = new Date(MAINTENANT); d.setMonth(d.getMonth() - mois); d.setDate(d.getDate() - jours); return d; };
const projet = (userId: string, status: string, reviewedAt: Date | null): Projet => {
  const p = { id: `p-${userId}-${base.projets.length}`, userId, status, reviewedAt, voiceRefUrl: `local://medias/voix/${userId}-ref.webm`, voiceDefenseUrl: `local://medias/voix/${userId}-def.webm`, examFaceUrls: [`local://medias/examen/${userId}-1.jpg`, `local://medias/examen/${userId}-2.jpg`], defenseTranscript: [{ who: 'eleve', text: 'ma réponse' }] };
  [p.voiceRefUrl, p.voiceDefenseUrl, ...p.examFaceUrls].forEach((f) => fichiers.add(f));
  base.projets.push(p); return p;
};
const empreinte = (userId: string): Empreinte => {
  const e = { id: `e-${userId}`, userId, faceUrls: [0, 1, 2].map((i) => `local://medias/identite/${userId}-face${i}.jpg`), voiceUrl: `local://medias/identite/${userId}-voix.webm` };
  [...e.faceUrls, e.voiceUrl].forEach((f) => fichiers.add(f));
  base.empreintes.push(e); return e;
};
const restants = (userId: string) => [...fichiers].filter((f) => f.includes(`/${userId}-`));

beforeEach(() => { base.projets = []; base.empreintes = []; fichiers.clear(); refuses.clear(); vi.unstubAllEnvs(); vi.stubEnv('PURGE_MEDIAS_ACTIVE', '1'); });

describe('Suppression 6 mois après la validation', () => {
  it('validé il y a 6 mois et 1 jour : visage et voix supprimés ; transcription et note gardées', async () => {
    const p = projet('ana', 'VALIDATED', ilYa(6, 1)); empreinte('ana');
    expect(await purgerMediasExpires(MAINTENANT)).toMatchObject({ mode: 'suppression', projets: 1, empreintes: 1, echecs: 0 });
    expect(restants('ana')).toEqual([]);
    expect(p).toMatchObject({ voiceRefUrl: null, voiceDefenseUrl: null, examFaceUrls: null, status: 'VALIDATED' });
    expect(p.defenseTranscript).toEqual([{ who: 'eleve', text: 'ma réponse' }]);
    expect(base.empreintes).toEqual([]);
  });
  it('validé il y a 5 mois : rien n’est supprimé', async () => {
    projet('bob', 'VALIDATED', ilYa(5)); empreinte('bob');
    expect(await purgerMediasExpires(MAINTENANT)).toMatchObject({ mode: 'suppression', projets: 0, empreintes: 0, echecs: 0 });
    expect(restants('bob')).toHaveLength(8);
  });
  it.each(['SUBMITTED', 'DEFENDED', 'REDO'])('projet non validé (%s), même ancien : rien n’est supprimé', async (s) => {
    projet('cam', s, s === 'REDO' ? ilYa(9) : null); empreinte('cam');
    expect(await purgerMediasExpires(MAINTENANT)).toMatchObject({ mode: 'suppression', projets: 0, empreintes: 0, echecs: 0 });
    expect(restants('cam')).toHaveLength(8);
  });
  it('une autre formation en cours : médias de l’ancien examen supprimés, empreinte GARDÉE', async () => {
    projet('dia', 'VALIDATED', ilYa(7)); const enCours = projet('dia', 'DEFENDED', null); empreinte('dia');
    expect(await purgerMediasExpires(MAINTENANT)).toMatchObject({ mode: 'suppression', projets: 1, empreintes: 0, echecs: 0 });
    expect(base.empreintes).toHaveLength(1);
    expect(enCours.voiceDefenseUrl).not.toBeNull();
  });
  it('fichier impossible à supprimer : la référence reste (nouvel essai le lendemain)', async () => {
    const p = projet('eva', 'VALIDATED', ilYa(8)); const e = empreinte('eva');
    refuses.add(p.voiceDefenseUrl!); refuses.add(e.voiceUrl);
    expect(await purgerMediasExpires(MAINTENANT)).toMatchObject({ mode: 'suppression', projets: 0, empreintes: 0, echecs: 2 });
    expect(p.voiceDefenseUrl).not.toBeNull();
    expect(base.empreintes).toHaveLength(1);
    refuses.clear();
    expect(await purgerMediasExpires(MAINTENANT)).toMatchObject({ mode: 'suppression', projets: 1, empreintes: 1, echecs: 0 });
    expect(restants('eva')).toEqual([]);
  });
  it('date limite : exactement 6 mois avant', () => {
    expect(dateLimite(MAINTENANT).toISOString()).toBe('2027-01-01T12:00:00.000Z');
  });
});

describe('Mode simulation (par défaut) : on compte, on ne supprime rien', () => {
  it('sans le réglage PURGE_MEDIAS_ACTIVE=1 : chiffres exacts, aucun fichier ni aucune référence touchés', async () => {
    vi.stubEnv('PURGE_MEDIAS_ACTIVE', '');
    const a = projet('ana', 'VALIDATED', ilYa(7)); empreinte('ana');
    projet('bob', 'VALIDATED', ilYa(8));               // examen seulement (pas d'empreinte)
    projet('cam', 'VALIDATED', ilYa(2)); empreinte('cam'); // trop récent
    expect(await purgerMediasExpires(MAINTENANT)).toEqual({ mode: 'simulation', eleves: 2, projets: 2, empreintes: 1, fichiers: 4 + 4 + 4, echecs: 0 });
    expect(fichiers.size).toBe(4 * 3 + 4 * 2);           // tout est encore là
    expect(a.voiceDefenseUrl).not.toBeNull();
    expect(base.empreintes).toHaveLength(2);
  });
  it.each(['', '0', 'oui', 'true'])('réglage « %s » : toujours simulation', async (v) => {
    vi.stubEnv('PURGE_MEDIAS_ACTIVE', v);
    projet('dan', 'VALIDATED', ilYa(9));
    expect((await purgerMediasExpires(MAINTENANT)).mode).toBe('simulation');
    expect(restants('dan')).toHaveLength(4);
  });
  it('ordinateur d’école : vraie suppression PAR DÉFAUT ; PURGE_MEDIAS_ACTIVE=0 la désactive', async () => {
    vi.stubEnv('SAVOIRIA_LOCAL', '1');
    for (const [v, mode] of [['', 'suppression'], ['1', 'suppression'], ['oui', 'suppression'], ['0', 'simulation']] as const) {
      base.projets = []; fichiers.clear();
      vi.stubEnv('PURGE_MEDIAS_ACTIVE', v);
      projet('eco', 'VALIDATED', ilYa(7));
      expect((await purgerMediasExpires(MAINTENANT)).mode, `réglage « ${v} »`).toBe(mode);
      expect(restants('eco'), `réglage « ${v} »`).toHaveLength(mode === 'suppression' ? 0 : 4);
    }
  });
  it('site en ligne : inchangé (simulation sans PURGE_MEDIAS_ACTIVE=1)', async () => {
    vi.stubEnv('SAVOIRIA_LOCAL', ''); vi.stubEnv('PURGE_MEDIAS_ACTIVE', '');
    projet('web', 'VALIDATED', ilYa(7));
    expect((await purgerMediasExpires(MAINTENANT)).mode).toBe('simulation');
    vi.stubEnv('PURGE_MEDIAS_ACTIVE', '1');
    expect((await purgerMediasExpires(MAINTENANT)).mode).toBe('suppression');
  });
  it('la page admin calcule toujours en simulation (elle ne supprime jamais)', () => {
    const page = readFileSync('app/admin/projets/page.tsx', 'utf8');
    expect(page).toMatch(/purgerMediasExpires\(new Date\(\), true\)/);
    expect(page).toMatch(/SIMULATION, rien n’est supprimé/);
    expect(page).toMatch(/PURGE_MEDIAS_ACTIVE=1/);
  });
});

describe('Suppression d’un compte élève', () => {
  it('empreinte, médias d’examen et projets supprimés avec le compte', async () => {
    projet('fay', 'DEFENDED', null); empreinte('fay'); projet('gus', 'DEFENDED', null);
    expect(await supprimerDonneesSensibles('fay')).toBe(true);
    expect(restants('fay')).toEqual([]);
    expect(base.empreintes).toEqual([]);
    expect(base.projets.map((p) => p.userId)).toEqual(['gus']); // l'autre élève n'est pas touché
  });
  it('un fichier ne part pas : échec signalé, le compte est gardé par la route', async () => {
    const e = empreinte('hal'); refuses.add(e.faceUrls[1]);
    expect(await supprimerDonneesSensibles('hal')).toBe(false);
    const route = readFileSync('app/api/admin/users/route.ts', 'utf8');
    expect(route.indexOf('supprimerDonneesSensibles(userId)')).toBeGreaterThan(0);
    expect(route.indexOf('supprimerDonneesSensibles(userId)')).toBeLessThan(route.indexOf('prisma.user.delete'));
  });
});

describe('La suppression tourne toute seule', () => {
  it('en ligne : chaque jour (tâche programmée) ; ordinateur d’école : au démarrage puis chaque jour', () => {
    expect(readFileSync('app/api/cron/rappel-whatsapp/route.ts', 'utf8')).toMatch(/await purgerMediasExpires\(\)/);
    expect(readFileSync('vercel.json', 'utf8')).toMatch(/\/api\/cron\/rappel-whatsapp/);
    const i = readFileSync('instrumentation.ts', 'utf8');
    expect(i).toMatch(/SAVOIRIA_LOCAL === '1'[\s\S]*purgerMediasExpires[\s\S]*setInterval\(purger, 24 \* 3600_000\)/);
  });
  it('une seule promesse affichée aux élèves : 6 mois après la validation du projet final', () => {
    const textes = ['components/formations/ia/oral-defense.tsx', 'components/identity/identity-enroll.tsx', 'components/formations/ia/voice-enroll.tsx', 'app/confidentialite/page.tsx']
      .map((f) => readFileSync(f, 'utf8'));
    for (const t of textes) {
      expect(t).toMatch(/6 mois après la validation de (mon|votre) projet final/);
      expect(t).not.toMatch(/fin de la formation/);
    }
  });
});
