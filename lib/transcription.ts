// Transcription écrite d'une conversation en direct : les morceaux reçus sont mis bout à bout.
/** Joint deux morceaux : une espace après une fin de phrase si le morceau suivant n'en a pas (« côté. Pendant »). */
/** Défense terminée par « oui » : la dernière phrase de l'élève (ce « oui ») est marquée commande avant l'envoi
 *  (la défense part à l'instant même : la transcription affichée n'a pas encore eu le temps d'être marquée). */
export function marquerDernierEleve<T extends { who: string; commande?: boolean }>(t: T[]): T[] {
  const i = t.map((l) => l.who).lastIndexOf('eleve');
  return i < 0 ? t : t.map((l, j) => (j === i ? { ...l, commande: true } : l));
}

/** Défense orale : au moins 30 mots de VRAIES réponses de l'élève (les commandes ne comptent pas). Même règle
 *  sur la page (avant de couper la conversation) et sur le serveur (avant d'enregistrer). */
export const MOTS_MIN_DEFENSE = 30;
export function motsEvalues(t: { who: string; text: string; commande?: boolean }[]): number {
  const texte = t.filter((l) => l.who === 'eleve' && !l.commande).map((l) => l.text).join(' ').trim();
  return texte ? texte.split(/\s+/).length : 0;
}

export function joindreTexte(avant: string, suite: string): string {
  if (!avant || !suite) return avant + suite;
  if (/\d[.:]$/.test(avant) && /^\d/.test(suite)) return avant + suite; // nombre coupé : « 3. » + « 5 » = « 3.5 », « 10: » + « 30 »
  if (/[.!?…:;»)]$/.test(avant) && /^[^\s.,!?…:;)»]/.test(suite)) return `${avant} ${suite}`;
  return avant + suite;
}
