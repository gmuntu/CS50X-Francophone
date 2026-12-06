import type { Metadata, Viewport } from 'next';
import { Inter, Caveat } from 'next/font/google';
import './globals.css';
import { Providers } from '@/components/providers';
import { SCRIPT_ACCUEIL } from '@/lib/accueil/accueil';

export const dynamic = 'force-dynamic';

const inter = Inter({ subsets: ['latin'], variable: '--font-sans' });
// Écriture « à la craie » de la Salle d'étude (tableau, cahier). Intégrée au site : marche hors ligne.
const craie = Caveat({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-craie', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXTAUTH_URL || 'http://localhost:3000'),
  title: 'SavoirIA - Apprendre l\'informatique en français',
  description: 'Plateforme francophone pour apprendre la programmation avec le cours CS50, accompagnement indépendant (non affilié à Harvard)',
  applicationName: 'SavoirIA',
  appleWebApp: { capable: true, title: 'SavoirIA', statusBarStyle: 'black-translucent' },
  icons: {
    icon: [{ url: '/icons/favicon-64.png', type: 'image/png', sizes: '64x64' }],
    shortcut: '/icons/favicon-64.png',
    apple: '/icons/apple-touch-icon.png',
  },
  openGraph: {
    title: 'SavoirIA',
    description: 'Accompagnement indépendant en français pour réussir CS50x, le cours gratuit de l’Université Harvard',
    images: ['/og-image.png'],
  },
};

export const viewport: Viewport = {
  themeColor: '#0f172a',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        {/* Accueil au lancement : décidé avant le premier affichage (pas d'éclair de la page derrière). */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_ACCUEIL }} />
      </head>
      <body className={`${inter.variable} ${craie.variable} font-sans antialiased`} suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
