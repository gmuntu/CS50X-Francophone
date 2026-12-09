'use client';

import { useEffect, useState } from 'react';
import { useSession, signOut } from 'next-auth/react';
import { clearOfflineData } from '@/lib/offline';
import { estIdDemo } from '@/lib/demo-id';
import {
  DELAI_INACTIVITE_MS, appareilPartage, arreterSuivi, commencerSuivi, ecouteEnCours,
  etatInactivite, lireActivite, retenirKiosque, signalerActivite,
} from '@/lib/session-inactivite';

const EVENEMENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

/**
 * Appareil partagé (ordinateur SavoirIA d'école, Chromebook en kiosque) : après 14 minutes sans activité,
 * « Êtes-vous toujours là ? » ; après 15 minutes, déconnexion et effacement des données de l'élève sur l'appareil.
 */
export default function FermetureAuto() {
  const { data: session, status } = useSession();
  const id = status === 'authenticated' ? session?.user?.id : undefined;
  const [reste, setReste] = useState<number | null>(null); // secondes avant la fermeture, pendant l'avertissement

  useEffect(() => { retenirKiosque(window.location.search); }, []);

  useEffect(() => {
    // Moseka (élève fictif de démonstration) : rien à protéger, et une présentation peut durer sans toucher l'écran.
    if (!id || estIdDemo(id) || !appareilPartage()) return;
    let ferme = false;
    const fermer = async () => {
      if (ferme) return;
      ferme = true;
      arreterSuivi();
      await clearOfflineData().catch(() => {});
      signOut({ redirectTo: '/' });
    };
    if (commencerSuivi(id, Date.now())) { fermer(); return; }

    const surActivite = () => signalerActivite();
    for (const e of EVENEMENTS) window.addEventListener(e, surActivite, { passive: true, capture: true });

    const verifier = () => {
      if (ecouteEnCours()) signalerActivite();
      const a = lireActivite();
      // Un autre élève s'est connecté dans un autre onglet : la vérification de changement d'élève s'en occupe.
      if (!a || a.id !== id) { setReste(null); return; }
      const etat = etatInactivite(a.t, Date.now());
      if (etat === 'fermer') fermer();
      else if (etat === 'avertir') setReste(Math.max(0, Math.ceil((a.t + DELAI_INACTIVITE_MS - Date.now()) / 1000)));
      else setReste(null);
    };
    const minuterie = setInterval(verifier, 1000);
    return () => {
      clearInterval(minuterie);
      for (const e of EVENEMENTS) window.removeEventListener(e, surActivite, { capture: true });
      arreterSuivi();
    };
  }, [id]);

  if (reste === null) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="fermeture-titre" aria-describedby="fermeture-texte"
        className="w-full max-w-sm rounded-2xl border border-border bg-background p-6 text-center shadow-xl">
        <h2 id="fermeture-titre" className="text-lg font-bold">Êtes-vous toujours là ?</h2>
        <p id="fermeture-texte" className="mt-2 text-sm text-muted-foreground">
          Sur cet ordinateur partagé, votre session se fermera dans <strong>{reste} s</strong> pour protéger votre compte.
        </p>
        <button
          autoFocus
          onClick={() => { signalerActivite(true); setReste(null); }}
          className="mt-5 w-full rounded-xl bg-primary px-4 py-3 font-bold text-primary-foreground"
        >
          Je suis là
        </button>
      </div>
    </div>
  );
}
