'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Fenêtre du code PIN du responsable informatique (ordinateur d'école). Le PIN se TAPE au clavier,
 * il n'est jamais dit à voix haute ni affiché. Ouverte par l'évènement « savoiria:demander-pin »
 * (lib/commandes-navigateur.ts) ; le PIN n'est gardé qu'en mémoire, jusqu'au « oui ».
 */
export default function DemandePin() {
  const [demande, setDemande] = useState<{ titre: string; repondre: (pin: string | null) => void } | null>(null);
  const [pin, setPin] = useState('');
  const champ = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const ouvrir = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (typeof d?.repondre !== 'function') return;
      (e as any).__pris = true;
      setPin('');
      setDemande({ titre: String(d.titre ?? 'Code PIN'), repondre: d.repondre });
    };
    window.addEventListener('savoiria:demander-pin', ouvrir);
    return () => window.removeEventListener('savoiria:demander-pin', ouvrir);
  }, []);
  useEffect(() => { if (demande) setTimeout(() => champ.current?.focus(), 50); }, [demande]);

  if (!demande) return null;
  const fermer = (valeur: string | null) => { demande.repondre(valeur); setDemande(null); setPin(''); };
  const valide = /^\d{4,8}$/.test(pin);
  return (
    <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="titre-pin">
      <form
        className="w-full max-w-sm rounded-2xl bg-card border border-border p-5 space-y-4 shadow-xl"
        onSubmit={(e) => { e.preventDefault(); if (valide) fermer(pin); }}
      >
        <h2 id="titre-pin" className="text-base font-bold">🔐 {demande.titre}</h2>
        <p className="text-xs text-muted-foreground">Réservé au responsable informatique. Tape ton code PIN (4 à 8 chiffres) : il ne s&apos;affiche pas.</p>
        <input
          ref={champ}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
          className="w-full rounded-xl border border-border bg-background px-3 py-2 text-lg tracking-[0.5em]"
          aria-label="Code PIN"
        />
        <div className="flex gap-2 justify-end">
          <button type="button" onClick={() => fermer(null)} className="px-4 py-2 rounded-xl text-sm border border-border">Annuler</button>
          <button type="submit" disabled={!valide} className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-primary disabled:opacity-50">Valider</button>
        </div>
      </form>
    </div>
  );
}
