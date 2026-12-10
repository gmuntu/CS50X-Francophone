'use client';

import { SessionProvider } from 'next-auth/react';
import { Toaster } from 'sonner';
import PwaRegister from '@/components/pwa/pwa-register';
import IntroAccueil from '@/components/accueil/intro-accueil';
import DemandePin from '@/components/responsable/demande-pin';
import SuiviAction from '@/components/responsable/suivi-action';
import NavigationDouce from '@/components/navigation-douce';
import FermetureAuto from '@/components/fermeture-auto';
import KiosqueLiens from '@/components/kiosque-liens';

// Ordinateur d'école : fenêtre du PIN et suivi des actions du responsable informatique.
const ORDINATEUR_LOCAL = process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL === '1';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      {children}
      <IntroAccueil />
      <PwaRegister />
      <NavigationDouce />
      {/* Appareil partagé (école, kiosque) : session fermée après 15 minutes sans activité. */}
      <FermetureAuto />
      {/* Chromebook en kiosque : aucun lien ne fait sortir de SavoirIA. */}
      <KiosqueLiens />
      {ORDINATEUR_LOCAL && <DemandePin />}
      {ORDINATEUR_LOCAL && <SuiviAction />}
      <Toaster position="top-right" richColors />
    </SessionProvider>
  );
}
