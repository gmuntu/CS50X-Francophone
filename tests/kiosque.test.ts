// Chromebook en kiosque : aucun lien ne fait sortir de SavoirIA ; pas de proposition d'installation.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { decisionLien, MESSAGE_LIEN_BLOQUE } from '@/lib/kiosque';

const SITE = 'https://www.savoiria.online/courses/cs50x/semaine/2';

describe('liens en kiosque', () => {
  it('page de SavoirIA dans la même fenêtre : rien ne change', () => {
    expect(decisionLien('/dashboard', SITE, false)).toBe('laisser');
    expect(decisionLien('https://www.savoiria.online/mon-carnet', SITE, false)).toBe('laisser');
    expect(decisionLien('#exercice', SITE, false)).toBe('laisser');
  });
  it('page de SavoirIA prévue dans une nouvelle fenêtre (Conditions, attestation) : même fenêtre', () => {
    expect(decisionLien('/conditions', SITE, true)).toBe('meme-fenetre');
    expect(decisionLien('/attestation/abc', SITE, true)).toBe('meme-fenetre');
  });
  it('autre site, WhatsApp, e-mail, téléphone : bloqué', () => {
    expect(decisionLien('https://cs50.harvard.edu/x/', SITE, true)).toBe('bloquer');
    expect(decisionLien('https://wa.me/243000000000', SITE, true)).toBe('bloquer');
    expect(decisionLien('https://exemple.org', SITE, false)).toBe('bloquer'); // lien dans une réponse de Socrate
    expect(decisionLien('//pirate.example/x', SITE, false)).toBe('bloquer');
    expect(decisionLien('https://savoiria.online.pirate.example', SITE, false)).toBe('bloquer');
    expect(decisionLien('mailto:aide@exemple.org', SITE, false)).toBe('bloquer');
    expect(decisionLien('tel:+243000000000', SITE, false)).toBe('bloquer');
  });
  it('téléchargement : laissé s’il reste sur SavoirIA ; vers un autre site (ouvert au lieu d’être téléchargé), bloqué', () => {
    expect(decisionLien('blob:https://www.savoiria.online/1234-abcd', SITE, false, true)).toBe('laisser');
    expect(decisionLien('/hors-ligne-audio/semaine-2.mp3', SITE, false, true)).toBe('laisser');
    expect(decisionLien('/hors-ligne-audio/semaine-2.mp3', SITE, true, true)).toBe('laisser');
    expect(decisionLien('https://stockage.exemple.org/socrate.mp3', SITE, false, true)).toBe('bloquer');
    const c = readFileSync('components/kiosque-liens.tsx', 'utf8');
    expect(c).toMatch(/lien\.hasAttribute\('download'\)/);
  });
  it('message clair, avec vouvoiement', () => {
    expect(MESSAGE_LIEN_BLOQUE).toContain('Ce lien mène hors de SavoirIA');
  });
});

describe('branchements', () => {
  it('actif seulement en kiosque, sur tous les liens de l’application', () => {
    const c = readFileSync('components/kiosque-liens.tsx', 'utf8');
    expect(c).toMatch(/if \(!estKiosque\(\)\) return;/);
    expect(c).toMatch(/document\.addEventListener\('click', surClic, true\)/);
    expect(c).toMatch(/document\.addEventListener\('auxclick', surClic, true\)/);
    expect(readFileSync('components/providers.tsx', 'utf8')).toMatch(/<KiosqueLiens \/>/);
  });
  it('pas de proposition « Installer SavoirIA » en kiosque', () => {
    expect(readFileSync('components/pwa/pwa-register.tsx', 'utf8')).toMatch(/e\.preventDefault\(\);[\s\S]{0,200}if \(estKiosque\(\)\) return;/);
  });
});

describe('connexion en kiosque', () => {
  it('démarrage sans élève connecté : l’indication kiosque arrive jusqu’à la page de connexion', () => {
    const d = readFileSync('app/dashboard/page.tsx', 'utf8');
    expect(d).toMatch(/redirect\(kiosque === '1' \? '\/auth\/login\?kiosque=1' : '\/auth\/login'\)/);
  });
  it('seulement identifiant et mot de passe : pas de bouton Google ni GitHub (connexion et inscription)', () => {
    for (const f of ['app/auth/login/page.tsx', 'app/auth/signup/page.tsx']) {
      const c = readFileSync(f, 'utf8');
      expect(c).toMatch(/retenirKiosque\(window\.location\.search\);\s*if \(estKiosque\(\)\) return;\s*fetch\('\/api\/auth\/providers-status'\)/);
      // Les boutons ne s'affichent que si le serveur a répondu qu'ils sont disponibles.
      expect(c).toMatch(/providersStatus\.hasGoogleOAuth && \(/);
    }
  });
});

describe('estKiosque', () => {
  it('seulement sur un appareil réglé par ?kiosque=1 (l’ordinateur d’école n’est pas un kiosque)', async () => {
    const faux = () => {
      const memoire = new Map<string, string>();
      return {
        getItem: (k: string) => memoire.get(k) ?? null,
        setItem: (k: string, v: string) => { memoire.set(k, v); },
        removeItem: (k: string) => { memoire.delete(k); },
      };
    };
    vi.stubGlobal('localStorage', faux());
    vi.stubGlobal('sessionStorage', faux());
    vi.resetModules();
    process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL = '1';
    const m = await import('@/lib/session-inactivite');
    expect(m.estKiosque()).toBe(false);
    expect(m.appareilPartage()).toBe(true);
    m.retenirKiosque('?kiosque=1');
    expect(m.estKiosque()).toBe(true);
    delete process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL;
    vi.unstubAllGlobals();
  });
});
