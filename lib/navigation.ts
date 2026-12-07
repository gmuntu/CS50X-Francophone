// Changer de page sans recharger tout le site (navigation interne de Next.js). Sur l'ordinateur SavoirIA,
// un rechargement complet viderait la mémoire de Gemma dans Chrome (lib/gemma-navigateur.ts).
// Le routeur est enregistré par components/navigation-douce.tsx ; sans lui, rechargement classique.

let pousser: ((adresse: string) => void) | null = null;

export function enregistrerNavigation(f: (adresse: string) => void): () => void {
  pousser = f;
  return () => { if (pousser === f) pousser = null; };
}

export function naviguer(adresse: string) {
  if (pousser && adresse.startsWith('/') && !adresse.startsWith('//')) pousser(adresse);
  else window.location.assign(adresse);
}
