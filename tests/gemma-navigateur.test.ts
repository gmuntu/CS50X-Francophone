// Gemma dans Chrome (LiteRT-LM Web, WebGPU) sur l'ordinateur SavoirIA : la route prépare la consigne,
// Chrome répond ; E2B par défaut (E4B si « Gemma précis », puis E2B), puis Ollama en secours ; fichiers des modèles servis seulement sur le poste.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { session } = vi.hoisted(() => ({ session: { valeur: null as null | { user: { id: string; role?: string } } } }));
vi.mock('@/auth', () => ({ auth: async () => session.valeur }));
vi.mock('@/lib/quota', () => ({ quotaIA: async () => null, depasse: async () => false }));
vi.mock('@/lib/tuteur-contexte', () => ({ systemeTuteur: async () => 'CONSIGNES DU TUTEUR' }));
vi.mock('@/lib/acces-formation', () => ({ refusSiPasInscrit: async () => null }));
vi.mock('@/lib/carnet', () => ({ resumeCarnet: async () => '' }));

import { POST as tuteur } from '@/app/api/tutor/route';
import { GET as fichierGemma } from '@/app/api/gemma-navigateur/[dossier]/[fichier]/route';
import { CONSIGNE_SANS_FLATTERIE, type PreparationGemma } from '@/lib/gemini-tuteur';

const enc = new TextEncoder();
const historique = [
  { role: 'user', content: 'Bonjour' },
  { role: 'assistant', content: 'Bonjour ! Que voulez-vous comprendre ?' },
  { role: 'user', content: "C'est quoi une boucle ?" },
];
const demande = (corps: Record<string, unknown>) => tuteur(new Request('http://localhost/api/tutor', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ moduleId: 1, messages: historique, ...corps }),
}) as any);

let appels: { url: string; init?: RequestInit }[] = [];
function reseau() {
  appels = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    appels.push({ url: String(url), init });
    if (String(url).includes('generativelanguage.googleapis.com')) {
      return new Response(new ReadableStream({ start(c) {
        c.enqueue(enc.encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Réponse Ollama' }] } }] })}\n\n`));
        c.close();
      } }));
    }
    throw new Error(`adresse inattendue : ${url}`);
  }));
}
function poste() {
  vi.stubEnv('SAVOIRIA_LOCAL', '1');
  vi.stubEnv('GEMINI_API_KEY', 'local');
  (globalThis as any).__savoiriaLocal = true;
}

beforeEach(() => { session.valeur = { user: { id: 'eleve1', role: 'STUDENT' } }; });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); vi.doUnmock('@litert-lm/core'); delete (globalThis as any).__savoiriaLocal; });

describe('/api/tutor avec Gemma dans Chrome', () => {
  beforeEach(poste);

  it('Gemma + navigateur : consigne préparée en JSON, aucun appel à Ollama', async () => {
    reseau();
    const r = await demande({ moteur: 'gemma', navigateur: true });
    expect(r.status).toBe(200);
    expect(r.headers.get('X-Savoiria-Gemma-Navigateur')).toBe('1');
    const p = await r.json();
    expect(p.systeme).toContain('CONSIGNES DU TUTEUR');
    expect(p.systeme).toContain(CONSIGNE_SANS_FLATTERIE.trim());
    expect(p.messages).toEqual(historique);
    expect(p.maxTokens).toBe(2048);
    expect(appels).toHaveLength(0);
  });

  it('réponse vocale : jetons plafonnés comme avec Ollama', async () => {
    reseau();
    const p = await (await demande({ moteur: 'gemma', navigateur: true, voix: true })).json();
    expect(p.maxTokens).toBe(160);
  });

  it('Ollama reçoit aussi la consigne « pas de flatterie »', async () => {
    reseau();
    const r = await demande({ moteur: 'gemma' });
    expect(r.headers.get('X-Savoiria-Gemma-Navigateur')).toBeNull();
    const corps = JSON.parse(String(appels[0].init?.body));
    expect(corps.systemInstruction.parts[0].text).toContain("excellente question");
  });

  it('Gemini forcé : le champ navigateur ne change rien', async () => {
    reseau();
    const r = await demande({ moteur: 'gemini', navigateur: true, horsLigne: true });
    expect(r.status).toBe(503);
    expect(r.headers.get('X-Savoiria-Gemma-Navigateur')).toBeNull();
  });
});

describe('Site en ligne', () => {
  it('Auto + navigateur : Gemini comme d’habitude, avec la consigne « pas de flatterie »', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'cle');
    reseau();
    const r = await demande({ moteur: 'auto', navigateur: true });
    expect(r.headers.get('X-Savoiria-Gemma-Navigateur')).toBeNull();
    expect(r.headers.get('X-Savoiria-Moteur')).toBe('gemini');
    expect(JSON.parse(String(appels[0].init?.body)).systemInstruction.parts[0].text).toContain(CONSIGNE_SANS_FLATTERIE.trim());
  });

  it('chemin historique (sans choix de moteur) : Gemini reçoit aussi la consigne', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'cle');
    reseau();
    await demande({});
    expect(JSON.parse(String(appels[0].init?.body)).systemInstruction.parts[0].text).toContain(CONSIGNE_SANS_FLATTERIE.trim());
  });
});

describe('/api/gemma-navigateur : modèles et moteur servis par le poste', () => {
  const lire = (dossier: string, fichier: string, entetes: Record<string, string> = {}) =>
    fichierGemma(new Request(`http://localhost/api/gemma-navigateur/${dossier}/${fichier}`, { headers: entetes }) as any,
      { params: Promise.resolve({ dossier, fichier }) });

  it('site en ligne : 404', async () => {
    expect((await lire('modeles', 'gemma-4-E2B-it-web.litertlm')).status).toBe(404);
  });

  it('poste : seulement les noms autorisés ; lecture par morceaux', async () => {
    const dossier = await mkdtemp(path.join(tmpdir(), 'modeles-'));
    await writeFile(path.join(dossier, 'gemma-4-E2B-it-web.litertlm'), '0123456789');
    await writeFile(path.join(dossier, 'secret.txt'), 'non');
    vi.stubEnv('SAVOIRIA_LOCAL', '1');
    vi.stubEnv('SAVOIRIA_MODELES', dossier);
    expect((await lire('modeles', 'secret.txt')).status).toBe(404);
    expect((await lire('modeles', '..%2Fsecret.txt')).status).toBe(404);
    expect((await lire('autre', 'gemma-4-E2B-it-web.litertlm')).status).toBe(404);
    expect((await lire('wasm', '..%2F..%2Fpackage.json')).status).toBe(404);
    const tout = await lire('modeles', 'gemma-4-E2B-it-web.litertlm');
    expect(await tout.text()).toBe('0123456789');
    const morceau = await lire('modeles', 'gemma-4-E2B-it-web.litertlm', { range: 'bytes=2-4' });
    expect(morceau.status).toBe(206);
    expect(await morceau.text()).toBe('234');
    const wasm = await lire('wasm', 'litertlm_wasm_internal.js');
    expect(wasm.status).toBe(200);
    expect(wasm.headers.get('Content-Type')).toContain('javascript');
  });
});

// ---- Côté navigateur : E2B par défaut, E4B au choix, réponse au format du site, secours Ollama ----

type FauxMoteur = { createConversation: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
function fauxLiteRt({ echecs = [] as string[], morceaux = ['Une boucle ', 'répète.'], echecGeneration = false } = {}) {
  const creations: any[] = [];
  const conversations: any[] = [];
  vi.doMock('@litert-lm/core', () => ({
    ActivationDataType: { FLOAT32: 0, FLOAT16: 1 },
    loadLiteRtLm: vi.fn(async () => ({})),
    Engine: {
      create: vi.fn(async (o: any) => {
        creations.push(o);
        if (echecs.some((e) => o.model.includes(e))) throw new Error('mémoire insuffisante');
        const m: FauxMoteur = {
          delete: vi.fn(async () => {}),
          createConversation: vi.fn(async (config: any) => {
            const conv = {
              config,
              envoye: null as string | null,
              delete: vi.fn(async () => {}),
              sendMessageStreaming: (texte: string) => {
                conv.envoye = texte;
                return new ReadableStream({
                  start(c) {
                    if (echecGeneration) { c.error(new Error('GPU perdu')); return; }
                    for (const t of morceaux) c.enqueue({ role: 'assistant', content: [{ type: 'text', text: t }] });
                    c.enqueue({ role: 'assistant', finish_reason: 'stop' });
                    c.close();
                  },
                });
              },
            };
            conversations.push(conv);
            return conv;
          }),
        };
        return m;
      }),
    },
  }));
  return { creations, conversations };
}
function navigateurAvecGpu(gpu = true, logiciel = false) {
  vi.stubGlobal('window', {});
  vi.stubGlobal('navigator', { onLine: true, gpu: gpu ? { requestAdapter: async () => ({ info: { isFallbackAdapter: logiciel } }) } : undefined });
}
const preparation = { systeme: 'CONSIGNE', messages: historique as PreparationGemma['messages'], maxTokens: 2048 };
const lireFlux = async (r: Response) => (await r.text()).split('\n').filter((l) => l.startsWith('data: ') && !l.includes('[DONE]'))
  .map((l) => JSON.parse(l.slice(6)).choices[0].delta.content).join('');

/** Réglages gardés dans le navigateur (localStorage), modifiables pendant le test. */
function stockage(valeurs: Record<string, string> = {}) {
  vi.stubGlobal('localStorage', { getItem: (k: string) => valeurs[k] ?? null, setItem: (k: string, v: string) => { valeurs[k] = v; } });
  return valeurs;
}
const PRECIS = { 'savoiria-gemma-modele': 'e4b' };

describe('lib/gemma-navigateur', () => {
  it('E2B par défaut (« Gemma rapide »), en FP32, depuis l’ordinateur ; chargé une seule fois', async () => {
    const { creations } = fauxLiteRt();
    navigateurAvecGpu();
    const gn = await import('@/lib/gemma-navigateur');
    expect(await gn.gemmaNavigateurPret()).toBe(true);
    expect(await gn.gemmaNavigateurPret()).toBe(true);
    await gn.chargerGemmaNavigateur();
    expect(creations).toHaveLength(1);
    expect(creations[0].model).toBe('/api/gemma-navigateur/modeles/gemma-4-E2B-it-web.litertlm');
    expect(creations[0].activationDataType).toBe(0);
    expect(gn.modeleGemmaNavigateur()).toBe('gemma4:e2b');
  });

  it('« Gemma rapide » : E2B ne se charge pas -> indisponible, sans essayer E4B (Ollama répondra)', async () => {
    const { creations } = fauxLiteRt({ echecs: ['E2B'] });
    navigateurAvecGpu();
    const gn = await import('@/lib/gemma-navigateur');
    expect(await gn.gemmaNavigateurPret()).toBe(false);
    expect(creations.map((c) => c.model.split('/').pop())).toEqual(['gemma-4-E2B-it-web.litertlm']);
  });

  it('« Gemma précis » : E4B en FP32', async () => {
    const { creations } = fauxLiteRt();
    navigateurAvecGpu();
    stockage({ ...PRECIS });
    const gn = await import('@/lib/gemma-navigateur');
    expect(await gn.gemmaNavigateurPret()).toBe(true);
    expect(creations.map((c) => c.model.split('/').pop())).toEqual(['gemma-4-E4B-it-web.litertlm']);
    expect(creations[0].activationDataType).toBe(0);
    expect(gn.modeleGemmaNavigateur()).toBe('gemma4:e4b');
  });

  it('changer rapide <-> précis : l’ancien modèle est libéré, le nouveau chargé ; rien si déjà le bon', async () => {
    const { creations } = fauxLiteRt();
    navigateurAvecGpu();
    const reglages = stockage();
    const gn = await import('@/lib/gemma-navigateur');
    expect(await gn.changerModeleGemmaNavigateur()).toBe(false); // rien encore chargé : rien à faire
    expect(creations).toHaveLength(0);
    await gn.chargerGemmaNavigateur();
    const { Engine } = await import('@litert-lm/core');
    const e2b = await (Engine.create as any).mock.results[0].value;
    Object.assign(reglages, PRECIS);
    expect(await gn.changerModeleGemmaNavigateur()).toBe(true);
    expect(e2b.delete).toHaveBeenCalled();
    expect(gn.modeleGemmaNavigateur()).toBe('gemma4:e4b');
    expect(await gn.gemmaNavigateurPret(0)).toBe(true);
    expect(await gn.changerModeleGemmaNavigateur()).toBe(true);
    expect(creations).toHaveLength(2);
  });

  it('changement pendant une réponse : on attend la fin de la réponse avant de libérer le modèle', async () => {
    fauxLiteRt();
    navigateurAvecGpu();
    const reglages = stockage();
    const gn = await import('@/lib/gemma-navigateur');
    await gn.chargerGemmaNavigateur();
    const { Engine } = await import('@litert-lm/core');
    const e2b = await (Engine.create as any).mock.results[0].value;
    const fait = await gn.repondreGemmaNavigateur(preparation);
    Object.assign(reglages, PRECIS);
    const bascule = gn.changerModeleGemmaNavigateur();
    await new Promise((ok) => setTimeout(ok, 10));
    expect(e2b.delete).not.toHaveBeenCalled();
    expect(await lireFlux(fait!.reponse)).toBe('Une boucle répète.');
    expect(await bascule).toBe(true);
    expect(e2b.delete).toHaveBeenCalled();
    expect(gn.modeleGemmaNavigateur()).toBe('gemma4:e4b');
  });

  it('« Gemma précis » : E4B ne se charge pas -> E2B', async () => {
    const { creations } = fauxLiteRt({ echecs: ['E4B'] });
    navigateurAvecGpu();
    stockage({ ...PRECIS });
    const gn = await import('@/lib/gemma-navigateur');
    expect(await gn.gemmaNavigateurPret()).toBe(true);
    expect(creations.map((c) => c.model.split('/').pop())).toEqual(['gemma-4-E4B-it-web.litertlm', 'gemma-4-E2B-it-web.litertlm']);
    expect(gn.modeleGemmaNavigateur()).toBe('gemma4:e2b');
  });

  it('aucun modèle, pas de WebGPU ou carte logicielle : indisponible (Ollama répondra)', async () => {
    fauxLiteRt({ echecs: ['E4B', 'E2B'] });
    navigateurAvecGpu();
    let gn = await import('@/lib/gemma-navigateur');
    expect(await gn.gemmaNavigateurPret()).toBe(false);
    expect(gn.etatGemmaNavigateur()).toBe('indisponible');
    for (const [gpu, logiciel] of [[false, false], [true, true]]) {
      vi.resetModules();
      const { creations } = fauxLiteRt();
      navigateurAvecGpu(gpu, logiciel);
      gn = await import('@/lib/gemma-navigateur');
      expect(await gn.gemmaNavigateurPret()).toBe(false);
      expect(creations).toHaveLength(0);
    }
  });

  it('« Auto » n’attend pas le chargement', async () => {
    fauxLiteRt();
    navigateurAvecGpu();
    const gn = await import('@/lib/gemma-navigateur');
    expect(await gn.gemmaNavigateurPret(0)).toBe(false);
    await gn.chargerGemmaNavigateur();
    expect(await gn.gemmaNavigateurPret(0)).toBe(true);
  });

  it('réponse au même format que /api/tutor ; historique et consigne transmis', async () => {
    const { conversations } = fauxLiteRt();
    navigateurAvecGpu();
    const gn = await import('@/lib/gemma-navigateur');
    await gn.chargerGemmaNavigateur();
    const fait = await gn.repondreGemmaNavigateur(preparation);
    expect(fait?.moteur).toBe('gemma4:e2b (Chrome)');
    expect(await lireFlux(fait!.reponse)).toBe('Une boucle répète.');
    const conv = conversations[0];
    expect(conv.config.preface.messages).toEqual([{ role: 'system', content: 'CONSIGNE' }, ...historique.slice(0, 2)]);
    expect(conv.config.sessionConfig.maxOutputTokens).toBe(2048);
    expect(conv.envoye).toBe("C'est quoi une boucle ?");
    expect(conv.delete).toHaveBeenCalled();
  });

  it('échec avant le premier mot : null, et Gemma de Chrome n’est plus utilisé', async () => {
    fauxLiteRt({ echecGeneration: true });
    navigateurAvecGpu();
    const gn = await import('@/lib/gemma-navigateur');
    await gn.chargerGemmaNavigateur();
    expect(await gn.repondreGemmaNavigateur(preparation)).toBeNull();
    expect(gn.etatGemmaNavigateur()).toBe('indisponible');
  });
});

describe('envoyerTuteur (lib/choix-moteur) sur le poste', () => {
  function client(reponses: Response[]) {
    const corps: any[] = [];
    vi.stubGlobal('localStorage', { getItem: () => 'gemma', setItem: () => {} });
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => { corps.push(JSON.parse(String(init?.body))); return reponses.shift()!; }));
    return corps;
  }
  const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'X-Savoiria-Gemma-Navigateur': '1' } });
  const ollama = () => new Response('data: {"choices":[{"delta":{"content":"Ollama"}}]}\n\ndata: [DONE]\n\n', { headers: { 'X-Savoiria-Moteur': 'gemma4:e2b' } });

  it('Gemma prêt dans Chrome : Chrome répond, le badge l’indique', async () => {
    vi.stubEnv('NEXT_PUBLIC_SAVOIRIA_LOCAL', '1');
    fauxLiteRt();
    navigateurAvecGpu();
    vi.stubGlobal('window', { dispatchEvent: () => true });
    const corps = client([json(preparation)]);
    const cm = await import('@/lib/choix-moteur');
    const r = await cm.envoyerTuteur({ messages: historique });
    expect(corps[0].navigateur).toBe(true);
    expect(await lireFlux(r)).toBe('Une boucle répète.');
    expect(cm.libelleMoteur(cm.lireDernierMoteur())).toBe('Gemma e2b (Chrome)');
  });

  it('Gemma de Chrome échoue : la même question repart vers Ollama', async () => {
    vi.stubEnv('NEXT_PUBLIC_SAVOIRIA_LOCAL', '1');
    fauxLiteRt({ echecGeneration: true });
    navigateurAvecGpu();
    vi.stubGlobal('window', { dispatchEvent: () => true });
    const corps = client([json(preparation), ollama()]);
    const cm = await import('@/lib/choix-moteur');
    const r = await cm.envoyerTuteur({ messages: historique });
    expect(corps).toHaveLength(2);
    expect(corps[1].navigateur).toBeUndefined();
    expect(corps[1].messages).toEqual(historique);
    expect(await lireFlux(r)).toBe('Ollama');
  });

  it('pas de WebGPU : directement Ollama, sans champ navigateur', async () => {
    vi.stubEnv('NEXT_PUBLIC_SAVOIRIA_LOCAL', '1');
    fauxLiteRt();
    navigateurAvecGpu(false);
    vi.stubGlobal('window', { dispatchEvent: () => true });
    const corps = client([ollama()]);
    const cm = await import('@/lib/choix-moteur');
    await cm.envoyerTuteur({ messages: historique });
    expect(corps[0].navigateur).toBeUndefined();
  });

  it('site en ligne : jamais de Gemma dans Chrome', async () => {
    const { creations } = fauxLiteRt();
    navigateurAvecGpu();
    vi.stubGlobal('window', { dispatchEvent: () => true });
    const corps = client([ollama()]);
    const cm = await import('@/lib/choix-moteur');
    await cm.envoyerTuteur({ messages: historique });
    expect(corps[0].navigateur).toBeUndefined();
    expect(creations).toHaveLength(0);
  });
});

describe('Préchargement de Gemma dans Chrome (accueil, pages de Socrate)', () => {
  const attendre = () => new Promise((ok) => setTimeout(ok, 20));
  const mode = (m: string | null) => vi.stubGlobal('localStorage', { getItem: () => m, setItem: () => {} });

  it('poste, mode Auto : le chargement part tout de suite, une seule fois', async () => {
    vi.stubEnv('NEXT_PUBLIC_SAVOIRIA_LOCAL', '1');
    const { creations } = fauxLiteRt();
    navigateurAvecGpu();
    mode(null);
    const cm = await import('@/lib/choix-moteur');
    cm.prechargerGemmaNavigateur();
    cm.prechargerGemmaNavigateur();
    await attendre();
    expect(creations).toHaveLength(1);
    const gn = await import('@/lib/gemma-navigateur');
    expect(gn.etatGemmaNavigateur()).toBe('pret');
  });

  it('Gemini choisi ou site en ligne : rien ne se charge', async () => {
    const { creations } = fauxLiteRt();
    navigateurAvecGpu();
    mode('gemini');
    vi.stubEnv('NEXT_PUBLIC_SAVOIRIA_LOCAL', '1');
    (await import('@/lib/choix-moteur')).prechargerGemmaNavigateur();
    vi.resetModules();
    vi.unstubAllEnvs();
    mode(null);
    (await import('@/lib/choix-moteur')).prechargerGemmaNavigateur();
    await attendre();
    expect(creations).toHaveLength(0);
  });

  it('l’accueil et les pages de Socrate lancent le préchargement', async () => {
    const { readFile } = await import('node:fs/promises');
    expect(await readFile('components/accueil/intro-accueil.tsx', 'utf8')).toContain('prechargerGemmaNavigateur();');
    expect(await readFile('lib/socrate-local.ts', 'utf8')).toContain('prechargerGemmaNavigateur();');
  });
});

describe('Badge et choix du moteur sans couper le Wi-Fi', () => {
  it('le badge dit toujours où tourne Gemma : (Chrome) ou (Ollama)', async () => {
    const { libelleMoteur } = await import('@/lib/choix-moteur');
    expect(libelleMoteur('gemma4:e4b (Chrome)')).toBe('Gemma e4b (Chrome)');
    expect(libelleMoteur('gemma4:e2b (Chrome)')).toBe('Gemma e2b (Chrome)');
    expect(libelleMoteur('gemma4:e2b')).toBe('Gemma e2b (Ollama)');
    expect(libelleMoteur('gemini')).toBe('Gemini');
  });

  it('Auto sans Internet : on attend Gemma de Chrome au lieu de passer à Ollama', async () => {
    vi.stubEnv('NEXT_PUBLIC_SAVOIRIA_LOCAL', '1');
    fauxLiteRt();
    vi.stubGlobal('navigator', { onLine: false, gpu: { requestAdapter: async () => ({ info: { isFallbackAdapter: false } }) } });
    vi.stubGlobal('window', { dispatchEvent: () => true });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
    const corps: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
      corps.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify(preparation), { headers: { 'X-Savoiria-Gemma-Navigateur': '1' } });
    }));
    const cm = await import('@/lib/choix-moteur');
    const r = await cm.envoyerTuteur({ messages: historique });
    expect(corps[0]).toMatchObject({ moteur: 'auto', horsLigne: true, navigateur: true });
    expect(await lireFlux(r)).toBe('Une boucle répète.');
    expect(cm.libelleMoteur(cm.lireDernierMoteur())).toBe('Gemma e2b (Chrome)');
  });

  it('Auto avec Internet : pas d’attente (Gemini répond)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SAVOIRIA_LOCAL', '1');
    fauxLiteRt();
    navigateurAvecGpu();
    vi.stubGlobal('window', { dispatchEvent: () => true });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
    const corps: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
      corps.push(JSON.parse(String(init?.body)));
      return new Response('data: [DONE]\n\n', { headers: { 'X-Savoiria-Moteur': 'gemini' } });
    }));
    await (await import('@/lib/choix-moteur')).envoyerTuteur({ messages: historique });
    expect(corps[0].navigateur).toBeUndefined();
  });

  it('choisir « Gemma précis » dans le sélecteur : gardé dans le navigateur, Chrome passe à E4B', async () => {
    vi.stubEnv('NEXT_PUBLIC_SAVOIRIA_LOCAL', '1');
    fauxLiteRt();
    navigateurAvecGpu();
    vi.stubGlobal('window', { dispatchEvent: () => true });
    const reglages = stockage();
    const cm = await import('@/lib/choix-moteur');
    const gn = await import('@/lib/gemma-navigateur');
    expect(cm.lireModeleGemma()).toBe('e2b');
    await gn.chargerGemmaNavigateur();
    cm.ecrireModeleGemma('e4b');
    expect(reglages['savoiria-gemma-modele']).toBe('e4b');
    await new Promise((ok) => setTimeout(ok, 20));
    expect(gn.modeleGemmaNavigateur()).toBe('gemma4:e4b');
    const { readFile } = await import('node:fs/promises');
    expect(await readFile('components/moteur-ia/choix-moteur.tsx', 'utf8')).toContain("mode !== 'gemini' && <ChoixModeleGemma />");
  });

  it('la raison est gardée : E4B refusé, pas de carte graphique', async () => {
    fauxLiteRt({ echecs: ['E4B'] });
    navigateurAvecGpu();
    stockage({ ...PRECIS });
    let gn = await import('@/lib/gemma-navigateur');
    expect(await gn.chargerGemmaNavigateur()).toBe(true);
    expect(gn.modeleGemmaNavigateur()).toBe('gemma4:e2b');
    expect(gn.raisonGemmaNavigateur()).toContain('gemma4:e4b ne se charge pas : mémoire insuffisante');

    vi.resetModules();
    navigateurAvecGpu(true, true);
    gn = await import('@/lib/gemma-navigateur');
    expect(await gn.chargerGemmaNavigateur()).toBe(false);
    expect(gn.raisonGemmaNavigateur()).toContain('logicielle');
  });

  it('sur le poste, le badge ouvre le choix Auto / Gemini / Gemma local', async () => {
    const { readFile } = await import('node:fs/promises');
    const badge = await readFile('components/moteur-ia/badge-moteur.tsx', 'utf8');
    expect(badge).toContain('<ChoixMoteur />');
    expect(badge).toContain('if (!GEMMA_POSSIBLE) return <span');
  });
});
