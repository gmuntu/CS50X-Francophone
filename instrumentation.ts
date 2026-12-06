// Exécuté une fois au démarrage du serveur Next.js.
// Sur un ordinateur SavoirIA hors ligne (SAVOIRIA_LOCAL=1), toute l'IA passe par
// Gemma (Ollama), Whisper et Piper installés sur la machine. En ligne, rien ne change.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.SAVOIRIA_LOCAL === '1') {
    const { activerIALocale } = await import('./lib/local-ai');
    activerIALocale();
    // Ordinateur d'école : visage et voix supprimés 6 mois après la validation (au démarrage, puis chaque jour).
    const { purgerMediasExpires } = await import('./lib/purge-medias');
    const purger = () => purgerMediasExpires().then((b) => console.log('[purge médias]', JSON.stringify(b))).catch((e) => console.error('[purge médias]', e));
    setTimeout(purger, 60_000).unref?.();
    setInterval(purger, 24 * 3600_000).unref?.();
  }
}
