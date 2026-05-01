/* ── NES-Style Chiptune Engine ────────────────────────────── */
(function () {

  /* ── Note frequencies ─────────────────────────────────────── */
  const R=0,
    C2=65.41, D2=73.42, E2=82.41, F2=87.31, G2=98.00, Ab2=103.83, A2=110.00, Bb2=116.54,
    C3=130.81, D3=146.83, Eb3=155.56, E3=164.81, F3=174.61, G3=196.00, Ab3=207.65, A3=220.00, Bb3=233.08,
    C4=261.63, D4=293.66, Eb4=311.13, E4=329.63, F4=349.23, G4=392.00, Ab4=415.30, A4=440.00,
    C5=523.25, D5=587.33, Eb5=622.25, E5=659.25, F5=698.46, G5=783.99, Ab5=830.61, A5=880.00,
    C6=1046.50;

  /* ── Patterns ── 16-step 16th-note sequences ─────────────── */
  // drum: 0=rest  1=kick  2=snare  3=hi-hat

  // Slow haunting dungeon theme — D minor, 95 BPM
  const AMBIENT = {
    bpm:  95,
    lead: [D4, R,  F4, R,   A4, G4, F4, R,   E4, R,  D4, R,   C4, D4,  R,  R],
    harm: [A3, R,   R, F3,   E3, R,  R,  R,  D3,  R, A3,  R,   G3,  R, F3,  R],
    bass: [D2, R,  D2, R,   A2,  R, A2,  R,  F2,  R, F2,  R,   C3,  R, C3,  R],
    drum: [ 1, 0,   0, 3,    0,  3,  2,  0,   1,  0,  3,  0,    0,  2,  0,  3],
  };

  // Driving boss-fight theme — A minor, 165 BPM, rapid arpeggios
  const COMBAT = {
    bpm:  165,
    lead: [A4, C5, E5, A5,  G5, E5, C5, A4,  F5, Ab5, F5, D5,  E5, C5, A4, G4],
    harm: [E4,  R,  R,  R,  C4,  R,  R,  R,  F4,   R,  R,  R,  E4,  R,  R,  R],
    bass: [A2,  R, A2,  R,  A2,  R, G2,  R,  F2,   R, F2,  R,  E2,  R, E2,  R],
    drum: [ 1,  3,  2,  3,   1,  3,  2,  3,   1,   3,  2,  3,   1,  3,  2,  3],
  };

  // Funeral dirge — F minor, 55 BPM, no drums, slow pulse bass
  // Plays after the death jingle to signal "you are dead, game is over"
  const DEAD = {
    bpm:  55,
    lead: [C4,  R,  R,  R,  Ab3, R,  R,  R,  Eb4, R,  R,  R,  F3,  R,  R,  R],
    harm: [F3,  R,  R,  R,  C4,  R,  R,  R,  Ab3, R,  R,  R,  Eb3, R,  R,  R],
    bass: [F2,  R, F2,  R,  C3,  R, C3,  R,  Ab2, R, Ab2, R,  Eb3, R, Eb3, R],
    drum: [ 0,  0,  0,  0,   0,  0,  0,  0,   0,  0,  0,  0,   0,  0,  0,  0],
  };

  /* ── Engine state ─────────────────────────────────────────── */
  let ctx            = null;
  let masterGain     = null;
  let noiseBuffer    = null;   // shared noise buffer for all drums
  let nesWave        = null;   // 25% duty-cycle PeriodicWave
  let schedulerTimer = null;
  let nextStepTime   = 0;
  let stepIndex      = 0;
  let currentPattern = null;
  let currentMode    = null;

  const LOOKAHEAD = 0.1;   // seconds to schedule ahead
  const TICK_MS   = 25;    // scheduler poll interval (ms)

  /* ── AudioContext setup ───────────────────────────────────── */
  function ensureCtx() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0;
      // Compressor prevents clipping when channels stack
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value       = 4;
      comp.ratio.value      = 6;
      comp.attack.value     = 0.001;
      comp.release.value    = 0.10;
      masterGain.connect(comp);
      comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  /* 25% duty-cycle pulse wave — authentic NES Pulse CH1 sound */
  function getNesWave() {
    if (!nesWave) {
      const N = 32;
      const real = new Float32Array(N);
      const imag = new Float32Array(N);
      for (let n = 1; n < N; n++) {
        imag[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.25);
      }
      nesWave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    }
    return nesWave;
  }

  /* One second of white noise, reused for every drum hit */
  function getNoiseBuffer() {
    if (!noiseBuffer) {
      const len = ctx.sampleRate;
      noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuffer;
  }

  /* ── Note/drum renderers ──────────────────────────────────── */

  // Pulse-wave melody/harmony — 2ms attack, hard 20% release
  function playSquare(freq, time, dur, vol) {
    if (!freq) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.setPeriodicWave(getNesWave());
    osc.frequency.value = freq;
    env.gain.setValueAtTime(0,   time);
    env.gain.linearRampToValueAtTime(vol, time + 0.002);
    env.gain.setValueAtTime(vol, time + dur * 0.80);
    env.gain.linearRampToValueAtTime(0,   time + dur);
    osc.connect(env);
    env.connect(masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.01);
  }

  // Triangle bass — NES triangle has no volume register, instant on/off
  function playTriangle(freq, time, dur, vol) {
    if (!freq) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type            = 'triangle';
    osc.frequency.value = freq;
    env.gain.setValueAtTime(vol, time);
    env.gain.setValueAtTime(0,   time + dur);
    osc.connect(env);
    env.connect(masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.01);
  }

  // NES-style noise drums: filtered white noise with sharp envelope
  function playDrum(type, time) {
    const src  = ctx.createBufferSource();
    src.buffer = getNoiseBuffer();
    src.loop   = false;
    const filt = ctx.createBiquadFilter();
    const env  = ctx.createGain();
    let dur;
    if (type === 1) {         // kick — low thud
      filt.type            = 'lowpass';
      filt.frequency.value = 240;
      env.gain.setValueAtTime(0.75, time);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.10);
      dur = 0.12;
    } else if (type === 2) {  // snare — mid snap
      filt.type            = 'bandpass';
      filt.frequency.value = 880;
      filt.Q.value         = 0.5;
      env.gain.setValueAtTime(0.55, time);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.07);
      dur = 0.09;
    } else {                   // hi-hat — crisp tick
      filt.type            = 'highpass';
      filt.frequency.value = 8000;
      env.gain.setValueAtTime(0.18, time);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.025);
      dur = 0.04;
    }
    src.connect(filt);
    filt.connect(env);
    env.connect(masterGain);
    src.start(time, 0, dur);  // duration as 3rd arg — no stop() needed
  }

  /* ── Step sequencer ───────────────────────────────────────── */
  function tick(pat, step, time) {
    const dur = 60 / pat.bpm / 4;   // 16th-note duration in seconds
    playSquare(  pat.lead[step], time, dur * 0.88, 0.17);
    playSquare(  pat.harm[step], time, dur * 0.88, 0.10);
    playTriangle(pat.bass[step], time, dur,        0.22);
    if (pat.drum[step]) playDrum(pat.drum[step], time);
  }

  function runScheduler() {
    if (!currentPattern) return;
    const patLen  = currentPattern.lead.length;
    const stepDur = 60 / currentPattern.bpm / 4;
    while (nextStepTime < ctx.currentTime + LOOKAHEAD) {
      tick(currentPattern, stepIndex % patLen, nextStepTime);
      nextStepTime += stepDur;
      stepIndex++;
    }
    schedulerTimer = setTimeout(runScheduler, TICK_MS);
  }

  function stopScheduler() {
    if (schedulerTimer) { clearTimeout(schedulerTimer); schedulerTimer = null; }
  }

  /* ── Public API ───────────────────────────────────────────── */

  function setMode(mode) {
    if (currentMode === mode) return;
    if (currentMode === 'death' || currentMode === 'gameover') return;
    currentMode = mode;
    ensureCtx();
    const t0 = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(t0);
    masterGain.gain.setValueAtTime(masterGain.gain.value, t0);
    masterGain.gain.linearRampToValueAtTime(0, t0 + 0.35);
    setTimeout(() => {
      stopScheduler();
      stepIndex      = 0;
      currentPattern = currentMode === 'combat' ? COMBAT : AMBIENT;
      nextStepTime   = ctx.currentTime + 0.05;
      const t1 = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(t1);
      masterGain.gain.setValueAtTime(0, t1);
      masterGain.gain.linearRampToValueAtTime(1, t1 + 0.5);
      runScheduler();
    }, 400);
  }

  /* ── Death jingle ─────────────────────────────────────────── */
  // Classic NES descending tritone + kick + bass, then fades to ambient
  function playDeath() {
    if (!ctx) return;
    ensureCtx();
    stopScheduler();
    currentMode = 'death';

    const t = ctx.currentTime;

    // Cut music, tiny gap, then jingle
    masterGain.gain.cancelScheduledValues(t);
    masterGain.gain.setValueAtTime(masterGain.gain.value, t);
    masterGain.gain.linearRampToValueAtTime(0,   t + 0.05);
    masterGain.gain.setValueAtTime(0.9,           t + 0.12);

    // Descending minor-tetrachord: A4 G4 F4 Eb4 (held with tritone drama)
    // offsets relative to t
    const seq = [
      [A4,  0.12, 0.12],
      [G4,  0.28, 0.12],
      [F4,  0.44, 0.12],
      [Eb4, 0.60, 0.55],   // held tritone — ominous
    ];
    seq.forEach(([freq, off, dur]) => playSquare(freq, t + off, dur, 0.22));

    // Low bass triangle held throughout
    playTriangle(A2, t + 0.12, 1.10, 0.28);

    // Kick on the downbeat
    playDrum(1, t + 0.12);

    // After jingle, dissolve into funeral dirge
    setTimeout(() => {
      if (currentMode !== 'death') return;  // game restarted — abort
      currentMode    = 'gameover';
      currentPattern = DEAD;
      stepIndex      = 0;
      nextStepTime   = ctx.currentTime + 0.05;
      masterGain.gain.setValueAtTime(0, ctx.currentTime);
      masterGain.gain.linearRampToValueAtTime(1, ctx.currentTime + 2);
      runScheduler();
    }, 1950);
  }

  function start() {
    ensureCtx();
    stopScheduler();
    currentMode    = 'ambient';
    currentPattern = AMBIENT;
    stepIndex      = 0;
    nextStepTime   = ctx.currentTime + 0.05;
    const t = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(t);
    masterGain.gain.setValueAtTime(0, t);
    masterGain.gain.linearRampToValueAtTime(1, t + 1.5);
    runScheduler();
  }

  RG.audio = { start, setMode, playDeath };
})();
