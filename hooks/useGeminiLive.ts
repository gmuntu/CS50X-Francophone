'use client';

import { joindreTexte } from '@/lib/transcription';
import { VOIX_LIVE, WS_URL_LIVE } from '@/lib/voix-live';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CONSIGNE_SOCRATE_VOCAL } from '@/lib/socrate-vocal';
import { signalerActivite } from '@/lib/session-inactivite';

/**
 * BÊTA — Conversation vocale en direct avec Gemini Live (WebSocket).
 * Tout est protégé par try/catch : une erreur met simplement l'état à « error »
 * et ne fait jamais planter la page ni le lecteur vidéo.
 */
export type LiveStatus = 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';

const WS_URL = WS_URL_LIVE;

/** Consigne de Socrate à voix haute (/agora) : la même en ligne et sans Internet, voir lib/socrate-vocal.ts. */
const SYSTEM_PROMPT = CONSIGNE_SOCRATE_VOCAL;

// Capture micro → PCM 16 bits, 16 kHz (format attendu par Gemini Live).
const WORKLET = `
class PcmCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.ratio = sampleRate / 16000; this.pos = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (; this.pos < ch.length; this.pos += this.ratio) {
      const s = Math.max(-1, Math.min(1, ch[Math.floor(this.pos)]));
      this.buf.push(s < 0 ? s * 0x8000 : s * 0x7fff);
    }
    this.pos -= ch.length;
    if (this.buf.length >= 1600) { this.port.postMessage(new Int16Array(this.buf).buffer, []); this.buf = []; }
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);`;

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function pcm16ToFloat(b64: string) {
  const bin = atob(b64);
  const view = new DataView(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) view.setUint8(i, bin.charCodeAt(i));
  const out = new Float32Array(bin.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 0x8000;
  return out;
}

// commande : phrase reconnue comme commande vocale (ou réponse de Socrate à une commande) — ne compte pas
// dans l'évaluation de la défense orale.
export type TranscriptLine = { who: 'eleve' | 'socrate'; text: string; commande?: boolean };

export function useGeminiLive(lessonContext: string, systemPrompt: string = SYSTEM_PROMPT, opts: {
  transcript?: boolean; opening?: string; onStream?: (s: MediaStream) => void; maxMinutes?: number;
  /** Commandes vocales (« ouvre la semaine 2 ») : reçoit ce que l'élève a dit pendant le tour. Renvoie vrai
   *  si c'est une commande prise en charge : la réponse de Gemini à cette phrase n'est alors pas jouée. */
  surCommande?: (texteEleve: string, debutPhrase: number) => boolean;
  /** Vrai pendant une confirmation (« Voulez-vous terminer ? ») : la réponse de Gemini est retenue jusqu'à
   *  la vérification de la phrase de l'élève (jouée si ce n'est pas une commande, jetée sinon). */
  retenir?: () => boolean;
} = {}) {
  const [status, setStatus] = useState<LiveStatus>('idle');
  // Conversation en cours (l'élève parle sans toucher l'écran) : c'est une activité, la session reste ouverte.
  useEffect(() => {
    if (status !== 'connecting' && status !== 'listening' && status !== 'speaking') return;
    signalerActivite();
    const t = setInterval(() => signalerActivite(), 20000);
    return () => clearInterval(t);
  }, [status]);
  // Transcription écrite de la conversation (défense orale) : texte seulement, aucun audio conservé.
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const addLine = useCallback((who: TranscriptLine['who'], text: string, o: { commande?: boolean; nouvelle?: boolean } = {}) => {
    if (!text) return;
    setTranscript((t) => {
      const last = t[t.length - 1];
      if (last && last.who === who && !!last.commande === !!o.commande && !o.nouvelle) return [...t.slice(0, -1), { ...last, text: joindreTexte(last.text, text) }];
      return [...t, o.commande ? { who, text, commande: true } : { who, text }];
    });
  }, []);
  // Une nouvelle phrase de l'élève (après 2 s de silence) commence une nouvelle ligne : une commande
  // ne marque jamais une réponse dite avant elle. La réponse de Socrate à une commande est marquée aussi.
  const nouvellePhraseRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // Micro coupé : la connexion reste ouverte, mais on n'envoie plus le son.
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  const toggleMute = useCallback(() => { mutedRef.current = !mutedRef.current; setMuted(mutedRef.current); }, []);
  const limiteRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const outCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nextTimeRef = useRef(0);
  const sourcesRef = useRef<AudioBufferSourceNode[]>([]);
  // Commandes vocales : ce que l'élève a dit pendant le tour en cours (transcription de Gemini).
  const tourEleveRef = useRef('');
  const dernierMotRef = useRef(0);
  const commandeFaiteRef = useRef(false);
  const verifierRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const debutPhraseRef = useRef(0);
  // Réponse de Gemini retenue (son + texte) pendant une confirmation, en attendant la vérification de la phrase.
  const retenuRef = useRef<(() => void)[]>([]);
  const retenueDepuisRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Dernière phrase de l'élève telle que Gemini l'a entendue (affichée sous le bouton).
  const [entendu, setEntendu] = useState('');

  const stopPlayback = useCallback(() => {
    sourcesRef.current.forEach((s) => { try { s.stop(); } catch {} });
    sourcesRef.current = [];
    nextTimeRef.current = 0;
  }, []);

  const stop = useCallback(() => {
    retenuRef.current = [];
    if (retenueDepuisRef.current) { clearTimeout(retenueDepuisRef.current); retenueDepuisRef.current = null; }
    if (verifierRef.current) { clearTimeout(verifierRef.current); verifierRef.current = null; }
    if (limiteRef.current) { clearTimeout(limiteRef.current); limiteRef.current = null; }
    try { wsRef.current?.close(); } catch {}
    wsRef.current = null;
    try { streamRef.current?.getTracks().forEach((t) => t.stop()); } catch {}
    streamRef.current = null;
    try { micCtxRef.current?.close(); } catch {}
    micCtxRef.current = null;
    stopPlayback();
    try { outCtxRef.current?.close(); } catch {}
    outCtxRef.current = null;
    setStatus((s) => (s === 'error' ? s : 'idle'));
  }, [stopPlayback]);

  const fail = useCallback((msg: string) => {
    setError(msg);
    setStatus('error');
    stop();
  }, [stop]);

  const playChunk = useCallback((b64: string) => {
    const ctx = outCtxRef.current;
    if (!ctx) return;
    const data = pcm16ToFloat(b64);
    const buffer = ctx.createBuffer(1, data.length, 24000);
    buffer.copyToChannel(data, 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    const start = Math.max(ctx.currentTime, nextTimeRef.current);
    src.start(start);
    nextTimeRef.current = start + buffer.duration;
    sourcesRef.current.push(src);
    src.onended = () => {
      sourcesRef.current = sourcesRef.current.filter((s) => s !== src);
      if (sourcesRef.current.length === 0 && wsRef.current) setStatus('listening');
    };
    setStatus('speaking');
  }, []);

  const start = useCallback(async (ouverture?: string) => {
    const premiereConsigne = typeof ouverture === 'string' ? ouverture : opts.opening;
    if (wsRef.current) return;
    setError(null);
    setTranscript([]);
    setEntendu('');
    mutedRef.current = false;
    setMuted(false);
    setStatus('connecting');
    // iPhone/Safari : le son n'est autorisé que si les lecteurs audio sont créés ET relancés
    // pendant le clic lui-même (avant tout « await »). Sinon ils restent muets et Socrate « boude ».
    const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
    let outCtx: AudioContext;
    try {
      outCtx = new AC({ sampleRate: 24000 });
    } catch {
      outCtx = new AC(); // anciens Safari : fréquence imposée, le lecteur rééchantillonne
    }
    const micCtx = new AC();
    outCtx.resume?.().catch(() => {});
    micCtx.resume?.().catch(() => {});
    outCtxRef.current = outCtx;
    micCtxRef.current = micCtx;
    try {
      // 1. Micro (demandé tout de suite, pendant le clic)
      if (!navigator.mediaDevices?.getUserMedia) return fail('Micro non disponible sur ce navigateur.');
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
        });
      } catch {
        return fail("Micro refusé. Autorisez-le dans la barre d'adresse.");
      }
      streamRef.current = stream;
      try { opts.onStream?.(stream); } catch {}

      // 2. Jeton éphémère (la vraie clé reste sur le serveur)
      const tr = await fetch('/api/live-token', { method: 'POST' });
      const tj = await tr.json().catch(() => ({}));
      if (!tr.ok || !tj?.token) return fail(tj?.error || 'Service vocal indisponible pour le moment.');
      console.info('Gemini Live — modèle utilisé :', tj.model);

      // 3. WebSocket Gemini Live
      const ws = new WebSocket(`${WS_URL}?access_token=${encodeURIComponent(tj.token)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({
          setup: {
            model: `models/${tj.model}`,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOIX_LIVE } } },
            },
            ...(opts.transcript ? { inputAudioTranscription: {}, outputAudioTranscription: {} } : opts.surCommande ? { inputAudioTranscription: {} } : {}),
            systemInstruction: {
              parts: [{ text: `${systemPrompt}\n\n--- CONTENU DE LA LEÇON ---\n${lessonContext || '(résumé non disponible)'}` }],
            },
          },
        }));
      };

      ws.onmessage = async (ev) => {
        try {
          const text = typeof ev.data === 'string' ? ev.data : await (ev.data as Blob).text();
          const msg = JSON.parse(text);
          if (msg.setupComplete) {
            // 4. Envoi continu du micro
            const ctx = micCtx;
            if (ctx.state !== 'running') await ctx.resume().catch(() => {});
            const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
            await ctx.audioWorklet.addModule(url);
            URL.revokeObjectURL(url);
            const node = new AudioWorkletNode(ctx, 'pcm-capture');
            node.port.onmessage = (e) => {
              if (!mutedRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({
                  realtimeInput: { audio: { data: toBase64(e.data), mimeType: 'audio/pcm;rate=16000' } },
                }));
              }
            };
            ctx.createMediaStreamSource(stream).connect(node);
            setStatus('listening');
            // Durée limitée (coûts) : la session s'arrête seule.
            if (opts.maxMinutes) limiteRef.current = setTimeout(() => fail(`Session terminée après ${opts.maxMinutes} minutes. Vous pouvez en relancer une.`), opts.maxMinutes * 60_000);
            // Socrate parle en premier (ex. : ouverture de la défense orale).
            if (premiereConsigne && wsRef.current?.readyState === WebSocket.OPEN) {
              wsRef.current.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: premiereConsigne }] }], turnComplete: true } }));
            }
            return;
          }
          const sc = msg.serverContent;
          if (sc?.interrupted) { stopPlayback(); setStatus('listening'); }
          // Commande vocale : la phrase de l'élève (transcrite par Gemini, mot par mot) est vérifiée 0,5 s
          // après le dernier mot reçu, et dès que Gemini commence à répondre. La transcription peut arriver
          // après la réponse de Gemini : on ne dépend donc pas de l'ordre des messages. 2 s sans mot = nouvelle phrase.
          // Réponse retenue : jouée (pas une commande) ou jetée (commande).
          const liberer = (jouer: boolean) => {
            if (retenueDepuisRef.current) { clearTimeout(retenueDepuisRef.current); retenueDepuisRef.current = null; }
            const r = retenuRef.current; retenuRef.current = [];
            if (jouer) r.forEach((f) => f());
          };
          // Phrase de l'élève écrite AVANT la vérification : un « oui » qui envoie la défense y figure (puis marqué).
          if (opts.transcript && sc?.inputTranscription?.text) {
            if (Date.now() - dernierMotRef.current > 2000) nouvellePhraseRef.current = true;
            addLine('eleve', sc.inputTranscription.text, { nouvelle: nouvellePhraseRef.current }); nouvellePhraseRef.current = false;
          }
          if (opts.surCommande) {
            const verifier = () => {
              if (verifierRef.current) { clearTimeout(verifierRef.current); verifierRef.current = null; }
              if (commandeFaiteRef.current || !tourEleveRef.current.trim() || !wsRef.current) return;
              const commande = opts.surCommande?.(tourEleveRef.current, debutPhraseRef.current);
              liberer(!commande);
              if (commande) {
                commandeFaiteRef.current = true; tourEleveRef.current = ''; stopPlayback();
                if (opts.transcript) {
                  setTranscript((t) => {
                    const i = t.map((l) => l.who).lastIndexOf('eleve');
                    return i < 0 ? t : t.map((l, j) => (j === i ? { ...l, commande: true } : l));
                  });
                }
              }
            };
            const mot = sc?.inputTranscription?.text;
            if (mot) {
              const maintenant = Date.now();
              if (maintenant - dernierMotRef.current > 2000) {
                tourEleveRef.current = ''; commandeFaiteRef.current = false;
                debutPhraseRef.current = maintenant;
              }
              dernierMotRef.current = maintenant;
              tourEleveRef.current += mot;
              setEntendu(tourEleveRef.current.trim());
              if (verifierRef.current) clearTimeout(verifierRef.current);
              verifierRef.current = setTimeout(verifier, 500);
            }
            if (sc?.modelTurn && tourEleveRef.current.trim()) verifier();
          }
          // Réponse de Gemini (texte + son). À une commande : coupée (jamais entendue), donc jamais écrite non plus.
          const sortie: (() => void)[] = [];
          const ecrit = sc?.outputTranscription?.text;
          if (opts.transcript && ecrit) sortie.push(() => addLine('socrate', ecrit)); // Socrate (Gemini) : jamais marqué commande (les réponses prévues sont écrites à part)
          for (const p of sc?.modelTurn?.parts ?? []) { const d = p?.inlineData?.data; if (d) sortie.push(() => playChunk(d)); }
          if (sortie.length && !commandeFaiteRef.current) {
            if (opts.retenir?.()) {
              retenuRef.current.push(...sortie);
              // Sécurité : sans transcription de l'élève, la réponse est jouée après 6 s.
              if (!retenueDepuisRef.current) retenueDepuisRef.current = setTimeout(() => liberer(true), 6000);
            } else sortie.forEach((f) => f());
          }
          if (sc?.turnComplete) commandeFaiteRef.current = false;
        } catch (e) {
          console.warn('Gemini Live message ignoré', e);
        }
      };

      ws.onerror = () => fail('Connexion au tuteur vocal interrompue.');
      ws.onclose = (ev) => {
        if (wsRef.current === ws) {
          if (ev.code !== 1000) fail(ev.reason ? `Session terminée : ${ev.reason.slice(0, 120)}` : 'Session vocale terminée.');
          else stop();
        }
      };
    } catch (e) {
      console.error('useGeminiLive', e);
      fail('Le tuteur vocal a rencontré un problème.');
    }
  }, [fail, lessonContext, systemPrompt, playChunk, stop, stopPlayback, opts.transcript, opts.opening, opts.onStream, opts.maxMinutes, opts.surCommande, opts.retenir, addLine]);

  /** Envoie un texte pendant la conversation (consigne, nouvelle notion au tableau). reponse=false : simple contexte. */
  const envoyerTexte = useCallback((texte: string, reponse = true) => {
    const ws = wsRef.current;
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: texte }] }], turnComplete: reponse } }));
    return true;
  }, []);

  useEffect(() => () => stop(), [stop]);

  /** L'application vient de se taire : le prochain mot de l'élève commence une NOUVELLE phrase (jamais collé à
   *  l'écho de ce qu'elle a dit). */
  const nouvellePhrase = useCallback(() => {
    tourEleveRef.current = ''; commandeFaiteRef.current = false; dernierMotRef.current = 0; nouvellePhraseRef.current = true;
  }, []);

  return { status, error, start, stop, transcript, nouvellePhrase, setTranscript, ajouterLigne: addLine, muted, toggleMute, envoyerTexte, entendu };
}
