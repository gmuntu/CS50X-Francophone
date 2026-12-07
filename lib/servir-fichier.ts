import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';

/**
 * Sert un fichier du disque en acceptant les requêtes « Range » (lecture par morceaux : vidéos, modèles Gemma).
 * 404 si le fichier n'existe pas. Le chemin doit déjà être vérifié par l'appelant (liste de noms autorisés).
 */
export async function servirFichier(req: Request, chemin: string, entetesBase: Record<string, string>): Promise<Response> {
  let taille: number;
  try {
    taille = (await stat(chemin)).size;
  } catch {
    return new Response('Introuvable', { status: 404 });
  }
  const entetes = { ...entetesBase, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' };

  const plage = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
  if (plage && (plage[1] || plage[2])) {
    // « bytes=-500 » : les 500 derniers octets
    const debut = plage[1] ? Number(plage[1]) : Math.max(0, taille - Number(plage[2]));
    const fin = plage[1] && plage[2] ? Math.min(Number(plage[2]), taille - 1) : taille - 1;
    if (debut >= taille || debut > fin) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${taille}` } });
    }
    const flux = Readable.toWeb(createReadStream(chemin, { start: debut, end: fin })) as ReadableStream;
    return new Response(flux, {
      status: 206,
      headers: { ...entetes, 'Content-Range': `bytes ${debut}-${fin}/${taille}`, 'Content-Length': String(fin - debut + 1) },
    });
  }

  const flux = Readable.toWeb(createReadStream(chemin)) as ReadableStream;
  return new Response(flux, { headers: { ...entetes, 'Content-Length': String(taille) } });
}
