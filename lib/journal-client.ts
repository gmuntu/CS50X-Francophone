// Ordinateur SavoirIA : quand Socrate échoue dans le navigateur, la vraie cause est notée au lieu d'être
// avalée. Elle apparaît dans la console de Chrome et dans le journal du site (journalctl -u savoiria-site),
// pour comprendre une panne sans avoir accès au Chromebook. Rien n'est envoyé sur le site en ligne.
import { lireDernierMoteur, lireMode } from '@/lib/choix-moteur';

const ORDINATEUR_LOCAL = process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL === '1';

/** Texte court et lisible d'une erreur (nom, message, début de la pile). */
export function decrireErreur(e: unknown): string {
  const err = e as { name?: string; message?: string; stack?: string } | null;
  const base = err?.message ? `${err.name ?? 'Error'}: ${err.message}` : String(e);
  const pile = (err?.stack ?? '').split('\n').slice(1, 4).map((l) => l.trim()).join(' | ');
  return (pile ? `${base} | ${pile}` : base).slice(0, 1200);
}

/** Note l'échec de Socrate : console de Chrome, et journal du site sur l'ordinateur SavoirIA. */
export async function signalerErreurSocrate(etape: string, e: unknown): Promise<void> {
  if (typeof window === 'undefined') return;
  // Interruption voulue (l'élève coupe la parole, change de page) : pas une panne.
  if ((e as Error)?.name === 'AbortError') return;
  let gemma = '';
  try {
    const g = await import('@/lib/gemma-navigateur');
    gemma = `${g.etatGemmaNavigateur()}${g.modeleGemmaNavigateur() ? ` ${g.modeleGemmaNavigateur()}` : ''}`;
  } catch (err) {
    gemma = `module introuvable (${decrireErreur(err).slice(0, 200)})`;
  }
  const detail = {
    etape: etape.slice(0, 40),
    erreur: decrireErreur(e),
    mode: lireMode(),
    moteur: lireDernierMoteur() ?? '',
    gemma: gemma.slice(0, 300),
    page: location.pathname.slice(0, 120),
    enLigne: navigator.onLine,
  };
  console.error('[SavoirIA] Socrate ne répond pas :', detail, e);
  if (!ORDINATEUR_LOCAL) return;
  try {
    await fetch('/api/journal-client', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(detail),
      keepalive: true,
    });
  } catch {}
}
