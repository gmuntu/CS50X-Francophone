// Animation d'accueil au lancement : seulement sur les appareils d'école (jamais pour un visiteur ni un robot
// du site public), une fois par session, jamais sur les pages publiques de vérification,
// salutation avec le prénom, hors ligne (aucun fichier externe), « Réduire les animations » respecté.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ACCUEIL_DEPART, CLASSE_ACCUEIL, CLE_KIOSQUE, CLE_SESSION, CLE_STATION, SANS_ACCUEIL, SCRIPT_ACCUEIL, scriptAccueil, TEXTE_INDICE, indiceAccueil, salutation,
  suiteAccueil, T, type EvenementAccueil,
} from '@/lib/accueil/accueil';
import { ETOILES_CGG } from '@/lib/accueil/cgg-etoiles';
import { SAVOIRIA } from '@/lib/accueil/savoiria-traces';

/** Exécute le script du <head> dans un faux navigateur : l'accueil est-il demandé ? */
function lancer(chemin: string, o: { dejaVu?: boolean; local?: boolean; recherche?: string; fenetre?: Record<string, string> } = {}) {
  const classes = new Set<string>();
  const liens: string[] = [];
  const memoire: Record<string, string> = { ...(o.fenetre ?? {}) };
  if (o.dejaVu) memoire[CLE_SESSION] = '1';
  const stockage = { getItem: (k: string) => memoire[k] ?? null, setItem: (k: string, v: string) => { memoire[k] = v; } };
  const document = {
    documentElement: { classList: { add: (c: string) => classes.add(c) } },
    createElement: () => ({}) as any,
    head: { appendChild: (l: any) => liens.push(l.href) },
  };
  new Function('sessionStorage', 'location', 'document', scriptAccueil(o.local ?? true))(
    stockage, { pathname: chemin, search: o.recherche ?? '' }, document);
  return { accueil: classes.has(CLASSE_ACCUEIL), liens, memoire };
}

describe('Où l’accueil est montré', () => {
  it('site public : jamais pour un visiteur ni pour un robot (Google voit la page d’accueil)', () => {
    for (const p of ['/', '/formations', '/auth/login', '/hors-ligne'])
      expect(lancer(p, { local: false }).accueil, p).toBe(false);
    expect(lancer('/', { local: false, recherche: '?station=0&kiosque=0' }).accueil).toBe(false);
    // Le site public (construit sans SAVOIRIA_LOCAL) ne demande l'accueil à personne par défaut.
    if (process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL !== '1') expect(SCRIPT_ACCUEIL).toBe(scriptAccueil(false));
  });
  it('ordinateur SavoirIA hors ligne : oui', () => {
    expect(lancer('/', { local: true }).accueil).toBe(true);
  });
  it('station d’école (« ?station=1 ») : oui, et retenu par la fenêtre après la connexion', () => {
    const r = lancer('/', { local: false, recherche: '?station=1' });
    expect(r.accueil).toBe(true);
    expect(r.memoire[CLE_STATION]).toBe('1');
    expect(lancer('/dashboard', { local: false, fenetre: { [CLE_STATION]: '1' } }).accueil).toBe(true);
  });
  it('Chromebook en kiosque (« ?kiosque=1 » ou réglage retenu) : oui', () => {
    expect(lancer('/auth/login', { local: false, recherche: '?kiosque=1' }).accueil).toBe(true);
    expect(lancer('/', { local: false, fenetre: { [CLE_KIOSQUE]: '1' } }).accueil).toBe(true);
  });
  it('les stations s’ouvrent bien avec « ?station=1 »', () => {
    const poste = readFileSync('public/savoiria-poste.sh', 'utf8');
    for (const l of poste.split('\n').filter((x) => /^Exec=|OPTIONS="--app/.test(x) && x.includes('$SITE'))) expect(l, l).toContain('?station=1');
  });
});

describe('Quand l’accueil est montré (appareil d’école)', () => {
  it('au premier lancement de la session, sur les pages du site (et la page hors ligne)', () => {
    for (const p of ['/', '/formations', '/dashboard', '/hors-ligne', '/auth/login'])
      expect(lancer(p).accueil, p).toBe(true);
    expect(lancer('/').liens).toEqual(['/brand/cgg-live-fond.svg']); // fond préchargé
  });
  it('une seule fois par session', () => {
    const r = lancer('/', { dejaVu: true });
    expect([r.accueil, r.liens]).toEqual([false, []]);
  });
  it('jamais sur la vérification publique d’un diplôme ni sur une attestation', () => {
    for (const p of ['/verifier', '/verifier/ABC123', '/attestation/42', '/api/x'])
      expect(lancer(p).accueil, p).toBe(false);
    expect(SANS_ACCUEIL.test('/verifications')).toBe(false);
  });
  it('sessionStorage indisponible : pas d’accueil, pas d’erreur', () => {
    expect(() => new Function('sessionStorage', 'location', 'document', scriptAccueil(true))(undefined, { pathname: '/' }, {})).not.toThrow();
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
  it('ordre : SavoirIA s’allume, se réduit, « Propulsé par la technologie », CGG+ Live, puis retour et salutation', () => {
    const ordre = [T.courant, T.livre, T.reduit, T.texte, T.cgg, T.etoiles, T.crochets, T.eclat, T.finCgg, T.retour, T.eclatFinal];
    expect([...ordre].sort((a, b) => a - b)).toEqual(ordre);
    // les étoiles sont toutes allumées avant que les crochets arrivent
    expect(T.etoiles + 24 * T.pasEtoile).toBeLessThanOrEqual(T.crochets);
    // les pages sont allumées avant que SavoirIA se réduise
    expect(T.livre + 0.15 + 6 * 0.04 + 0.45).toBeLessThanOrEqual(T.reduit);
  });
  it('environ 7 s d’animation ; la phrase reste affichée au moins 2 s', () => {
    expect(T.retour + 0.5).toBeLessThanOrEqual(7);
    expect(T.fin - T.salutation).toBeGreaterThanOrEqual(2);
    expect(T.salutation).toBeGreaterThan(T.finCgg);
  });
  it('un seul parcours du circuit : au retour, seulement un éclat', () => {
    const tsx = readFileSync('components/accueil/intro-accueil.tsx', 'utf8');
    expect(tsx.match(/className=\{s\.piste\}/g)).toHaveLength(2); // pistes + livre, une seule fois chacun
    expect(tsx).toMatch(/className=\{s\.eclatFinal\}/);
    expect(tsx).toMatch(/>Propulsé par la technologie</);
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

describe('Salutation visible et audible', () => {
  const tsx = readFileSync('components/accueil/intro-accueil.tsx', 'utf8');
  const css = readFileSync('components/accueil/intro-accueil.module.css', 'utf8');
  it('la phrase est écrite sous le logo (élèves sans son ou malentendants)', () => {
    expect(tsx).toMatch(/className=\{s\.salutTexte\} aria-live="polite">\{texte\}</);
    expect(css).toMatch(/\.salut \{[^}]*top: calc\(50% - 2\.25rem \+ min\(32vmin, 280px\) \+ 1rem\)/);
  });
  it('voix bloquée par Chrome (« not-allowed », pas encore de clic) : elle part au premier clic ou à la première touche', () => {
    expect(tsx).toMatch(/e\.error === 'not-allowed' \? bloque\(\)/);
    expect(tsx).toMatch(/addEventListener\('pointerup', geste, true\)/);
    expect(tsx).toMatch(/addEventListener\('keydown', geste, true\)/);
    expect(tsx).toMatch(/\{TEXTE_INDICE\}/);
    // « Passer » et Échap ne déclenchent pas la voix
    expect(tsx).toMatch(/e\.key === 'Escape' \|\| e\.repeat\) return;/);
    expect(tsx).toMatch(/closest\?\.\('\[data-passer\]'\)/);
  });
  it('ordinateurs d’école : son autorisé dès le lancement (politique Chromium AutoplayAllowlist)', () => {
    for (const f of ['public/savoiria-local.sh', 'scripts/poste-admin/installer-hors-ligne.sh'])
      expect(readFileSync(f, 'utf8'), f).toMatch(/"AutoplayAllowlist": \["(\$LOCAL_URL|http:\/\/localhost:3000)"/);
    expect(readFileSync('public/savoiria-voix.sh', 'utf8')).toMatch(/"AutoplayAllowlist": \["https:\/\/www\.savoiria\.online"/);
  });
});

describe('Fin de l’accueil : on entre après un geste, la phrase n’est jamais coupée', () => {
  const jouer = (evs: EvenementAccueil[]) => {
    let etat = ACCUEIL_DEPART;
    const traces: { parler: boolean; fermer: boolean; indice: boolean }[] = [];
    for (const ev of evs) {
      const r = suiteAccueil(etat, ev);
      etat = r.etat;
      traces.push({ parler: r.parler, fermer: r.fermer, indice: indiceAccueil(etat) });
    }
    return traces;
  };
  it('voix autorisée : sans geste, l’image reste ; « Touchez l’écran pour commencer » après la phrase', () => {
    const t = jouer(['debutParole', 'finParole', 'minimum']);
    expect(t.some((x) => x.fermer)).toBe(false);
    expect(t.at(-1)!.indice).toBe(true);
    expect(jouer(['debutParole', 'finParole', 'minimum', 'geste']).at(-1)!.fermer).toBe(true);
  });
  it('geste pendant la phrase : pas coupée, on entre à la fin de la phrase', () => {
    const t = jouer(['debutParole', 'minimum', 'geste', 'finParole']);
    expect(t[2].fermer).toBe(false);
    expect(t[3].fermer).toBe(true);
    expect(t.every((x) => !x.parler)).toBe(true);
  });
  it('voix bloquée : le premier geste lance la voix, on entre à la fin de la phrase', () => {
    const t = jouer(['bloquee', 'minimum', 'geste', 'debutParole', 'geste', 'finParole']);
    expect(t[0].indice).toBe(true);
    expect(t[2]).toEqual({ parler: true, fermer: false, indice: false });
    expect(t[4].parler).toBe(false); // un 2e toucher ne relance pas la phrase
    expect(t[5].fermer).toBe(true);
  });
  it('un geste avant la salutation ne compte pas ; la phrase reste au moins jusqu’à la fin minimale', () => {
    expect(jouer(['geste', 'debutParole', 'finParole', 'minimum']).at(-1)!.fermer).toBe(false);
    expect(jouer(['debutParole', 'geste', 'finParole']).at(-1)!.fermer).toBe(false);
  });
  it('plus aucune fermeture automatique ; petit texte affiché', () => {
    const tsx = readFileSync('components/accueil/intro-accueil.tsx', 'utf8');
    expect(tsx).not.toMatch(/T\.finMax|attenteGeste/);
    expect(TEXTE_INDICE).toBe("Touchez l'écran pour commencer");
  });
});
