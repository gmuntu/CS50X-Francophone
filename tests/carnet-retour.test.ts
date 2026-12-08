// Carnet : au retour de l'élève (première question de la journée), Socrate rappelle UN point du carnet.
// Une seule fois par élève et par jour, même sur un ordinateur d'école partagé. Fausse base en mémoire.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { session, compteurs, carnet } = vi.hoisted(() => ({
  session: { valeur: null as null | { user: { id: string } } },
  compteurs: new Map<string, any>(),
  carnet: { resume: 'Socrate a remarqué : A du mal avec les pointeurs.' },
}));
vi.mock('@/auth', () => ({ auth: async () => session.valeur }));
vi.mock('@/lib/quota', () => ({ quotaIA: async () => null, depasse: async () => false }));
vi.mock('@/lib/acces-formation', () => ({ refusSiPasInscrit: async () => null }));
vi.mock('@/lib/tuteur-contexte', () => ({ systemeTuteur: async () => 'CONSIGNES DU TUTEUR' }));
vi.mock('@/lib/courses/progress', () => ({ passedWeeks: async () => new Set<number>() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    compteur: {
      findUnique: vi.fn(async ({ where }: any) => compteurs.get(where.cle) ?? null),
      upsert: vi.fn(async ({ where, create }: any) => { compteurs.set(where.cle, create); return create; }),
    },
    carnetEleve: { findUnique: vi.fn(async () => null), upsert: vi.fn() },
    progress: { findMany: vi.fn(async () => []) },
    quizAttempt: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock('@/lib/carnet', async (original) => ({ ...(await original<any>()), resumeCarnet: async () => carnet.resume }));

import { POST as tuteur } from '@/app/api/tutor/route';
import { GET as lireCarnet, POST as changerCarnet } from '@/app/api/carnet/route';
import { blocCarnet, CONSIGNE_RETOUR } from '@/lib/carnet-texte';
import { preparerTuteur } from '@/lib/tuteur-consigne';

let consignes: string[] = [];
beforeEach(() => {
  compteurs.clear();
  carnet.resume = 'Socrate a remarqué : A du mal avec les pointeurs.';
  session.valeur = { user: { id: 'eleve-1' } };
  process.env.GEMINI_API_KEY = 'cle-test';
  consignes = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    consignes.push(JSON.parse(String(init?.body)).systemInstruction.parts[0].text);
    return new Response('data: {}\n\n', { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.GEMINI_API_KEY; });

const question = (messages: unknown[], extra: Record<string, unknown> = {}) =>
  tuteur(new Request('http://x/api/tutor', { method: 'POST', body: JSON.stringify({ moduleId: 1, messages, ...extra }) }) as any);
const une = [{ role: 'user', content: 'Bonjour Socrate' }];

describe('Rappel au retour de l’élève', () => {
  it('la consigne de rappel : une phrase au vouvoiement, puis la réponse ; sinon le carnet reste discret', () => {
    expect(blocCarnet('CS50 : semaine 3.', { retour: true })).toContain(CONSIGNE_RETOUR);
    expect(blocCarnet('CS50 : semaine 3.')).toMatch(/ne le récite pas/);
    expect(blocCarnet('', { retour: true })).toBe('');
    expect(CONSIGNE_RETOUR).toMatch(/au vouvoiement/);
    expect(CONSIGNE_RETOUR).toMatch(/« La dernière fois, les pointeurs vous posaient problème/);
  });

  it('une seule fois par jour, à la première question d’une conversation', async () => {
    await question(une);
    expect(consignes.at(-1)).toContain(CONSIGNE_RETOUR);
    await question(une); // nouvelle conversation le même jour : pas de second rappel
    expect(consignes.at(-1)).not.toContain(CONSIGNE_RETOUR);
    expect(consignes.at(-1)).toContain('A du mal avec les pointeurs');
  });

  it('pas en milieu de conversation, ni pour un carnet vide, ni dans la salle d’étude', async () => {
    await question([...une, { role: 'assistant', content: 'Bonjour !' }, { role: 'user', content: 'Une boucle ?' }]);
    expect(consignes.at(-1)).not.toContain(CONSIGNE_RETOUR);
    carnet.resume = '';
    await question(une);
    expect(consignes.at(-1)).not.toContain(CONSIGNE_RETOUR);
    expect(compteurs.size).toBe(0); // rien n'a été consommé
    const salle = await preparerTuteur({ approfondir: { contexte: 'Un document' } }, une as any, { carnet: 'x', retour: true });
    expect(salle.systeme).not.toContain(CONSIGNE_RETOUR);
  });

  it('chaque élève a son propre rappel (ordinateur partagé)', async () => {
    await question(une);
    session.valeur = { user: { id: 'eleve-2' } };
    await question(une);
    expect(consignes.at(-1)).toContain(CONSIGNE_RETOUR);
  });

  it('un navigateur ne peut pas forcer le rappel', async () => {
    await question(une);
    await question(une, { retour: true });
    expect(consignes.at(-1)).not.toContain(CONSIGNE_RETOUR);
  });

  it('conversation vocale en direct : /api/carnet dit si c’est le retour, « retour_vu » le note comme fait', async () => {
    expect((await (await lireCarnet()).json()).retour).toBe(true);
    await changerCarnet(new Request('http://x/api/carnet', { method: 'POST', body: '{"action":"retour_vu"}' }));
    expect((await (await lireCarnet()).json()).retour).toBe(false);
    await question(une);
    expect(consignes.at(-1)).not.toContain(CONSIGNE_RETOUR);
  });
});
