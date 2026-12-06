// Ordinateur d'école : l'empreinte SavoirIA (visage, voix) et la défense orale sont gardées sur
// l'ordinateur (dossier privé), sans stockage en ligne. Avant : « Stockage non configuré » → « L'enregistrement a échoué ».
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { session } = vi.hoisted(() => ({ session: { valeur: null as null | { user: { id: string; role: string } } } }));
vi.mock('@/auth', () => ({ auth: async () => session.valeur }));

import { deleteBlob, estPrive, lireBlobPrive, uploadBlob } from '@/lib/blob';
import { GET } from '@/app/api/media/route';
import { NextRequest } from 'next/server';

const DOSSIER = mkdtempSync(path.join(tmpdir(), 'savoiria-medias-'));
const MEDIAS = path.join(DOSSIER, 'medias');
afterAll(() => rmSync(DOSSIER, { recursive: true, force: true }));
const octets = (t: string) => new TextEncoder().encode(t).buffer as ArrayBuffer;
const media = (u: string) => GET(new NextRequest(`http://x/api/media?u=${encodeURIComponent(u)}`));

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv('SAVOIRIA_LOCAL', '1');
  vi.stubEnv('SAVOIRIA_MEDIAS_DIR', MEDIAS);
  vi.stubEnv('PRIVE_READ_WRITE_TOKEN', '');
  vi.stubEnv('VOIX_READ_WRITE_TOKEN', '');
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', '');
  session.valeur = { user: { id: 'eleve1', role: 'STUDENT' } };
});

describe('Médias sur l’ordinateur d’école', () => {
  it('enregistre en privé (dossier 700, fichier 600) et relit avec le bon type', async () => {
    const url = await uploadBlob('identite/eleve1-face0.jpg', octets('photo'), 'image/jpeg');
    expect(url).toMatch(/^local:\/\/medias\/identite\/eleve1-face0-[0-9a-f]{16}\.jpg$/);
    expect(estPrive(url)).toBe(true);
    const fichier = path.join(MEDIAS, url.replace('local://medias/', ''));
    expect(statSync(fichier).mode & 0o777).toBe(0o600);
    expect(statSync(MEDIAS).mode & 0o777).toBe(0o700);
    const r = await lireBlobPrive(url);
    expect(r?.headers.get('content-type')).toBe('image/jpeg');
    expect(await r!.text()).toBe('photo');
    // Deux envois du même nom : deux fichiers, aucun écrasé
    expect(await uploadBlob('identite/eleve1-face0.jpg', octets('autre'), 'image/jpeg')).not.toBe(url);
    await deleteBlob(url);
    expect(existsSync(fichier)).toBe(false);
  });

  it('noms et adresses piégés refusés', async () => {
    for (const nom of ['../etc/passwd', 'identite/../../x.jpg', '/abs.jpg', 'a//b.jpg', '.cache/x'])
      await expect(uploadBlob(nom, octets('x'), 'image/jpeg'), nom).rejects.toThrow(/invalide/);
    for (const u of ['local://medias/../etc/passwd', 'local://medias/a/../../b', 'local://autre/x.jpg', 'file:///etc/passwd'])
      expect(estPrive(u), u).toBe(false);
    expect(await lireBlobPrive('local://medias/../../etc/passwd')).toBeNull();
  });

  it('/api/media : l’élève lit ses fichiers, pas ceux d’un autre ; l’administration lit tout', async () => {
    const url = await uploadBlob('voix/ia-essentiels/eleve1-defense.webm', octets('voix'), 'audio/webm');
    expect((await media(url)).status).toBe(200);
    session.valeur = { user: { id: 'eleve2', role: 'STUDENT' } };
    expect((await media(url)).status).toBe(403);
    session.valeur = { user: { id: 'admin', role: 'ADMIN' } };
    const r = await media(url);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    session.valeur = null;
    expect((await media(url)).status).toBe(401);
  });

  it('site en ligne (pas SAVOIRIA_LOCAL) sans jeton : toujours « Stockage non configuré », rien sur le disque', async () => {
    vi.stubEnv('SAVOIRIA_LOCAL', '');
    await expect(uploadBlob('identite/eleve1-face0.jpg', octets('x'), 'image/jpeg')).rejects.toThrow(/Stockage non configuré/);
  });
});

describe('Suppression d’un fichier de l’ordinateur d’école', () => {
  beforeEach(() => { vi.stubEnv('SAVOIRIA_LOCAL', '1'); vi.stubEnv('SAVOIRIA_MEDIAS_DIR', MEDIAS); });
  it('true si supprimé ou déjà absent, false si l’adresse est piégée', async () => {
    const url = await uploadBlob('identite/eleve9-face0.jpg', octets('x'), 'image/jpeg');
    expect(await deleteBlob(url)).toBe(true);
    expect(await deleteBlob(url)).toBe(true); // déjà absent
    expect(await deleteBlob('local://medias/../../etc/passwd')).toBe(false);
  });
});
