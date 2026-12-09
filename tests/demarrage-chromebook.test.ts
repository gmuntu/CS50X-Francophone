// Chromebook de démonstration : « SavoirIA démarre… » quand le site local ne répond pas encore,
// plein écran seulement sur un ordinateur réglé pour, icône en un clic.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SW = readFileSync('public/sw.js', 'utf8');

/** Charge public/sw.js avec un faux navigateur, et renvoie la réponse donnée pour une navigation. */
async function naviguer(origine: string, { reseau, copie }: { reseau: 'ok' | 'panne'; copie?: string }) {
  const ecouteurs: Record<string, (e: any) => void> = {};
  const reserve = new Map<string, Response>([
    ['/demarrage.html?v=3', new Response('PAGE DEMARRAGE')],
    ['/hors-ligne', new Response('PAGE HORS LIGNE')],
  ]);
  if (copie) reserve.set(`${origine}/dashboard`, new Response(copie));
  const caches = {
    match: async (cle: any) => reserve.get(typeof cle === 'string' ? cle : cle.url)?.clone(),
    open: async () => ({ put: async () => {}, match: async () => undefined, keys: async () => [], addAll: async () => {} }),
    keys: async () => [], delete: async () => true,
  };
  const fetch = vi.fn(async () => { if (reseau === 'panne') throw new TypeError('Failed to fetch'); return new Response('PAGE DU SITE'); });
  const u = new URL(origine);
  const self = { location: { hostname: u.hostname, origin: u.origin }, addEventListener: (t: string, f: any) => { ecouteurs[t] = f; }, clients: { claim: async () => {} }, skipWaiting: () => {} };
  vm.runInNewContext(SW, { self, caches, fetch, URL, Response, Promise, setTimeout, console });
  let reponse: Promise<Response> | undefined;
  ecouteurs.fetch({ request: { method: 'GET', url: `${origine}/dashboard`, mode: 'navigate', destination: 'document' }, respondWith: (p: any) => { reponse = p; }, waitUntil: () => {} });
  return (await reponse!).text();
}

describe('« SavoirIA démarre… » (service worker)', () => {
  it('site local qui ne répond pas encore : la page de démarrage, pas une ancienne copie', async () => {
    expect(await naviguer('http://localhost:3000', { reseau: 'panne', copie: 'ANCIENNE COPIE' })).toBe('PAGE DEMARRAGE');
    expect(await naviguer('http://127.0.0.1:3000', { reseau: 'panne' })).toBe('PAGE DEMARRAGE');
    expect(await naviguer('http://localhost:3000', { reseau: 'ok', copie: 'ANCIENNE COPIE' })).toBe('PAGE DU SITE');
  });

  it('site en ligne (téléphones) : rien ne change, la copie gardée sert hors ligne', async () => {
    expect(await naviguer('https://www.savoiria.online', { reseau: 'panne', copie: 'ANCIENNE COPIE' })).toBe('ANCIENNE COPIE');
    expect(await naviguer('https://www.savoiria.online', { reseau: 'panne' })).toBe('PAGE HORS LIGNE');
  });

  it('la page est gardée à l’installation, sans changer le nom de la réserve (leçons téléchargées intactes)', () => {
    expect(SW).toMatch(/const PRECACHE = \[OFFLINE_URL, DEMARRAGE_URL,/);
    expect(SW).toMatch(/STATIC_VERSION = 'v4-logo-s'/);
    // Page modifiée (icône « Démarrer SavoirIA ») : version augmentée, pour que les navigateurs la reprennent.
    expect(SW).toMatch(/const DEMARRAGE_URL = '\/demarrage\.html\?v=3';/);
  });

  it('la page : rien venu d’Internet, vouvoiement, recharge dès que le site répond', () => {
    const html = readFileSync('public/demarrage.html', 'utf8');
    expect(html).not.toMatch(/(src|href)="https?:\/\//);
    expect(html).toContain('SavoirIA démarre…');
    expect(html).toMatch(/Cliquez sur l'icône <strong>Démarrer SavoirIA<\/strong>/);
    // Au démarrage du Chromebook, Linux ne se lance pas seul : le conseil apparaît vite (10 s, pas 45).
    expect(html).toMatch(/Date\.now\(\) - debut > 10000\)/);
    expect(html).not.toMatch(/45000/);
    expect(html).toMatch(/fetch\('\/manifest\.webmanifest', \{ cache: 'no-store' \}\)[\s\S]*location\.reload\(\)/);
  });
});

describe('Plein écran', () => {
  afterEach(() => { delete process.env.SAVOIRIA_PLEIN_ECRAN; vi.resetModules(); });
  it('seulement sur un ordinateur réglé pour (SAVOIRIA_PLEIN_ECRAN=1)', async () => {
    expect((await import('@/app/manifest')).default().display).toBe('standalone');
    process.env.SAVOIRIA_PLEIN_ECRAN = '1';
    vi.resetModules();
    expect((await import('@/app/manifest')).default().display).toBe('fullscreen');
  });
});

describe('Icône en un clic', () => {
  it('ouvre SavoirIA sur cet ordinateur ; s’installe sans rien d’autre que l’icône et le lanceur', () => {
    const s = readFileSync('scripts/poste-admin/lanceur-chromebook.sh', 'utf8');
    expect(s).toContain('ADRESSE="http://localhost:3000/dashboard"');
    // Le Chrome de ChromeOS (français, puce graphique pour Gemma), jamais le navigateur par défaut de Linux.
    expect(s).toMatch(/exec \/usr\/bin\/garcon-url-handler "\$ADRESSE"/);
    expect(s).not.toMatch(/xdg-open "\$ADRESSE"/);
    expect(s).toMatch(/Exec=\/usr\/local\/bin\/savoiria-lanceur/);
    expect(s).toMatch(/Terminal=false/);
    // Nom distinct de l'application installée « SavoirIA — CS50x en français », qu'elle ouvre.
    expect(s).toMatch(/^Name=Démarrer SavoirIA$/m);
  });
});
