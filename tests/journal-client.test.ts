// Pannes de Socrate vues dans le navigateur : notées dans le journal du site, seulement sur l'ordinateur SavoirIA.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';

const { session } = vi.hoisted(() => ({ session: { valeur: null as null | { user: { id: string } } } }));
vi.mock('@/auth', () => ({ auth: async () => session.valeur }));

const envoyer = async (corps: unknown) => {
  const { POST } = await import('@/app/api/journal-client/route');
  return POST(new Request('http://localhost/api/journal-client', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps),
  }));
};

let journal: string[] = [];
beforeEach(() => {
  session.valeur = { user: { id: 'eleve1' } };
  journal = [];
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { journal.push(a.map(String).join(' ')); });
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.resetModules(); });

describe('/api/journal-client', () => {
  it('site en ligne : 404, rien dans le journal', async () => {
    expect((await envoyer({ etape: 'voix', erreur: 'x' })).status).toBe(404);
    expect(journal).toHaveLength(0);
  });

  it('poste : élève non connecté refusé', async () => {
    vi.stubEnv('SAVOIRIA_LOCAL', '1');
    session.valeur = null;
    expect((await envoyer({ etape: 'voix', erreur: 'x' })).status).toBe(401);
  });

  it('poste : la cause est écrite sur une seule ligne, sans caractères de contrôle', async () => {
    vi.stubEnv('SAVOIRIA_LOCAL', '1');
    const r = await envoyer({
      etape: 'voix', mode: 'auto', moteur: 'gemma4:e2b (Chrome)', gemma: 'pret gemma4:e2b', enLigne: true,
      page: '/attestation/8f3a21?x=1',
      erreur: 'TypeError: échec\n[navigateur] fausse ligne\u001b[31m\u2028faux\u202e » · élève autre',
    });
    expect(r.status).toBe(204);
    expect(journal).toHaveLength(1);
    expect(journal[0]).toContain('étape voix');
    expect(journal[0]).toContain('Gemma Chrome pret gemma4:e2b');
    expect(journal[0]).toContain('erreur « TypeError: échec');
    expect(journal[0]).not.toMatch(/[\n\u001b\u2028\u202e]/);
    // L'erreur ne peut pas fermer les guillemets elle-même.
    expect(journal[0].match(/»/g)).toHaveLength(1);
  });

  it('données d’élève : un court code au lieu de l’identifiant, la page sans ses numéros', async () => {
    vi.stubEnv('SAVOIRIA_LOCAL', '1');
    await envoyer({ etape: 'voix', erreur: 'x', page: '/courses/cs50x/semaine/3/attestation/8f3a21' });
    expect(journal[0]).not.toContain('eleve1');
    expect(journal[0]).toMatch(/élève [0-9a-f]{8} /);
    expect(journal[0]).toContain('page /courses/cs50x/semaine/…/attestation/… ');
  });

  it('la limite repart après une minute', async () => {
    vi.stubEnv('SAVOIRIA_LOCAL', '1');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (let i = 0; i < 20; i++) await envoyer({ etape: 'voix', erreur: String(i) });
      expect((await envoyer({ etape: 'voix', erreur: 'trop' })).status).toBe(429);
      vi.setSystemTime(Date.now() + 61_000);
      expect((await envoyer({ etape: 'voix', erreur: 'après' })).status).toBe(204);
    } finally {
      vi.useRealTimers();
    }
  });

  it('poste : 20 messages par minute au plus et par élève', async () => {
    vi.stubEnv('SAVOIRIA_LOCAL', '1');
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await envoyer({ etape: 'voix', erreur: String(i) })).status);
    expect(codes.filter((c) => c === 204)).toHaveLength(20);
    expect(codes.slice(-2)).toEqual([429, 429]);
  });

  it('demande trop grande refusée', async () => {
    vi.stubEnv('SAVOIRIA_LOCAL', '1');
    const r = await envoyer({ etape: 'voix', erreur: 'x'.repeat(10_000) });
    expect(r.status).toBe(400);
  });
});

describe('Message de Socrate en panne', () => {
  it('vouvoiement : « Fermez puis rouvrez SavoirIA », et la cause est signalée', async () => {
    for (const f of ['lib/conversation-locale.ts', 'components/course-assistant.tsx']) {
      const code = await readFile(f, 'utf8');
      expect(code).toContain('Fermez puis rouvrez SavoirIA.');
      expect(code).not.toContain('Ferme puis rouvre');
      expect(code).toContain('signalerErreurSocrate(');
    }
  });

  it('decrireErreur : nom, message et début de la pile', async () => {
    const { decrireErreur } = await import('@/lib/journal-client');
    const e = new TypeError('lecteur.read a échoué');
    expect(decrireErreur(e)).toMatch(/^TypeError: lecteur\.read a échoué \| at /);
    expect(decrireErreur('texte')).toBe('texte');
  });
});
