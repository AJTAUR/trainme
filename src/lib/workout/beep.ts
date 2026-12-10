/**
 * Short WebAudio beep. iOS only allows audio after a user gesture, so call
 * primeAudio() inside a tap handler (e.g. "Start set"); beep() later reuses it.
 * Any state other than "running" is resumed: iOS reports "interrupted" (not
 * "suspended") after the phone was locked or a call came in.
 */
type Ctx = AudioContext;
let ctx: Ctx | null = null;

export function primeAudio(): void {
  try {
    if (!ctx) {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!C) return;
      ctx = new C();
    }
    if (ctx.state !== "running") void ctx.resume().catch(() => {});
  } catch {
    ctx = null;
  }
}

export function beep(durationMs = 350, frequency = 880): void {
  try {
    if (!ctx) return;
    if (ctx.state !== "running") void ctx.resume().catch(() => {});
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = frequency;
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + durationMs / 1000);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + durationMs / 1000 + 0.05);
  } catch {
    // sound is a nicety; never break the workout over it
  }
}
