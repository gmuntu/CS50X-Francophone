// Animation d'accueil au lancement : une fois par session, jamais sur les pages publiques de vérification,
// salutation avec le prénom, hors ligne (aucun fichier externe), « Réduire les animations » respecté.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CLASSE_ACCUEIL, CLE_SESSION, SANS_ACCUEIL, SCRIPT_ACCUEIL, salutation, T } from '@/lib/accueil/accueil';
import { ETOILES_CGG } from '@/lib/accueil/cgg-etoiles';
import { SAVOIRIA } from '@/lib/accueil/savoiria-traces';

/** Exécute le script du <head> dans un faux navigateur : l'accueil est-il demandé ? */
function lancer(chemin: string, dejaVu = false) {
  const classes = new Set<string>();
  const liens: string[] = [];
  const fenetre = {
    sessionStorage: { getItem: (k: string) => (dejaVu && k === CLE_SESSION ? '1' : null) },
    location: { pathname: chemin },
    document: {
      documentElement: { classList: { add: (c: string) => classes.add(c) } },
      createElement: () => ({}) as any,
      head: { appendChild: (l: any) => liens.push(l.href) },
    },
  };
  new Function('sessionStorage', 'location', 'document', SCRIPT_ACCUEIL)(fenetre.sessionStorage, fenetre.location, fenetre.document);
  return { accueil: classes.has(CLASSE_ACCUEIL), liens };
}

describe('Quand l’accueil est montré', () => {
  it('au premier lancement de la session, sur les pages du site (et la page hors ligne)', () => {
    for (const p of ['/', '/formations', '/dashboard', '/hors-ligne', '/auth/login'])
      expect(lancer(p).accueil, p).toBe(true);
    expect(lancer('/').liens).toEqual(['/brand/cgg-live-fond.svg']); // fond préchargé
  });
  it('une seule fois par session', () => {
    expect(lancer('/', true)).toEqual({ accueil: false, liens: [] });
  });
  it('jamais sur la vérification publique d’un diplôme ni sur une attestation', () => {
    for (const p of ['/verifier', '/verifier/ABC123', '/attestation/42', '/api/x'])
      expect(lancer(p).accueil, p).toBe(false);
    expect(SANS_ACCUEIL.test('/verifications')).toBe(false);
  });
  it('sessionStorage indisponible : pas d’accueil, pas d’erreur', () => {
    expect(() => new Function('sessionStorage', 'location', 'document', SCRIPT_ACCUEIL)(undefined, { pathname: '/' }, {})).not.toThrow();
  });
});

describe('Salutation', () => {
  it('avec un compte : « Bonjour [prénom], bienvenue sur SavoirIA. »', () => {
    expect(salutation('Gaston Muntu').ecrit).toBe('Bonjour Gaston, bienvenue sur SavoirIA.');
    expect(salutation('  Marie-Ève  ').ecrit).toBe('Bonjour Marie-Ève, bienvenue sur SavoirIA.');
    expect(salutation('Gaston').dit).toBe('Bonjour Gaston, bienvenue sur Savoir I A.');
  });
  it('sans compte (ou nom vide) : « Bienvenue sur SavoirIA. »', () => {
    for (const n of [null, undefined, '', '   ', '<>'])
      expect(salutation(n).ecrit, String(n)).toBe('Bienvenue sur SavoirIA.');
  });
  it('un nom piégé ne passe pas tel quel', () => {
    expect(salutation('<img/src=x>').ecrit).toBe('Bonjour imgsrcx, bienvenue sur SavoirIA.');
  });
});

describe('Dessins et séquence', () => {
  it('CGG+ Live : 25 étoiles autour du guépard, dans le logo, retirées du fond', () => {
    expect(ETOILES_CGG).toHaveLength(25);
    for (const e of ETOILES_CGG) {
      expect(e.x).toBeGreaterThan(0); expect(e.x).toBeLessThan(2288);
      expect(e.y).toBeGreaterThan(0); expect(e.y).toBeLessThan(1150);
      expect(e.c).toMatch(/^#[0-9A-F]{6}$/i);
    }
    const fond = readFileSync('public/brand/cgg-live-fond.svg', 'utf8');
    expect(fond).not.toMatch(/<script|<metadata|href=|<foreignObject/i);
    expect(fond.length).toBeLessThan(500_000);
  });
  it('SavoirIA : pistes en lignes, 9 ronds, livre à part ; le courant passe en moins de 2 s', () => {
    expect(SAVOIRIA.ronds).toHaveLength(9);
    expect(SAVOIRIA.livre.length).toBeGreaterThanOrEqual(5);
    expect(new Set(SAVOIRIA.pistes.map((p) => p.zone))).toEqual(new Set(['gauche', 's', 'droite']));
    // gauche d'abord, puis le « S », puis la droite
    const premier = (z: string) => Math.min(...SAVOIRIA.pistes.filter((p) => p.zone === z).map((p) => p.debut));
    expect(premier('gauche')).toBeLessThan(premier('s'));
    expect(premier('s')).toBeLessThan(premier('droite'));
    for (const p of SAVOIRIA.pistes) expect(p.debut + p.duree).toBeLessThanOrEqual(T.livre - T.courant);
  });
  it('environ 6 s : salutation vers 5,5 s, fin au plus tard à 10 s', () => {
    expect(T.salutation).toBeGreaterThan(5);
    expect(T.fin).toBeLessThanOrEqual(7);
    expect(T.finMax).toBeLessThanOrEqual(10);
  });
});

describe('Règles', () => {
  const css = readFileSync('components/accueil/intro-accueil.module.css', 'utf8');
  const tsx = readFileSync('components/accueil/intro-accueil.tsx', 'utf8');
  it('« Réduire les animations » : aucune animation ; bouton « Passer » et touche Échap', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/);
    expect(tsx).toMatch(/prefers-reduced-motion: reduce/);
    expect(tsx).toMatch(/>Passer</);
    expect(tsx).toMatch(/e\.key === 'Escape'/);
  });
  it('hors ligne : aucun fichier venu d’Internet ; voix du système, installée de préférence', () => {
    expect(css + tsx).not.toMatch(/https?:\/\//);
    expect(tsx).toMatch(/speechSynthesis/);
    expect(tsx).toMatch(/localService/);
    expect(tsx).not.toMatch(/fetch\(/);
    const sw = readFileSync('public/sw.js', 'utf8');
    expect(sw).toMatch(/'\/brand\/cgg-live-fond\.svg'/);
    // le nom du cache n'a pas changé : les leçons déjà téléchargées restent lisibles hors ligne
    expect(sw).toMatch(/STATIC_VERSION = 'v4-logo-s'/);
  });
  it('branchée partout : script dans <head>, composant dans les Providers', () => {
    expect(readFileSync('app/layout.tsx', 'utf8')).toMatch(/__html: SCRIPT_ACCUEIL/);
    expect(readFileSync('components/providers.tsx', 'utf8')).toMatch(/<IntroAccueil \/>/);
    // voile de secours : s'efface tout seul si le site ne démarre pas
    expect(readFileSync('app/globals.css', 'utf8')).toMatch(/html\.accueil::after[\s\S]*accueil-secours 0s linear 12s/);
  });
});
