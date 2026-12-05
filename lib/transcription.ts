// Transcription écrite d'une conversation en direct : les morceaux reçus sont mis bout à bout.
/** Joint deux morceaux : une espace après une fin de phrase si le morceau suivant n'en a pas (« côté. Pendant »). */
export function joindreTexte(avant: string, suite: string): string {
  if (!avant || !suite) return avant + suite;
  if (/\d[.:]$/.test(avant) && /^\d/.test(suite)) return avant + suite; // nombre coupé : « 3. » + « 5 » = « 3.5 », « 10: » + « 30 »
  if (/[.!?…:;»)]$/.test(avant) && /^[^\s.,!?…:;)»]/.test(suite)) return `${avant} ${suite}`;
  return avant + suite;
}
