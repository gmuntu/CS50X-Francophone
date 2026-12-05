// Responsable informatique d'un ordinateur d'école : commandes vocales, rôle ADMIN, PIN (3 essais puis
// 15 minutes de blocage), liste fermée d'actions (sudo savoiria-action <action>), « oui » avant de commencer.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes, scryptSync } from 'node:crypto';

const { base, session, lancements } = vi.hoisted(() => ({
  base: { compteurs: new Map<string, { cle: string; nombre: number; expireLe: Date }>(), role: 'ADMIN' as string | null },
  session: { valeur: null as null | { user: { id: string } } },
  lancements: [] as string[][],
}));
vi.mock('@/auth', () => ({ auth: async () => session.valeur }));
vi.mock('@/lib/securite', () => ({ roleActuel: async () => (session.valeur ? base.role : null) }));
vi.mock('node:child_process', () => ({
  execFile: (cmd: string, args: string[], _o: unknown, rappel: (e: unknown, out?: string) => void) => {
    lancements.push([cmd, ...args]);
    rappel(null, '');
  },
}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    compteur: {
      findUnique: vi.fn(async ({ where }: any) => base.compteurs.get(where.cle) ?? null),
      upsert: vi.fn(async ({ where, create }: any) => {
        const c = base.compteurs.get(where.cle);
        const n = c ? { ...c, nombre: c.nombre + 1 } : { ...create };
        base.compteurs.set(where.cle, n);
        return n;
      }),
      delete: vi.fn(async ({ where }: any) => base.compteurs.delete(where.cle)),
      deleteMany: vi.fn(async ({ where }: any) => { base.compteurs.delete(where.cle); return { count: 1 }; }),
    },
  },
}));

const DOSSIER = mkdtempSync(path.join(tmpdir(), 'savoiria-action-'));
const ADMIN = 'admin-local-1';
const sel = randomBytes(16);
writeFileSync(path.join(DOSSIER, 'pins.json'), JSON.stringify({ [ADMIN]: `scrypt$${sel.toString('base64')}$${scryptSync('482916', sel, 32).toString('base64')}` }));
afterAll(() => rmSync(DOSSIER, { recursive: true, force: true }));

import { reconnaitreCommande } from '@/lib/commandes-vocales';
import { GET, POST } from '@/app/api/responsable/route';

const poster = (corps: unknown) => POST(new Request('http://x/api/responsable', { method: 'POST', body: JSON.stringify(corps) }));

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv('SAVOIRIA_LOCAL', '1');
  vi.stubEnv('SAVOIRIA_ACTION_DIR', DOSSIER);
  base.compteurs.clear();
  base.role = 'ADMIN';
  session.valeur = { user: { id: ADMIN } };
  lancements.length = 0;
});

describe('Responsable : commandes vocales reconnues', () => {
  it('questions sans risque et actions', () => {
    expect(reconnaitreCommande('Quelle version est installée ?')).toEqual({ action: 'responsable_info', info: 'version' });
    expect(reconnaitreCommande('Tout fonctionne-t-il ?')).toEqual({ action: 'responsable_info', info: 'etat' });
    expect(reconnaitreCommande("Est-ce que tout fonctionne ?")).toEqual({ action: 'responsable_info', info: 'etat' });
    expect(reconnaitreCommande("Combien d'élèves aujourd'hui ?")).toEqual({ action: 'responsable_info', info: 'eleves' });
    expect(reconnaitreCommande('Vérifie la clé USB.')).toEqual({ action: 'responsable_action', quoi: 'verifier_cle' });
    expect(reconnaitreCommande('Installe la mise à jour depuis la clé USB')).toEqual({ action: 'responsable_action', quoi: 'installer_cle' });
    expect(reconnaitreCommande('Socrate, synchronise avec le serveur')).toEqual({ action: 'responsable_action', quoi: 'synchroniser' });
    expect(reconnaitreCommande('Reviens à la version précédente.')).toEqual({ action: 'responsable_action', quoi: 'revenir' });
    // Transcriptions imparfaites
    for (const t of ['Installe les mises à jour à partir de la clef USB.', 'Installe la clé USB à partir de la mise à jour', 'Socrate, peux-tu installer la mise à jour de la clé USB ?',
      'Installe la nouvelle version qui est sur la clé U.S.B.', 'Mets à jour SavoirIA avec la clé USB', 'Installer la mise à jour sur la clé USB'])
      expect(reconnaitreCommande(t), t).toEqual({ action: 'responsable_action', quoi: 'installer_cle' });
    for (const t of ['Vérifie la clef USB', 'Peux-tu vérifier la clé SAVOIRIA ?', 'Contrôle la clé USB, s’il te plaît'])
      expect(reconnaitreCommande(t), t).toEqual({ action: 'responsable_action', quoi: 'verifier_cle' });
  });
  it('les questions de cours restent des questions', () => {
    for (const q of ["Comment installer Python depuis une clé USB ?", "J'ai installé la mise à jour depuis la clé USB hier", 'Pourquoi vérifier une clé USB ?', 'Quelle version de Python utilise CS50 ?', 'Comment vérifier une clé dans un dictionnaire ?', 'Pourquoi synchroniser des threads ?'])
      expect(reconnaitreCommande(q), q).toBeNull();
  });
});

describe('Responsable : droits', () => {
  it('jamais sur le site en ligne', async () => {
    vi.stubEnv('SAVOIRIA_LOCAL', '0');
    expect((await GET(new Request('http://x/api/responsable?info=version'))).status).toBe(404);
    expect((await poster({ action: 'synchroniser', pin: '482916' })).status).toBe(404);
    expect(lancements).toEqual([]);
  });
  it('connexion et rôle ADMIN obligatoires (un élève est refusé, même avec le bon PIN)', async () => {
    session.valeur = null;
    expect((await poster({ action: 'synchroniser', pin: '482916' })).status).toBe(401);
    session.valeur = { user: { id: ADMIN } };
    base.role = 'STUDENT';
    const r = await poster({ action: 'synchroniser', pin: '482916' });
    expect(r.status).toBe(403);
    expect((await r.json()).phrase).toMatch(/réservée au responsable informatique/);
    expect((await GET(new Request('http://x/api/responsable?info=suivi'))).status).toBe(403);
    expect(lancements).toEqual([]);
  });
});

describe('Responsable : actions', () => {
  it('liste fermée : seulement les 4 actions, lancées par sudo sans aucun argument libre', async () => {
    for (const action of ['supprimer_eleves', 'changer_mot_de_passe', 'afficher_cle', '__proto__', 'installer-cle; rm -rf /'])
      expect((await poster({ action, pin: '482916' })).status, action).toBe(400);
    expect(lancements).toEqual([]);
    const r = await poster({ action: 'installer_cle', pin: '482916' });
    expect(r.status).toBe(200);
    expect((await r.json()).phrase).toMatch(/installer la mise à jour depuis la clé USB/);
    expect(lancements).toEqual([['sudo', '-n', '/usr/local/lib/savoiria/savoiria-action', 'installer-cle']]);
  });

  it('PIN faux : refusé ; 3 fois faux = bloqué 15 minutes, même avec le bon PIN', async () => {
    let r = await poster({ action: 'revenir', pin: '000000' });
    expect(r.status).toBe(403);
    expect((await r.json()).phrase).toMatch(/Encore 2 essais/);
    await poster({ action: 'revenir', pin: '111111' });
    r = await poster({ action: 'revenir', pin: 'abcd' });
    expect((await r.json()).phrase).toMatch(/bloquées pendant 15 minutes/);
    r = await poster({ action: 'revenir', pin: '482916' });
    expect(r.status).toBe(429);
    expect(lancements).toEqual([]);
    // 15 minutes plus tard : de nouveau possible
    const c = base.compteurs.get(`pin-echec:${ADMIN}`)!;
    c.expireLe = new Date(Date.now() - 1);
    expect((await poster({ action: 'revenir', pin: '482916' })).status).toBe(200);
    expect(base.compteurs.has(`pin-echec:${ADMIN}`)).toBe(false);
  });

  it("le PIN d'un autre responsable ne marche pas", async () => {
    session.valeur = { user: { id: 'autre-admin' } };
    expect((await poster({ action: 'synchroniser', pin: '482916' })).status).toBe(403);
  });

  it("l'avancement est lu dans etat.json", async () => {
    writeFileSync(path.join(DOSSIER, 'etat.json'), JSON.stringify({ action: 'installer-cle', debut: '2026-12-04T10:00:00Z', maj: '', etapes: ['Clé trouvée.'], fini: false, ok: null, message: 'Clé trouvée.' }));
    const r = await GET(new Request('http://x/api/responsable?info=suivi'));
    expect((await r.json()).etat).toMatchObject({ action: 'installer-cle', etapes: ['Clé trouvée.'], fini: false, ok: null });
  });
});

describe('Responsable : PIN tapé, puis « oui » à voix haute', () => {
  it('rien ne se lance sans PIN ni sans « oui »', async () => {
    const appels: { url: string; corps?: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      appels.push({ url, corps: init?.body as string | undefined });
      return new Response(JSON.stringify({ phrase: 'ok', etat: null }));
    }));
    const evenements: Event[] = [];
    let pinTape: string | null = '482916';
    vi.stubGlobal('window', {
      dispatchEvent: (e: any) => { evenements.push(e); if (e.type === 'savoiria:demander-pin') { e.__pris = true; e.detail.repondre(pinTape); } return true; },
    });
    vi.stubGlobal('localStorage', { setItem: () => {}, getItem: () => null });
    vi.stubGlobal('CustomEvent', class { type: string; detail: unknown; constructor(t: string, i: any) { this.type = t; this.detail = i?.detail; } });
    vi.stubGlobal('Event', class { type: string; constructor(t: string) { this.type = t; } });
    const { executerCommande, reconnaitreIci } = await import('@/lib/commandes-navigateur');
    const dits: string[] = [];
    const outils = { dire: (t: string) => dits.push(t), rejouer: () => false };

    // PIN annulé : rien
    pinTape = null;
    await executerCommande({ action: 'responsable_action', quoi: 'installer_cle' }, outils);
    expect(dits.at(-1)).toMatch(/je n'ai rien fait/);
    expect(reconnaitreIci('oui')).toBeNull();

    // PIN tapé : on attend « oui »
    pinTape = '482916';
    await executerCommande({ action: 'responsable_action', quoi: 'installer_cle' }, outils);
    expect(dits).toContain("Pour installer la mise à jour depuis la clé USB, tapez votre code PIN à l'écran.");
    expect(dits.at(-1)).toBe('Je vais installer la mise à jour depuis la clé USB. Dites « oui » pour commencer.');
    expect(appels.some((a) => a.corps)).toBe(false); // rien n'est lancé avant le « oui »
    const oui = reconnaitreIci('Oui');
    expect(oui).toEqual({ action: 'confirmer' });
    await executerCommande(oui!, outils);
    const post = appels.find((a) => a.corps);
    expect(post?.url).toBe('/api/responsable');
    expect(JSON.parse(post!.corps!)).toEqual({ action: 'installer_cle', pin: '482916' });
    expect(evenements.some((e) => e.type === 'savoiria:suivi-action')).toBe(true);
    expect(reconnaitreIci('oui')).toBeNull(); // le PIN ne sert qu'une fois

    // Réponses naturelles : « Oui, commence », « Oui Socrate »… ; « non » annule ; hésitation = rien.
    for (const reponse of ['Oui, commence.', 'Oui Socrate', "D'accord, vas-y", 'Ouais, installe-la']) {
      await executerCommande({ action: 'responsable_action', quoi: 'installer_cle' }, outils);
      expect(reconnaitreIci(reponse), reponse).toEqual({ action: 'confirmer' });
    }
    await executerCommande({ action: 'responsable_action', quoi: 'revenir' }, outils);
    expect(reconnaitreIci('Oui mais pourquoi ?')).toBeNull();
    const non = reconnaitreIci('Non, pas maintenant');
    expect(non).toEqual({ action: 'refuser' });
    const avant = appels.filter((a) => a.corps).length;
    await executerCommande(non!, outils);
    expect(dits.at(-1)).toBe("D'accord, je n'ai rien fait.");
    expect(reconnaitreIci('oui')).toBeNull();
    expect(appels.filter((a) => a.corps).length).toBe(avant);
    // Sans confirmation attendue, les autres commandes restent les mêmes.
    expect(reconnaitreIci('Lance la vidéo')).toEqual({ action: 'lancer_video' });
    expect(reconnaitreIci("C'est bon")).toEqual({ action: 'silence' });
    expect(reconnaitreIci('Non')).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe('Responsable : barre de progression', () => {
  it("le pourcentage est lu dans etat.json (borné de 0 à 100) et le temps restant est estimé", async () => {
    writeFileSync(path.join(DOSSIER, 'etat.json'), JSON.stringify({ action: 'installer-cle', debut: '2026-12-04T10:00:00Z', maj: '', etapes: [], progression: 140, fini: false, ok: null, message: '' }));
    expect((await (await GET(new Request('http://x/api/responsable?info=suivi'))).json()).etat.progression).toBe(100);
    writeFileSync(path.join(DOSSIER, 'etat.json'), JSON.stringify({ action: 'revenir', debut: '2026-12-04T10:00:00Z', maj: '', etapes: [], progression: null, fini: false, ok: null, message: '' }));
    expect((await (await GET(new Request('http://x/api/responsable?info=suivi'))).json()).etat.progression).toBeNull();
    const { tempsRestant } = await import('@/lib/suivi-action');
    const debut = '2026-12-04T10:00:00Z', t0 = new Date(debut).getTime();
    expect(tempsRestant(debut, t0 + 10 * 60_000, 25)).toBe('environ 30 minutes');
    expect(tempsRestant(debut, t0 + 40 * 60_000, 20)).toBe('environ 2 h 40');
    expect(tempsRestant(debut, t0 + 60_000, 99)).toBe('moins d’une minute');
    expect(tempsRestant(debut, t0 + 60_000, 1)).toBe(''); // trop tôt pour estimer
    expect(tempsRestant(debut, t0 + 60_000, null)).toBe('');
  });
});
