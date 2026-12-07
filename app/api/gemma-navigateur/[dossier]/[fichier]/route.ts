export const dynamic = 'force-dynamic';

import { NextRequest } from 'next/server';
import path from 'node:path';
import { servirFichier } from '@/lib/servir-fichier';
import { FICHIERS_MODELES } from '@/lib/gemma-navigateur-config';

// SavoirIA LOCAL : fournit à Chrome, depuis cet ordinateur et sans Internet, le moteur LiteRT-LM (wasm)
// et les modèles Gemma (installés depuis la clé USB) pour que Gemma réponde sur la carte graphique.
const MODELES = path.join(process.env.SAVOIRIA_DOSSIER || '/opt/savoiria', 'modeles');
const WASM = path.join(process.cwd(), 'node_modules/@litert-lm/core/wasm');
const WASM_VALIDE = /^litertlm_wasm_[a-z_]+\.(js|wasm)$/;

export async function GET(req: NextRequest, { params }: { params: Promise<{ dossier: string; fichier: string }> }) {
  if (process.env.SAVOIRIA_LOCAL !== '1') return new Response('Introuvable', { status: 404 });
  const { dossier, fichier } = await params;
  if (dossier === 'modeles' && FICHIERS_MODELES.includes(fichier)) {
    return servirFichier(req, path.join(process.env.SAVOIRIA_MODELES || MODELES, fichier), {
      'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-cache',
    });
  }
  if (dossier === 'wasm' && WASM_VALIDE.test(fichier)) {
    return servirFichier(req, path.join(WASM, fichier), {
      'Content-Type': fichier.endsWith('.wasm') ? 'application/wasm' : 'text/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    });
  }
  return new Response('Introuvable', { status: 404 });
}
