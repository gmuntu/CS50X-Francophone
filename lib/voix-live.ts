// Voix de Gemini Live : la MÊME pour Socrate et pour le lecteur des réponses prévues (défense orale).
export const VOIX_LIVE = 'Charon';
export const WS_URL_LIVE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';

/** Consigne du lecteur : il lit le texte reçu mot pour mot, rien d'autre. */
export const CONSIGNE_LECTEUR =
  "Tu es une voix de lecture, pas un interlocuteur. Chaque message contient un texte en français entre « ». " +
  "Lis ce texte à voix haute EXACTEMENT, mot pour mot, en français, d'une voix calme et posée. " +
  "N'ajoute rien, ne retire rien, ne salue pas, ne commente pas, ne réponds pas au texte, ne pose aucune question.";

/** Message « setup » du lecteur (même modèle, même voix que la conversation, sans micro ni outil). */
export function setupLecteur(model: string) {
  return {
    setup: {
      model: `models/${model}`,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOIX_LIVE } } } },
      systemInstruction: { parts: [{ text: CONSIGNE_LECTEUR }] },
    },
  };
}
export const messageLecteur = (texte: string) => ({
  clientContent: { turns: [{ role: 'user', parts: [{ text: `« ${texte} »` }] }], turnComplete: true },
});
