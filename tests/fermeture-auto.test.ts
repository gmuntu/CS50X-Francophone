// Fermeture automatique de session sur un appareil partagé (ordinateur SavoirIA d'école, Chromebook en kiosque).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const MIN = 60 * 1000;
const faux = (m: Map<string, string>) => ({
  getItem: (k: string) => m.get(k) ?? null,
  setItem: (k: string, v: string) => { m.set(k, String(v)); },
  removeItem: (k: string) => { m.delete(k); },
});
const memoire = new Map<string, string>(); // localStorage : l'appareil
const fenetre = new Map<string, string>(); // sessionStorage : l'onglet
vi.stubGlobal('localStorage', faux(memoire));
vi.stubGlobal('sessionStorage', faux(fenetre));

async function charger(local = false) {
  vi.resetModules();
  if (local) process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL = '1'; else delete process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL;
  return import('@/lib/session-inactivite');
}

beforeEach(() => { memoire.clear(); fenetre.clear(); vi.useRealTimers(); });

describe('délais', () => {
  it('actif avant 14 min, avertissement de 14 à 15 min, fermeture à 15 min', async () => {
    const { etatInactivite } = await charger();
    expect(etatInactivite(0, 13 * MIN)).toBe('actif');
    expect(etatInactivite(0, 14 * MIN)).toBe('avertir');
    expect(etatInactivite(0, 15 * MIN - 1)).toBe('avertir');
    expect(etatInactivite(0, 15 * MIN)).toBe('fermer');
  });
});

describe('quels appareils', () => {
  it('ordinateur SavoirIA d’école : toujours', async () => {
    expect((await charger(true)).appareilPartage()).toBe(true);
  });
  it('téléphone ou ordinateur personnel : jamais, sauf Chromebook réglé en kiosque (?kiosque=1, retenu par la fenêtre)', async () => {
    const m = await charger();
    expect(m.appareilPartage()).toBe(false);
    m.retenirKiosque('?foo=1');
    expect(m.appareilPartage()).toBe(false);
    m.retenirKiosque('?kiosque=1');
    expect(m.appareilPartage()).toBe(true);
    m.retenirKiosque(''); // la page de connexion perd l'adresse : le réglage reste
    expect(m.appareilPartage()).toBe(true);
    // Aucun moyen de désactiver la protection depuis une adresse (un élève ne peut pas la contourner).
    m.retenirKiosque('?kiosque=0');
    expect(m.appareilPartage()).toBe(true);
  });
  it('lien piégé « ?kiosque=1 » : ne dure que le temps de l’onglet ; l’ancien réglage de l’appareil est effacé', async () => {
    const m = await charger();
    memoire.set('savoiria-kiosque', '1'); // reçu avec la version précédente
    m.retenirKiosque('');
    expect(memoire.has('savoiria-kiosque')).toBe(false);
    expect(m.appareilPartage()).toBe(false);
    m.retenirKiosque('?kiosque=1');
    expect(m.appareilPartage()).toBe(true);
    expect(memoire.has('savoiria-kiosque')).toBe(false); // rien de retenu par l'appareil
    fenetre.clear(); // onglet fermé
    expect(m.appareilPartage()).toBe(false);
  });
});

describe('suivi d’un élève', () => {
  it('un élève qui vient de se connecter repart de zéro, même après la vieille date du précédent', async () => {
    const m = await charger(true);
    memoire.set('savoiria-derniere-activite', JSON.stringify({ id: 'amani', t: 0 }));
    expect(m.commencerSuivi('kabeya', 60 * MIN)).toBe(false);
    expect(m.lireActivite()?.id).toBe('kabeya');
  });
  it('même élève, appareil rallumé après plus de 15 min sans activité : session fermée tout de suite', async () => {
    const m = await charger(true);
    memoire.set('savoiria-derniere-activite', JSON.stringify({ id: 'amani', t: 0 }));
    expect(m.commencerSuivi('amani', 16 * MIN)).toBe(true);
  });
  it('même élève, revenu avant 15 min : la session continue', async () => {
    const m = await charger(true);
    memoire.set('savoiria-derniere-activite', JSON.stringify({ id: 'amani', t: 0 }));
    expect(m.commencerSuivi('amani', 10 * MIN)).toBe(false);
  });
  it('l’activité est notée pour l’élève suivi seulement, et plus après l’arrêt du suivi', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const m = await charger(true);
    m.signalerActivite(true);
    expect(m.lireActivite()).toBeNull(); // personne n'est connecté
    m.commencerSuivi('amani', Date.now());
    vi.setSystemTime(1_000_000 + 10 * MIN);
    m.signalerActivite();
    expect(m.lireActivite()).toEqual({ id: 'amani', t: 1_000_000 + 10 * MIN });
    m.arreterSuivi();
    vi.setSystemTime(1_000_000 + 20 * MIN);
    m.signalerActivite(true);
    expect(m.lireActivite()?.t).toBe(1_000_000 + 10 * MIN);
  });
});

describe('vidéos YouTube', () => {
  it('la position envoyée par le lecteur YouTube est lue ; les autres sites sont ignorés', async () => {
    const { positionYoutube } = await charger();
    const msg = JSON.stringify({ event: 'infoDelivery', info: { currentTime: 42.5 } });
    expect(positionYoutube('https://www.youtube.com', msg)).toBe(42.5);
    expect(positionYoutube('https://www.youtube-nocookie.com', { info: { currentTime: 3 } })).toBe(3);
    expect(positionYoutube('https://youtube.com.pirate.example', msg)).toBeNull();
    expect(positionYoutube('https://pirate-youtube.com', msg)).toBeNull();
    expect(positionYoutube('https://www.youtube.com', 'pas du json')).toBeNull();
    expect(positionYoutube('https://www.youtube.com', JSON.stringify({ info: { playerState: 1 } }))).toBeNull();
  });
});

describe('côté serveur', () => {
  it('ordinateur d’école : session refusée par le serveur après 20 min sans nouvelles ; ailleurs 30 jours', () => {
    expect(readFileSync('auth.ts', 'utf8')).toMatch(/maxAge: process\.env\.SAVOIRIA_LOCAL === '1' \? 20 \* 60 : 30 \* 24 \* 60 \* 60/);
  });
  it('la page prolonge la session pendant l’activité (et toujours pour Moseka), au plus toutes les 2 minutes', async () => {
    expect((await charger()).PROLONGATION_MS).toBe(2 * 60 * 1000);
    const c = readFileSync('components/fermeture-auto.tsx', 'utf8');
    expect(c).toMatch(/fetch\('\/api\/auth\/session', \{ cache: 'no-store' \}\)/);
    expect(c).toMatch(/if \(estIdDemo\(id\)\) \{\s*const t = setInterval\(prolongerSession, PROLONGATION_MS\)/);
    expect(c).toMatch(/a\.t > derniereProlongation && maintenant - derniereProlongation >= PROLONGATION_MS/);
    // Lecteur vidéo léger : il envoie sa position, comme le lecteur bilingue.
    expect(readFileSync('components/pwa/lite-video.tsx', 'utf8')).toMatch(/enablejsapi=1[\s\S]*event: 'listening'/);
  });
});

describe('branchements', () => {
  it('fenêtre « Êtes-vous toujours là ? » (vouvoiement), puis déconnexion avec effacement des données', () => {
    const c = readFileSync('components/fermeture-auto.tsx', 'utf8');
    expect(c).toContain('Êtes-vous toujours là ?');
    expect(c).toContain('Je suis là');
    expect(c).toMatch(/await clearOfflineData\(\)[\s\S]*signOut\(\{ redirectTo: '\/' \}\)/);
    expect(c).toMatch(/if \(!id \|\| !appareilPartage\(\)\) return;/);
    expect(readFileSync('components/providers.tsx', 'utf8')).toMatch(/<FermetureAuto \/>/);
  });
  it('parler avec Socrate compte comme une activité (Gemini Live et Socrate sur l’ordinateur)', () => {
    expect(readFileSync('hooks/useGeminiLive.ts', 'utf8')).toMatch(/status !== 'speaking'\) return;\s*signalerActivite\(\);/);
    expect(readFileSync('components/voice-tutor/voice-tutor.tsx', 'utf8')).toMatch(/surEtat: \(e\) => \{ setEtat\(e\); signalerActivite\(\); \}/);
  });
});
