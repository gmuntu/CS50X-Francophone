'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { enregistrerNavigation } from '@/lib/navigation';

/** Donne le routeur de Next.js aux modules hors React (commandes vocales) : voir lib/navigation.ts. */
export default function NavigationDouce() {
  const router = useRouter();
  useEffect(() => enregistrerNavigation((adresse) => router.push(adresse)), [router]);
  return null;
}
