import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'SavoirIA — CS50x en français',
    short_name: 'SavoirIA',
    description: "Apprendre l'informatique en français avec CS50x, même hors ligne.",
    lang: 'fr',
    start_url: '/dashboard',
    scope: '/',
    // Plein écran seulement sur un ordinateur réglé pour (SAVOIRIA_PLEIN_ECRAN=1 dans son .env, lu au build) :
    // le Chromebook de démonstration. Le site en ligne et les téléphones gardent leur barre d'état.
    display: process.env.SAVOIRIA_PLEIN_ECRAN === '1' ? 'fullscreen' : 'standalone',
    orientation: 'any',
    background_color: '#0f172a',
    theme_color: '#0f172a',
    categories: ['education'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
