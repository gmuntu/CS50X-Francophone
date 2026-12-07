'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GEMMA_POSSIBLE, LIBELLES_MODE, abonnerMoteur, libelleMoteur, lireDernierMoteur, lireMode } from '@/lib/choix-moteur';
import ChoixMoteur from '@/components/moteur-ia/choix-moteur';

// Texte du badge (une chaîne : React compare les valeurs, pas d'affichage en boucle).
const lireBadge = () => {
  const moteur = libelleMoteur(lireDernierMoteur());
  return `${LIBELLES_MODE[lireMode()]}${moteur ? ` · ${moteur}` : ''}`;
};

const STYLE = 'text-[10px] text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-full';

/** État de Gemma dans Chrome (module chargé seulement à l'ouverture du sélecteur). */
function EtatGemmaChrome() {
  const [texte, setTexte] = useState('Gemma dans Chrome : …');
  useEffect(() => {
    let fini = false;
    let desabonner = () => {};
    import('@/lib/gemma-navigateur').then((g) => {
      const lire = () => {
        const e = g.etatGemmaNavigateur();
        const r = g.raisonGemmaNavigateur();
        const m = g.modeleGemmaNavigateur()?.replace(/^gemma4?:/, '').toUpperCase();
        const t = e === 'pret' ? `prêt (${m})${r ? `. ${r}` : ''}`
          : e === 'chargement' ? 'en cours de chargement…'
          : e === 'indisponible' ? `indisponible, Ollama répond à sa place${r ? `. ${r}` : ''}`
          : 'pas encore chargé';
        if (!fini) setTexte(`Gemma dans Chrome : ${t}`);
      };
      lire();
      desabonner = abonnerMoteur(lire);
    }).catch(() => {});
    return () => { fini = true; desabonner(); };
  }, []);
  return <p className="text-xs text-muted-foreground border-t border-border/70 pt-2 mt-2">{texte}</p>;
}

/**
 * Petit badge près du tuteur : mode choisi + moteur réellement utilisé au dernier tour
 * (ex. « Auto · Gemma e4b (Chrome) »). Sur l'ordinateur SavoirIA, il est cliquable : il ouvre le choix
 * Auto / Gemini / Gemma local, pour changer de moteur sans couper le Wi-Fi.
 */
export default function BadgeMoteur({ className = '' }: { className?: string }) {
  // Côté serveur, rien (seul le navigateur connaît le réglage) : pas de décalage à l'affichage.
  const texte = useSyncExternalStore(abonnerMoteur, lireBadge, () => null);
  const [place, setPlace] = useState<{ haut: number; gauche: number } | null>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const panneau = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!place) return;
    const dehors = (e: PointerEvent) => {
      const c = e.target as Node;
      if (!panneau.current?.contains(c) && !bouton.current?.contains(c)) setPlace(null);
    };
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPlace(null); bouton.current?.focus(); } };
    const fermer = () => setPlace(null);
    window.addEventListener('pointerdown', dehors, true);
    window.addEventListener('keydown', touche);
    window.addEventListener('resize', fermer);
    window.addEventListener('scroll', fermer, true);
    return () => {
      window.removeEventListener('pointerdown', dehors, true);
      window.removeEventListener('keydown', touche);
      window.removeEventListener('resize', fermer);
      window.removeEventListener('scroll', fermer, true);
    };
  }, [place]);

  if (!texte) return null;
  if (!GEMMA_POSSIBLE) return <span className={`${STYLE} ${className}`} title="Moteur de Socrate">{texte}</span>;

  const ouvrir = () => {
    if (place) return setPlace(null);
    const r = bouton.current!.getBoundingClientRect();
    const largeur = 288;
    setPlace({ haut: r.bottom + 6, gauche: Math.max(8, Math.min(r.left, window.innerWidth - largeur - 8)) });
  };

  return (
    <>
      <button
        ref={bouton}
        type="button"
        onClick={ouvrir}
        aria-expanded={!!place}
        aria-haspopup="dialog"
        title="Choisir le moteur de Socrate"
        className={`${STYLE} hover:text-foreground hover:bg-muted underline decoration-dotted underline-offset-2 ${className}`}
      >
        {texte} ▾
      </button>
      {place && (
        <div
          ref={panneau}
          role="dialog"
          aria-label="Moteur de Socrate"
          style={{ top: place.haut, left: place.gauche }}
          className="fixed z-50 w-72 rounded-xl border border-border bg-card p-3 shadow-lg text-left"
        >
          <ChoixMoteur />
          <EtatGemmaChrome />
        </div>
      )}
    </>
  );
}
