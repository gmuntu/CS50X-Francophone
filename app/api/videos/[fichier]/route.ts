export const dynamic = 'force-dynamic';

import { NextRequest } from 'next/server';
import path from 'node:path';
import { servirFichier } from '@/lib/servir-fichier';

// SavoirIA LOCAL : sert les vidéos des cours copiées sur l'ordinateur (savoiria-videos.sh),
// pour les regarder sans Internet. Accepte les requêtes « Range » : on peut avancer dans la vidéo.
const DOSSIER = path.join(process.env.SAVOIRIA_DOSSIER || '/opt/savoiria', 'videos');
// <identifiant YouTube>.mp4 ou <identifiant YouTube>.<fr|en>.vtt (sous-titres) : rien d'autre.
const NOM_VALIDE = /^[A-Za-z0-9_-]{11}(\.mp4|\.(fr|en)\.vtt)$/;

export async function GET(req: NextRequest, { params }: { params: Promise<{ fichier: string }> }) {
  if (process.env.SAVOIRIA_LOCAL !== '1') return new Response('Introuvable', { status: 404 });
  const { fichier } = await params;
  if (!NOM_VALIDE.test(fichier)) return new Response('Introuvable', { status: 404 });
  return servirFichier(req, path.join(DOSSIER, fichier), {
    'Content-Type': fichier.endsWith('.mp4') ? 'video/mp4' : 'text/vtt; charset=utf-8',
    'Cache-Control': 'public, max-age=86400',
  });
}
