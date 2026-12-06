// Stockage des fichiers sur Vercel Blob par l'API REST (sans dépendance).
//
// Données sensibles (visage, voix) : magasin PRIVÉ (variable PRIVE_READ_WRITE_TOKEN).
// Ces fichiers ne sont jamais lisibles directement : ils passent par /api/media,
// qui vérifie que c'est l'élève lui-même ou l'administration.
// Sans magasin privé configuré, on garde l'ancien magasin public (transition).

// Ordinateur d'école (SAVOIRIA_LOCAL=1, sans magasin en ligne) : les fichiers sensibles restent SUR
// L'ORDINATEUR, dans un dossier privé du compte du site (/var/lib/savoiria/medias, 700 ; fichiers 600).
// Adresse « local://medias/<chemin> », lue seulement par /api/media (élève concerné ou administration).
// Aucun jeton du stockage en ligne n'est jamais installé sur un ordinateur d'école.

const jetonPrive = () => process.env.PRIVE_READ_WRITE_TOKEN;
const jetonPublic = () => process.env.VOIX_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
const LOCAL_URL = /^local:\/\/medias\/([A-Za-z0-9_-][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*)$/;
export const estLocal = (url: string) => LOCAL_URL.test(url) && !url.includes('..');
export const estPrive = (url: string) => /^https:\/\/[a-z0-9-]+\.private\.blob\.vercel-storage\.com\//i.test(url) || estLocal(url);
const stockageLocal = () => process.env.SAVOIRIA_LOCAL === '1' && !jetonPrive() && !jetonPublic();
const dossierMedias = () => process.env.SAVOIRIA_MEDIAS_DIR || '/var/lib/savoiria/medias';
const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webm: 'audio/webm', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', wav: 'audio/wav' };

/** Chemin du fichier sur l'ordinateur pour une adresse local://medias/…, ou null si l'adresse n'est pas valide. */
function cheminLocal(url: string): string | null {
  const m = LOCAL_URL.exec(url);
  if (!m || url.includes('..')) return null;
  return `${dossierMedias()}/${m[1]}`;
}

async function enregistrerLocal(pathname: string, body: ArrayBuffer): Promise<string> {
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/.test(pathname) || pathname.includes('..')) throw new Error('Nom de fichier invalide.');
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { randomBytes } = await import('node:crypto');
  // Suffixe au hasard (comme le stockage en ligne) : un fichier n'en écrase jamais un autre.
  const point = pathname.lastIndexOf('.');
  const nom = point > pathname.lastIndexOf('/') ? `${pathname.slice(0, point)}-${randomBytes(8).toString('hex')}${pathname.slice(point)}` : `${pathname}-${randomBytes(8).toString('hex')}`;
  const url = `local://medias/${nom}`;
  const chemin = cheminLocal(url)!;
  await mkdir(dossierMedias(), { recursive: true, mode: 0o700 });
  await mkdir(chemin.slice(0, chemin.lastIndexOf('/')), { recursive: true, mode: 0o700 });
  await writeFile(chemin, Buffer.from(body), { mode: 0o600, flag: 'wx' });
  return url;
}

export async function uploadBlob(pathname: string, body: ArrayBuffer, contentType: string): Promise<string> {
  if (stockageLocal()) return enregistrerLocal(pathname, body);
  const prive = !!jetonPrive();
  const token = jetonPrive() || jetonPublic();
  if (!token) throw new Error('Stockage non configuré.');
  const res = await fetch(`https://blob.vercel-storage.com/?pathname=${encodeURIComponent(pathname)}`, {
    method: 'PUT',
    headers: {
      authorization: `Bearer ${token}`,
      'x-api-version': '11',
      'x-vercel-blob-access': prive ? 'private' : 'public',
      'x-add-random-suffix': '1',
      'x-content-type': contentType,
    },
    body,
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d?.url) {
    console.error('[blob] envoi refusé', res.status, d?.error?.message);
    throw new Error(`Le fichier n'a pas pu être enregistré (${res.status} ${d?.error?.code ?? ''} ${d?.error?.message ?? ''}).`);
  }
  return d.url as string;
}

/** Lit un fichier privé (côté serveur uniquement). */
export async function lireBlobPrive(url: string): Promise<Response | null> {
  if (estLocal(url)) {
    const chemin = cheminLocal(url);
    if (!chemin) return null;
    const { readFile } = await import('node:fs/promises');
    const donnees = await readFile(chemin).catch(() => null);
    if (!donnees) return null;
    const ext = chemin.split('.').pop()?.toLowerCase() ?? '';
    return new Response(new Uint8Array(donnees), { headers: { 'content-type': TYPES[ext] ?? 'application/octet-stream' } });
  }
  const token = jetonPrive();
  if (!token || !estPrive(url)) return null;
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  return r.ok ? r : null;
}

// Suppression d'un fichier (Vercel Blob privé ou public, ou fichier de l'ordinateur d'école).
// Renvoie true si le fichier n'existe plus (supprimé, ou déjà absent), false si la suppression a échoué.
export async function deleteBlob(url: string): Promise<boolean> {
  if (!url) return true;
  if (estLocal(url)) {
    const chemin = cheminLocal(url);
    if (!chemin) return false;
    return import('node:fs/promises').then((fs) => fs.unlink(chemin)).then(() => true, (e: any) => e?.code === 'ENOENT');
  }
  const token = estPrive(url) ? jetonPrive() : jetonPublic();
  if (!token) return false;
  const r = await fetch('https://blob.vercel-storage.com/delete', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'x-api-version': '11', 'content-type': 'application/json' },
    body: JSON.stringify({ urls: [url] }),
  }).catch(() => null);
  return !!r?.ok;
}

/** Adresse à mettre dans <img>/<audio> : les fichiers privés passent par /api/media. */
export const lienMedia = (url?: string | null) =>
  !url ? '' : estPrive(url) ? `/api/media?u=${encodeURIComponent(url)}` : url;
