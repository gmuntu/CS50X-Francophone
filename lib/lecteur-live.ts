'use client';
// Lecteur des réponses PRÉVUES pendant la défense orale : une petite session Gemini Live à part, avec la
// même voix que Socrate, qui ne fait que lire le texte donné. Socrate (l'autre session) ne parle donc jamais
// à la place de l'application. Ouvert au début de la défense (pendant le clic « Commencer »).
import { messageLecteur, setupLecteur, WS_URL_LIVE } from '@/lib/voix-live';

function pcm(b64: string) {
  const bin = atob(b64);
  const out = new Float32Array(bin.length >> 1);
  for (let i = 0; i < out.length; i++) {
    const v = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8));
    out[i] = (v >= 0x8000 ? v - 0x10000 : v) / 0x8000;
  }
  return out;
}

export class LecteurLive {
  private ws: WebSocket | null = null;
  private pret: Promise<boolean> | null = null;
  private fin: (() => void) | null = null;
  private suivant = 0;
  private sources = 0;
  private tourFini = false;
  constructor(private ctx: AudioContext) {}

  /** Ouvre la session (jeton à usage unique, la clé reste sur le serveur). false si impossible. */
  ouvrir(): Promise<boolean> {
    if (this.pret) return this.pret;
    this.pret = (async () => {
      try {
        const r = await fetch('/api/live-token', { method: 'POST' });
        const j = await r.json().catch(() => null);
        if (!r.ok || !j?.token) return false;
        const ws = new WebSocket(`${WS_URL_LIVE}?access_token=${encodeURIComponent(j.token)}`);
        this.ws = ws;
        return await new Promise<boolean>((ok) => {
          const t = setTimeout(() => ok(false), 10_000);
          ws.onopen = () => ws.send(JSON.stringify(setupLecteur(j.model)));
          ws.onerror = () => { clearTimeout(t); ok(false); };
          ws.onclose = () => { clearTimeout(t); ok(false); this.ws = null; this.pret = null; this.terminer(); };
          ws.onmessage = async (ev) => {
            const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : await (ev.data as Blob).text());
            if (msg.setupComplete) { clearTimeout(t); ok(true); return; }
            for (const p of msg.serverContent?.modelTurn?.parts ?? []) if (p?.inlineData?.data) this.jouer(p.inlineData.data);
            if (msg.serverContent?.turnComplete) { this.tourFini = true; if (!this.sources) this.terminer(); }
          };
        });
      } catch { return false; }
    })();
    return this.pret;
  }

  private jouer(b64: string) {
    const d = pcm(b64);
    const buf = this.ctx.createBuffer(1, d.length, 24000);
    buf.copyToChannel(d, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.connect(this.ctx.destination);
    const debut = Math.max(this.ctx.currentTime, this.suivant);
    src.start(debut); this.suivant = debut + buf.duration; this.sources++;
    src.onended = () => { this.sources--; if (!this.sources && this.tourFini) this.terminer(); };
  }

  private terminer() { const f = this.fin; this.fin = null; f?.(); }

  /** Lit le texte ; se termine quand la voix a fini (ou après 20 s). false si le lecteur n'est pas disponible. */
  async dire(texte: string): Promise<boolean> {
    if (!(await this.ouvrir()) || this.ws?.readyState !== WebSocket.OPEN) return false;
    this.tourFini = false;
    const ws = this.ws;
    await new Promise<void>((ok) => {
      const t = setTimeout(() => { this.fin = null; ok(); }, 20_000);
      this.fin = () => { clearTimeout(t); ok(); };
      ws.send(JSON.stringify(messageLecteur(texte)));
    });
    return true;
  }

  fermer() { try { this.ws?.close(); } catch {} this.ws = null; this.pret = null; this.terminer(); }
}
