'use client';

import { useEffect, useState } from 'react';
import { useSession, signOut } from 'next-auth/react';
import { clearOfflineData } from '@/lib/offline';
import { estIdDemo } from '@/lib/demo-id';
import {
  DELAI_INACTIVITE_MS, PROLONGATION_MS, appareilPartage, arreterSuivi, commencerSuivi, ecouteEnCours,
  etatInactivite, lireActivite, positionYoutube, retenirKiosque, signalerActivite,
} from '@/lib/session-inactivite';

const EVENEMENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

/**
 * Prolonge la session auprès du serveur. Sur l'ordinateur d'école, le serveur la refuse après 15 minutes
 * sans nouvelles (auth.ts) : une conversation avec Socrate ou une vidéo ne lui parlent pas toujours.
 */
const prolongerSession = () => { fetch('/api/auth/session', { cache: 'no-store' }).catch(() => {}); };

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
    if (!id || !appareilPartage()) return;

    // Moseka (élève fictif de démonstration) : rien à protéger, et une présentation peut durer sans toucher
    // l'écran. Sa session reste ouverte tant que la page est affichée.
    if (estIdDemo(id)) {
      const t = setInterval(prolongerSession, PROLONGATION_MS);
      return () => clearInterval(t);
    }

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

    // Vidéo YouTube intégrée : sa position n'avance que pendant la lecture. Regarder un cours est une activité.
    let positionVideo: number | null = null;
    const surMessage = (e: MessageEvent) => {
      const p = positionYoutube(e.origin, e.data);
      if (p !== null && p !== positionVideo) { positionVideo = p; signalerActivite(); }
    };
    window.addEventListener('message', surMessage);

    let derniereProlongation = Date.now();
    const verifier = () => {
      if (ecouteEnCours()) signalerActivite();
      const a = lireActivite();
      // Un autre élève s'est connecté dans un autre onglet : la vérification de changement d'élève s'en occupe.
      if (!a || a.id !== id) { setReste(null); return; }
      const maintenant = Date.now();
      const etat = etatInactivite(a.t, maintenant);
      if (etat === 'fermer') { fermer(); return; }
      setReste(etat === 'avertir' ? Math.max(0, Math.ceil((a.t + DELAI_INACTIVITE_MS - maintenant) / 1000)) : null);
      // Élève actif depuis la dernière prolongation : on prévient le serveur (au plus toutes les 2 minutes).
      if (a.t > derniereProlongation && maintenant - derniereProlongation >= PROLONGATION_MS) {
        derniereProlongation = maintenant;
        prolongerSession();
      }
    };
    const minuterie = setInterval(verifier, 1000);
    return () => {
      clearInterval(minuterie);
      for (const e of EVENEMENTS) window.removeEventListener(e, surActivite, { capture: true });
      window.removeEventListener('message', surMessage);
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
