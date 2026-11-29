// Tiny WebAudio chime. No AudioContext exists until the user explicitly turns sound on; mute is one click.
const NOTES = [523.25, 587.33, 659.25, 783.99, 880];   // C major pentatonic
export function createChime() {
  let ctx = null, on = false, last = 0, played = 0;
  return {
    get on() { return on; },
    get played() { return played; },
    toggle() {
      on = !on;
      if (on && !ctx) { const AC = window.AudioContext || window.webkitAudioContext; ctx = AC ? new AC() : null; }
      if (ctx) (on ? ctx.resume() : ctx.suspend()).catch(() => {});
      return on;
    },
    play(i = 0) {
      const now = performance.now();
      if (!on || !ctx || now - last < 180) return false;   // at most ~5 chimes a second
      last = now; played++;
      const t = ctx.currentTime, osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = NOTES[i % NOTES.length];
      gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02); gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      osc.connect(gain).connect(ctx.destination); osc.start(t); osc.stop(t + 1);
      return true;
    }
  };
}
