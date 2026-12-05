// Clé du navigateur où est noté le suivi d'une action du responsable (survit au redémarrage du site).
export const CLE_SUIVI = 'savoiria-suivi-action';

/** Temps restant estimé d'après le temps écoulé et le pourcentage fait (à partir de 3 %). */
export function tempsRestant(debut: string, maintenant: number, progression: number | null): string {
  const t0 = new Date(debut).getTime();
  if (progression === null || progression < 3 || progression >= 100 || !Number.isFinite(t0)) return '';
  const reste = ((maintenant - t0) * (100 - progression)) / progression;
  const min = Math.round(reste / 60_000);
  if (min < 1) return 'moins d’une minute';
  if (min < 60) return `environ ${min} minute${min > 1 ? 's' : ''}`;
  const h = Math.floor(min / 60), m = Math.round((min % 60) / 5) * 5;
  return `environ ${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}`;
}
