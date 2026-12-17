/**
 * Suoni sintetizzati con Web Audio (nessun file originale incluso).
 * Ogni suono può essere sostituito da un file indicato in /theme/theme.json.
 */

export type SoundName = 'message' | 'nudge' | 'join' | 'send' | 'startup' | 'error' | 'photo';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let volume = 0.6;
const overrides = new Map<SoundName, AudioBuffer>();
let themeLoaded = false;

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.destination);
  return ctx;
}

/** Da chiamare dentro un gesto dell'utente (clic, tocco). */
export async function unlockAudio(): Promise<void> {
  const c = ensure();
  if (!c) return;
  if (c.state === 'suspended') await c.resume().catch(() => {});
  // Buffer silenzioso: sblocca i vecchi Safari iOS.
  const src = c.createBufferSource();
  src.buffer = c.createBuffer(1, 1, 22050);
  src.connect(c.destination);
  src.start(0);
  void loadTheme();
}

export function setVolume(v0to100: number): void {
  volume = Math.max(0, Math.min(1, v0to100 / 100));
  if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.02);
}

export function audioReady(): boolean {
  return !!ctx && ctx.state === 'running';
}

async function loadTheme(): Promise<void> {
  if (themeLoaded || !ctx) return;
  themeLoaded = true;
  try {
    const res = await fetch('/theme/theme.json', { cache: 'no-cache' });
    if (!res.ok) return;
    const theme = (await res.json()) as { sounds?: Partial<Record<SoundName, string | null>> };
    for (const [name, file] of Object.entries(theme.sounds ?? {})) {
      if (!file) continue;
      try {
        const buf = await (await fetch(new URL(file, location.origin + '/theme/'))).arrayBuffer();
        overrides.set(name as SoundName, await ctx.decodeAudioData(buf));
      } catch {
        /* resta il suono sintetizzato */
      }
    }
  } catch {
    /* tema opzionale */
  }
}

interface Note {
  f: number;
  t: number;
  d: number;
  type?: OscillatorType;
  g?: number;
  slideTo?: number;
}

function tone(c: AudioContext, out: AudioNode, n: Note) {
  const t0 = c.currentTime + n.t;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = n.type ?? 'sine';
  osc.frequency.setValueAtTime(n.f, t0);
  if (n.slideTo) osc.frequency.exponentialRampToValueAtTime(n.slideTo, t0 + n.d);
  const peak = n.g ?? 0.3;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.d);
  osc.connect(g).connect(out);
  osc.start(t0);
  osc.stop(t0 + n.d + 0.05);
}

const lastPlayed = new Map<SoundName, number>();

/** Riproduce un suono; `minGapMs` evita raffiche dello stesso suono. */
export function play(name: SoundName, minGapMs = 250): void {
  const c = ensure();
  if (!c || !master || c.state !== 'running' || volume === 0) return;
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? -1e9) < minGapMs) return;
  lastPlayed.set(name, now);

  const custom = overrides.get(name);
  if (custom) {
    const src = c.createBufferSource();
    src.buffer = custom;
    src.connect(master);
    src.start();
    return;
  }

  // Un filtro passa-basso ammorbidisce tutto: niente suoni stridenti in sala.
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 5000;
  lp.connect(master);

  switch (name) {
    case 'message': // due rintocchi brevi, discendenti
      tone(c, lp, { f: 1318.5, t: 0, d: 0.35, type: 'sine', g: 0.28 });
      tone(c, lp, { f: 2637, t: 0, d: 0.12, type: 'sine', g: 0.05 });
      tone(c, lp, { f: 987.8, t: 0.11, d: 0.5, type: 'sine', g: 0.26 });
      tone(c, lp, { f: 1975.5, t: 0.11, d: 0.15, type: 'sine', g: 0.04 });
      break;
    case 'join': // arpeggio ascendente
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        tone(c, lp, { f, t: i * 0.075, d: 0.45, type: 'triangle', g: 0.22 }),
      );
      break;
    case 'nudge': {
      // Ronzio vibrante con tremolo, meno di un secondo.
      const t0 = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      const lfo = c.createOscillator();
      const lfoGain = c.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(110, t0);
      osc.frequency.linearRampToValueAtTime(150, t0 + 0.6);
      lfo.frequency.value = 28;
      lfoGain.gain.value = 0.12;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.03);
      g.gain.setValueAtTime(0.18, t0 + 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.7);
      lfo.connect(lfoGain).connect(g.gain);
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 900;
      osc.connect(f).connect(g).connect(master);
      osc.start(t0);
      lfo.start(t0);
      osc.stop(t0 + 0.75);
      lfo.stop(t0 + 0.75);
      tone(c, lp, { f: 880, t: 0.02, d: 0.18, type: 'square', g: 0.06 });
      tone(c, lp, { f: 660, t: 0.2, d: 0.18, type: 'square', g: 0.06 });
      tone(c, lp, { f: 880, t: 0.38, d: 0.18, type: 'square', g: 0.06 });
      break;
    }
    case 'send':
      tone(c, lp, { f: 700, t: 0, d: 0.08, type: 'triangle', g: 0.12, slideTo: 1100 });
      break;
    case 'photo':
      tone(c, lp, { f: 2400, t: 0, d: 0.04, type: 'square', g: 0.05 });
      tone(c, lp, { f: 1600, t: 0.05, d: 0.06, type: 'square', g: 0.04 });
      tone(c, lp, { f: 783.99, t: 0.12, d: 0.4, type: 'sine', g: 0.2 });
      tone(c, lp, { f: 1174.7, t: 0.2, d: 0.5, type: 'sine', g: 0.18 });
      break;
    case 'startup': // accordo che cresce: originale, non quello di sistema
      [261.63, 392, 523.25, 659.25, 783.99].forEach((f, i) =>
        tone(c, lp, { f, t: i * 0.12, d: 2.2 - i * 0.15, type: 'sine', g: 0.14 }),
      );
      tone(c, lp, { f: 130.81, t: 0, d: 2.4, type: 'triangle', g: 0.12 });
      break;
    case 'error':
      tone(c, lp, { f: 440, t: 0, d: 0.18, type: 'triangle', g: 0.22 });
      tone(c, lp, { f: 330, t: 0.15, d: 0.3, type: 'triangle', g: 0.22 });
      break;
  }
}
