// Identifiant de l'élève de démo (Moseka), sans dépendance : lu aussi par auth.ts à chaque requête.
// La fin de l'identifiant change à chaque remise à zéro (lib/demo.ts).

/** Début de l'identifiant de Moseka. Les vrais comptes ont un identifiant automatique (cuid, commence par « c »). */
export const DEMO_PREFIXE = 'eleve-demo-moseka';

export const estIdDemo = (id: unknown) => typeof id === 'string' && id.startsWith(DEMO_PREFIXE);
