let sharedAudioCtx: AudioContext | null = null;
let lastPartnerTypeSoundAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as Window & {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }

  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

// Plays ONE soft low-pitched double-tap sound on the receiver's side when partner starts typing
export function playPartnerTypingSound(): void {
  const nowMs = Date.now();
  if (nowMs - lastPartnerTypeSoundAt < 1800) return;
  lastPartnerTypeSoundAt = nowMs;

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const start = ctx.currentTime;
    const taps = [
      {offset: 0, startFreq: 290, endFreq: 190, peakGain: 0.045},
      {offset: 0.075, startFreq: 350, endFreq: 230, peakGain: 0.038},
    ];

    for (const tap of taps) {
      const t0 = start + tap.offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(tap.startFreq, t0);
      osc.frequency.exponentialRampToValueAtTime(tap.endFreq, t0 + 0.032);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(tap.peakGain, t0 + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.04);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(t0);
      osc.stop(t0 + 0.045);
    }
  } catch {
    // Ignore audio synthesis errors on restricted devices
  }
}

// Crisp single rising whoosh-pop for sending a message
export function playSendSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, start);
    osc.frequency.exponentialRampToValueAtTime(860, start + 0.085);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.08, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.11);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(start);
    osc.stop(start + 0.12);
  } catch {
    // Ignore audio synthesis errors on restricted devices
  }
}

// Bright two-note bell chime for receiving a new message
export function playReceiveSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const start = ctx.currentTime;
    const notes = [
      {offset: 0, freq: 880, duration: 0.11, peakGain: 0.075},
      {offset: 0.08, freq: 1174.66, duration: 0.17, peakGain: 0.085},
    ];

    for (const note of notes) {
      const t0 = start + note.offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, t0);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(note.peakGain, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(t0);
      osc.stop(t0 + note.duration + 0.01);
    }
  } catch {
    // Ignore audio synthesis errors on restricted devices
  }
}
