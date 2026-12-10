'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';
import { MESSAGE_LIEN_BLOQUE, decisionLien } from '@/lib/kiosque';
import { estKiosque, retenirKiosque } from '@/lib/session-inactivite';

/**
 * Chromebook en kiosque : aucun lien ne fait sortir de SavoirIA (pas de barre d'adresse ni de bouton
 * Retour pour revenir). Les pages de SavoirIA prévues dans une nouvelle fenêtre s'ouvrent dans la même.
 * Ailleurs (téléphone, ordinateur personnel, ordinateur d'école) : rien ne change.
 */
export default function KiosqueLiens() {
  useEffect(() => {
    retenirKiosque(window.location.search);
    if (!estKiosque()) return;
    const surClic = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const lien = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!lien) return;
      const nouvelleFenetre = lien.target === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1;
      const decision = decisionLien(lien.getAttribute('href') || '', window.location.href, nouvelleFenetre, lien.hasAttribute('download'));
      if (decision === 'laisser') return;
      e.preventDefault();
      e.stopPropagation();
      if (decision === 'bloquer') toast.info(MESSAGE_LIEN_BLOQUE);
      else window.location.assign(new URL(lien.href, window.location.href).toString());
    };
    // Phase de capture : avant les gestionnaires des liens eux-mêmes ; le clic du milieu aussi.
    document.addEventListener('click', surClic, true);
    document.addEventListener('auxclick', surClic, true);
    return () => {
      document.removeEventListener('click', surClic, true);
      document.removeEventListener('auxclick', surClic, true);
    };
  }, []);
  return null;
}
