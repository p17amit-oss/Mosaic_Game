// Tiny WebAudio-synthesized cues (§6): snap, run start, objective met, storm.
// No assets. Mute toggle persisted to localStorage.

const MUTE_KEY = 'flowlab_muted';

let ctx: AudioContext | null = null;
let muted = false;

try {
  muted = localStorage.getItem(MUTE_KEY) === '1';
} catch {
  muted = false;
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem(MUTE_KEY, value ? '1' : '0');
  } catch {
    // ignore
  }
}

function ensureCtx(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(
  ac: AudioContext,
  freq: number,
  start: number,
  duration: number,
  type: OscillatorType,
  peak: number,
): void {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ac.currentTime + start);
  gain.gain.setValueAtTime(0, ac.currentTime + start);
  gain.gain.linearRampToValueAtTime(peak, ac.currentTime + start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + start + duration);
  osc.connect(gain).connect(ac.destination);
  osc.start(ac.currentTime + start);
  osc.stop(ac.currentTime + start + duration + 0.05);
}

/** The signature moment: a soft two-note chime when a thread settles. */
export function cueSnap(): void {
  const ac = ensureCtx();
  if (!ac) return;
  tone(ac, 660, 0, 0.16, 'sine', 0.12);
  tone(ac, 990, 0.05, 0.22, 'sine', 0.08);
}

export function cueRunStart(): void {
  const ac = ensureCtx();
  if (!ac) return;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(130, ac.currentTime);
  osc.frequency.exponentialRampToValueAtTime(320, ac.currentTime + 0.35);
  gain.gain.setValueAtTime(0.09, ac.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.45);
  osc.connect(gain).connect(ac.destination);
  osc.start();
  osc.stop(ac.currentTime + 0.5);
}

export function cueObjectiveMet(): void {
  const ac = ensureCtx();
  if (!ac) return;
  tone(ac, 523.25, 0, 0.22, 'sine', 0.1);
  tone(ac, 659.25, 0.1, 0.22, 'sine', 0.1);
  tone(ac, 783.99, 0.2, 0.34, 'sine', 0.1);
}

export function cueStorm(): void {
  const ac = ensureCtx();
  if (!ac) return;
  const len = Math.floor(ac.sampleRate * 0.8);
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  }
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(240, ac.currentTime);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.22, ac.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.8);
  src.connect(filter).connect(gain).connect(ac.destination);
  src.start();
}

export function haptic(ms: number): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // not available
  }
}
