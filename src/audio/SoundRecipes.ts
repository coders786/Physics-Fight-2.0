export interface VoiceHandle {
  priority: number;
  endTime: number;
  gainNode: GainNode;
  stop: (when: number) => void;
}

export function createNoiseBuffer(ctx: AudioContext, durationSec = 0.5): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 0x12345678;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (seed / 4294967296) * 2 - 1;
  }
  return buf;
}

export function playMaterialFoley(
  ctx: AudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  profile: string,
  gainAmount: number,
  pitchMul: number
): VoiceHandle[] {
  const now = ctx.currentTime;
  const handles: VoiceHandle[] = [];
  const g = Math.max(0.02, Math.min(0.85, gainAmount));

  if (profile === 'wood') {
    // Bandpass white noise (320 Hz, Q=2.2) + triangle pitch drop 140->65 Hz (85ms)
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(320 * pitchMul, now);
    bp.Q.value = 2.2;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(g * 0.55, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    src.connect(bp).connect(ng).connect(dest);
    src.start(now);
    src.stop(now + 0.09);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140 * pitchMul, now);
    osc.frequency.exponentialRampToValueAtTime(65 * pitchMul, now + 0.085);
    const og = ctx.createGain();
    og.gain.setValueAtTime(g * 0.65, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(og).connect(dest);
    osc.start(now);
    osc.stop(now + 0.09);

    handles.push(
      { priority: g, endTime: now + 0.09, gainNode: ng, stop: (t) => src.stop(t) },
      { priority: g, endTime: now + 0.09, gainNode: og, stop: (t) => osc.stop(t) }
    );
  } else if (profile === 'stone') {
    // Lowpass crunch noise (180 Hz) + heavy sine thud 80->38 Hz (130ms)
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(180 * pitchMul, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(g * 0.6, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    src.connect(lp).connect(ng).connect(dest);
    src.start(now);
    src.stop(now + 0.14);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(80 * pitchMul, now);
    osc.frequency.exponentialRampToValueAtTime(38 * pitchMul, now + 0.13);
    const og = ctx.createGain();
    og.gain.setValueAtTime(g * 0.8, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(og).connect(dest);
    osc.start(now);
    osc.stop(now + 0.14);

    handles.push(
      { priority: g, endTime: now + 0.14, gainNode: ng, stop: (t) => src.stop(t) },
      { priority: g, endTime: now + 0.14, gainNode: og, stop: (t) => osc.stop(t) }
    );
  } else if (profile === 'steel') {
    // Two inharmonic partials (440 Hz + 1185 Hz ratio 1:2.69, 300ms)
    const freqs = [440 * pitchMul, 1185 * pitchMul];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], now);
      const og = ctx.createGain();
      og.gain.setValueAtTime(g * (i === 0 ? 0.5 : 0.3), now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
      osc.connect(og).connect(dest);
      osc.start(now);
      osc.stop(now + 0.31);
      handles.push({ priority: g, endTime: now + 0.31, gainNode: og, stop: (t) => osc.stop(t) });
    }
  } else if (profile === 'glass') {
    // 4 short sine chimes (2200-4800 Hz, 120ms) + highpass sparkle (3500 Hz)
    const chimes = [2200, 2940, 3680, 4620];
    for (const f of chimes) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * pitchMul, now);
      const og = ctx.createGain();
      og.gain.setValueAtTime(g * 0.2, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(og).connect(dest);
      osc.start(now);
      osc.stop(now + 0.13);
      handles.push({ priority: g, endTime: now + 0.13, gainNode: og, stop: (t) => osc.stop(t) });
    }
  } else if (profile === 'rubber') {
    // Sine sweep upward 190->480 Hz (130ms)
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190 * pitchMul, now);
    osc.frequency.exponentialRampToValueAtTime(480 * pitchMul, now + 0.13);
    const og = ctx.createGain();
    og.gain.setValueAtTime(g * 0.65, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(og).connect(dest);
    osc.start(now);
    osc.stop(now + 0.14);
    handles.push({ priority: g, endTime: now + 0.14, gainNode: og, stop: (t) => osc.stop(t) });
  } else if (profile === 'ice') {
    // Brittle chime 1900->900 Hz + crisp snap
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1900 * pitchMul, now);
    osc.frequency.exponentialRampToValueAtTime(900 * pitchMul, now + 0.10);
    const og = ctx.createGain();
    og.gain.setValueAtTime(g * 0.45, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
    osc.connect(og).connect(dest);
    osc.start(now);
    osc.stop(now + 0.11);
    handles.push({ priority: g, endTime: now + 0.11, gainNode: og, stop: (t) => osc.stop(t) });
  } else if (profile === 'piano') {
    // Grand Slam Piano Chord: [55, 82.4, 116.5, 146.8, 196.0] Hz detuned sawtooths!
    const notes = [55, 82.4, 116.5, 146.8, 196.0];
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2200, now);
    lp.frequency.exponentialRampToValueAtTime(280, now + 1.4);
    lp.connect(dest);
    for (let i = 0; i < notes.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(notes[i] * pitchMul, now);
      osc.detune.setValueAtTime((i - 2) * 8, now);
      const og = ctx.createGain();
      og.gain.setValueAtTime(g * 0.25, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
      osc.connect(og).connect(lp);
      osc.start(now);
      osc.stop(now + 1.42);
      handles.push({ priority: g + 0.4, endTime: now + 1.42, gainNode: og, stop: (t) => osc.stop(t) });
    }
  } else {
    // Fallback synth cues (explosion, tesla, laser_ping, parry_bell, pickup, etc.)
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    if (profile === 'explosion' || profile === 'singularity_burst' || profile === 'repulsor') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140 * pitchMul, now);
      osc.frequency.exponentialRampToValueAtTime(32, now + 0.42);
      og.gain.setValueAtTime(g * 0.85, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(og).connect(dest);
      osc.start(now);
      osc.stop(now + 0.44);
      handles.push({ priority: g + 0.5, endTime: now + 0.44, gainNode: og, stop: (t) => osc.stop(t) });
    } else if (profile === 'tesla') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(1800 * pitchMul, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.16);
      og.gain.setValueAtTime(g * 0.45, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(og).connect(dest);
      osc.start(now);
      osc.stop(now + 0.17);
      handles.push({ priority: g + 0.3, endTime: now + 0.17, gainNode: og, stop: (t) => osc.stop(t) });
    } else if (profile === 'parry_bell' || profile === 'pickup' || profile === 'laser_ping') {
      osc.type = 'sine';
      const f0 = profile === 'parry_bell' ? 1320 : profile === 'pickup' ? 520 : 880;
      const f1 = profile === 'pickup' ? 1040 : f0 * 0.9;
      osc.frequency.setValueAtTime(f0 * pitchMul, now);
      osc.frequency.exponentialRampToValueAtTime(f1 * pitchMul, now + 0.22);
      og.gain.setValueAtTime(g * 0.45, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(og).connect(dest);
      osc.start(now);
      osc.stop(now + 0.24);
      handles.push({ priority: g + 0.2, endTime: now + 0.24, gainNode: og, stop: (t) => osc.stop(t) });
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420 * pitchMul, now);
      osc.frequency.exponentialRampToValueAtTime(140 * pitchMul, now + 0.12);
      og.gain.setValueAtTime(g * 0.35, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(og).connect(dest);
      osc.start(now);
      osc.stop(now + 0.13);
      handles.push({ priority: g, endTime: now + 0.13, gainNode: og, stop: (t) => osc.stop(t) });
    }
  }

  return handles;
}
