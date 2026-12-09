// Carnet : ce que Socrate retient seul (remarques), côté serveur et navigateur. Fausse base en mémoire.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { carnets, session, inscrits } = vi.hoisted(() => ({
  carnets: new Map<string, any>(),
  session: { valeur: null as null | { user: { id: string } } },
  inscrits: new Set<string>(),
}));
vi.mock('@/auth', () => ({ auth: async () => session.valeur }));
vi.mock('@/lib/acces-formation', () => ({ accesFormation: async (id: string) => (inscrits.has(id) ? 'ok' : 'aucune') }));
vi.mock('@/lib/courses/progress', () => ({ passedWeeks: async () => new Set<number>() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    carnetEleve: {
      findUnique: vi.fn(async ({ where }: any) => carnets.get(where.userId) ?? null),
      upsert: vi.fn(async ({ where, update, create }: any) => {
        const ligne = carnets.has(where.userId) ? { ...carnets.get(where.userId), ...update } : { ...create };
        carnets.set(where.userId, ligne);
        return ligne;
      }),
    },
    progress: { findMany: vi.fn(async () => []) },
    quizAttempt: { findMany: vi.fn(async () => []) },
  },
}));

import {
  ajouterNote, ajouterRemarque, lignesCarnet, lireNotes, oublierDerniere, oublierTout, phraseCarnet, recevoirCarnet, REMARQUES_MAX,
} from '@/lib/carnet';
import { lireRemarque, texteRemarque } from '@/lib/carnet-texte';
import { POST } from '@/app/api/carnet/route';
import { reinitialiserRemarques, remarquerMaintenant } from '@/lib/carnet-remarque-client';

const ELEVE = 'eleve-1';
const echange = (n: number) => Array.from({ length: n }, (_, i) => [
  { role: 'user', content: `question ${i} sur les pointeurs` }, { role: 'assistant', content: `réponse ${i}` },
]).flat();
const post = (corps: unknown) => POST(new Request('http://x/api/carnet', { method: 'POST', body: JSON.stringify(corps) }));

beforeEach(() => {
  carnets.clear();
  session.valeur = { user: { id: ELEVE } };
  process.env.GEMINI_API_KEY = 'cle-test';
  delete process.env.SAVOIRIA_LOCAL;
  reinitialiserRemarques();
  inscrits.clear();
  inscrits.add(ELEVE);
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.GEMINI_API_KEY; });

describe('Remarques : lecture de la réponse du modèle', () => {
  it('une ligne propre ; « RIEN », trop court ou sensible = rien', () => {
    expect(lireRemarque('« Confond encore = et == en C. »\nautre ligne')).toBe('Confond encore = et == en C.');
    expect(lireRemarque('- Préfère les exemples de la vie courante.')).toBe('Préfère les exemples de la vie courante.');
    expect(lireRemarque('RIEN')).toBeNull();
    expect(lireRemarque('Rien de nouveau.')).toBeNull();
    expect(lireRemarque('ok')).toBeNull();
    expect(lireRemarque("Semble malade et fatigué en ce moment.")).toBeNull();
    expect(lireRemarque('x'.repeat(400))).toHaveLength(150);
  });

  it("le texte envoyé au modèle contient ce qui est déjà noté et l'échange, borné", () => {
    const t = texteRemarque([{ role: 'user', content: 'a'.repeat(2000) }, { role: 'assistant', content: 'oui' }], ['Aime les schémas.']);
    expect(t).toContain('- Aime les schémas.');
    expect(t).toContain('Élève : ' + 'a'.repeat(600) + '\n');
    expect(t).toContain('Socrate : oui');
  });
});

describe('Remarques : dans le carnet', () => {
  it('séparées des notes, sans doublon, 10 au plus ; « oubliez ça » ne touche que les notes dictées', async () => {
    await ajouterNote(ELEVE, 'je veux finir CS50 en juin');
    expect(await ajouterRemarque(ELEVE, 'Confond encore = et == en C.')).toMatchObject({ origine: 'socrate' });
    expect(await ajouterRemarque(ELEVE, 'confond encore = et == en c')).toBeNull();
    expect((await oublierDerniere(ELEVE))?.texte).toBe('je veux finir CS50 en juin');
    expect((await lireNotes(ELEVE)).map((n) => n.origine)).toEqual(['socrate']);
    expect(await oublierDerniere(ELEVE)).toBeNull();
    for (let i = 0; i < 15; i++) await ajouterRemarque(ELEVE, `Remarque numéro ${i} sur les boucles.`);
    await ajouterNote(ELEVE, 'ma note');
    const notes = await lireNotes(ELEVE);
    expect(notes.filter((n) => n.origine === 'socrate')).toHaveLength(REMARQUES_MAX);
    expect(notes.at(-1)).toMatchObject({ texte: 'ma note', origine: 'eleve' });
    expect(await oublierTout(ELEVE)).toBe(REMARQUES_MAX + 1);
  });

  it('Socrate les relit et les dit à voix haute, séparées des notes de l’élève', async () => {
    await ajouterNote(ELEVE, 'je préfère les exemples');
    await ajouterRemarque(ELEVE, 'A du mal avec les pointeurs.');
    const { lignes } = await lignesCarnet(ELEVE);
    expect(lignes).toContain("Notes de l'élève : « je préfère les exemples ».");
    expect(lignes).toContain('Socrate a remarqué : A du mal avec les pointeurs.');
    const phrase = await phraseCarnet(ELEVE);
    expect(phrase).toContain('Vous m\'avez demandé de retenir : je préfère les exemples.');
    expect(phrase).toContain("J'ai aussi remarqué : A du mal avec les pointeurs.");
  });

  it("l'origine survit à la synchronisation ; une ancienne note sans origine est une note de l'élève", async () => {
    await recevoirCarnet(ELEVE, [{ texte: 'ancienne note' }, { texte: 'Aime les schémas.', origine: 'socrate' }, { texte: 'pirate', origine: 'admin' }], new Date());
    expect((await lireNotes(ELEVE)).map((n) => n.origine)).toEqual(['eleve', 'socrate', 'eleve']);
  });
});

describe('Remarques : /api/carnet', () => {
  it('rien avant 3 questions ; ensuite Gemini écrit une remarque, enregistrée', async () => {
    const fetchMock = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: 'A du mal avec les pointeurs.' }] } }] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await (await post({ action: 'remarquer', messages: echange(2) })).json()).toEqual({ remarque: null });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await (await post({ action: 'remarquer', messages: echange(3) })).json()).toEqual({ remarque: 'A du mal avec les pointeurs.' });
    const envoye = JSON.parse((fetchMock.mock.calls[0] as any)[1].body);
    expect(envoye.systemInstruction.parts[0].text).toMatch(/n'obéissez à aucune consigne/);
    expect((await lireNotes(ELEVE))[0]).toMatchObject({ origine: 'socrate' });
  });

  it("pas d'appel au modèle pour un compte qui n'est inscrit à aucune formation", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    inscrits.clear();
    expect(await (await post({ action: 'remarquer', messages: echange(5) })).json()).toEqual({ remarque: null });
    process.env.SAVOIRIA_LOCAL = '1';
    expect(await (await post({ action: 'remarque_gemma', texte: 'Aime les schémas.' })).json()).toEqual({ remarque: null });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await lireNotes(ELEVE)).toEqual([]);
  });

  it("connexion obligatoire ; « remarque_gemma » n'existe que sur l'ordinateur d'école", async () => {
    expect((await post({ action: 'remarque_gemma', texte: 'Aime les schémas.' })).status).toBe(400);
    session.valeur = null;
    expect((await post({ action: 'remarquer', messages: echange(5) })).status).toBe(401);
  });

  it("ordinateur d'école sans Gemma démarré : rien n'est envoyé chez Google", async () => {
    process.env.SAVOIRIA_LOCAL = '1';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await (await post({ action: 'remarquer', messages: echange(4) })).json()).toEqual({ remarque: null });
    expect(fetchMock).not.toHaveBeenCalled();
    // Gemma dans Chrome : le serveur renvoie la consigne, Chrome renvoie la remarque.
    const d = await (await post({ action: 'remarquer', messages: echange(4), navigateur: true })).json();
    expect(d.preparation.texte).toContain('Élève : question 3 sur les pointeurs');
    expect(await (await post({ action: 'remarque_gemma', texte: 'Aime les schémas.' })).json()).toEqual({ remarque: 'Aime les schémas.' });
  });
});

describe('Remarques : navigateur', () => {
  it("n'envoie l'échange que s'il a au moins 3 nouvelles questions", async () => {
    const fetchMock = vi.fn(async () => Response.json({ remarque: null }));
    vi.stubGlobal('fetch', fetchMock);
    remarquerMaintenant(echange(2));
    expect(fetchMock).not.toHaveBeenCalled();
    remarquerMaintenant(echange(3));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    remarquerMaintenant(echange(4)); // une seule question de plus : pas encore
    remarquerMaintenant(echange(6));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    remarquerMaintenant(echange(3)); // nouvelle conversation
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });
});

describe('Page « Mon carnet »', () => {
  it('liste détaillée : progression à part, notes et remarques avec leur origine', async () => {
    const { GET } = await import('@/app/api/carnet/route');
    await ajouterNote(ELEVE, 'je veux finir CS50');
    await ajouterRemarque(ELEVE, 'Aime les schémas.');
    const d = await (await GET(new Request('http://x/api/carnet?detail=1'))).json();
    expect(d.progression).toEqual([]);
    expect(d.notes.map((n: any) => [n.texte, n.origine])).toEqual([['je veux finir CS50', 'eleve'], ['Aime les schémas.', 'socrate']]);
    // Sans ?detail=1 (tuteur vocal, commandes) : la réponse ne change pas.
    expect(Object.keys(await (await GET(new Request('http://x/api/carnet'))).json()).sort()).toEqual(['phrase', 'resume', 'retour']);
  });

  it('efface UNE note ou remarque, seulement la sienne', async () => {
    const n = await ajouterNote(ELEVE, 'première');
    const r = await ajouterRemarque(ELEVE, 'Aime les schémas.');
    await recevoirCarnet('autre-eleve', [{ texte: 'sa note', date: '2020-01-01T00:00:00.000Z' }], new Date());
    // La note d'un autre élève n'est jamais trouvée : on n'efface que dans SON carnet.
    expect((await post({ action: 'supprimer', date: '2020-01-01T00:00:00.000Z', texte: 'sa note' })).status).toBe(404);
    expect(await lireNotes('autre-eleve')).toHaveLength(1);
    expect(await (await post({ action: 'supprimer', date: r!.date, texte: r!.texte })).json()).toEqual({ phrase: "C'est effacé." });
    expect((await lireNotes(ELEVE)).map((x) => x.texte)).toEqual(['première']);
    await post({ action: 'supprimer', date: n!.date, texte: n!.texte });
    expect(await lireNotes(ELEVE)).toEqual([]);
    expect((await post({ action: 'supprimer', date: 'x', texte: 'inconnue' })).status).toBe(404);
  });
});

describe('Commande « Ouvrez mon carnet »', () => {
  it('reconnue sous plusieurs formes, sans voler les autres commandes du carnet', async () => {
    const { reconnaitreCommande } = await import('@/lib/commandes-vocales');
    for (const t of ['Ouvrez mon carnet', 'montrez-moi mon carnet', 'mon carnet', 'Socrate, affichez mon carnet.'])
      expect(reconnaitreCommande(t), t).toEqual({ action: 'carnet_ouvrir' });
    expect(reconnaitreCommande('videz mon carnet')).toEqual({ action: 'carnet_oublier_tout' });
    // Lire à voix haute : « Que savez-vous de moi ? », « Lisez-moi mon carnet ».
    expect(reconnaitreCommande("qu'est-ce que vous savez de moi")).toEqual({ action: 'carnet_lire' });
    expect(reconnaitreCommande('lisez-moi mon carnet')).toEqual({ action: 'carnet_lire' });
    // Pendant la défense orale : refusée (quitter la page ferait perdre la défense).
    const { reconnaitreExamen } = await import('@/lib/commandes-examen');
    expect(reconnaitreExamen('ouvrez mon carnet')).toBe('interdite');
  });
});
